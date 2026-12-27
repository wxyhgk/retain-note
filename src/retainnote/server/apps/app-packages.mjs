import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../refusal.mjs';
import { appAsset, pagesOf, validControlNodes } from './mini-apps.mjs';

const MAX_PACKAGE = 4 * 1024 * 1024;
const MAX_FILES = 300;
export const PACKAGED_APP_ID = /^pkg-[a-f0-9]{24}$/u;
const ENTRY = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*)*$/u;
const EXCLUDED = new Set(['package-lock.json', 'package.json', 'pnpm-lock.yaml', 'yarn.lock', 'app.local.json', 'node_modules', 'app-data']);
const safeEntry = (name) => name.length <= 240 && ENTRY.test(name) && !name.split('/').some((part) => EXCLUDED.has(part));
const invalid = () => refuse(400, t('小程序包格式不正确'));
const tooLarge = () => refuse(413, t('小程序包超出大小或文件数量限制'));

function unpack(bundle) {
	if (bundle?.format !== 1 || !Array.isArray(bundle.files)) throw invalid();
	if (bundle.files.length > MAX_FILES) throw tooLarge();
	const files = new Map();
	for (const { path, base64 } of bundle.files.map((entry) => entry ?? {})) {
		if (typeof path !== 'string' || !safeEntry(path) || typeof base64 !== 'string' || files.has(path)) throw invalid();
		const bytes = Buffer.from(base64, 'base64');
		if (bytes.toString('base64') !== base64) throw invalid();
		files.set(path, bytes);
	}
	if (!files.has('app.html') || !files.has('app.json')) throw invalid();
	let manifest;
	try {
		manifest = JSON.parse(files.get('app.json').toString('utf8'));
	} catch {
		throw invalid();
	}
	if (!manifest || typeof manifest.name !== 'string' || !manifest.name.trim() || manifest.name.length > 100) throw invalid();
	if (manifest.permissions !== undefined && (!Array.isArray(manifest.permissions) || manifest.permissions.some((permission) => !['article', 'insert', 'files', 'net', 'data', 'run'].includes(permission)) || new Set(manifest.permissions).size !== manifest.permissions.length)) throw invalid();
	if (Object.hasOwn(manifest, 'dev')) throw refuse(400, t('第三方包需要已构建的静态页面'));
	if (!validControlNodes(manifest.controlNodes ?? []) || (manifest.controlNodes ?? []).some((node) => node.source !== 'data')) throw invalid();
	if (manifest.pages !== undefined && (!Array.isArray(manifest.pages) || pagesOf(manifest.pages).length !== manifest.pages.length)) throw invalid();
	return { files, manifest: { ...manifest, permissions: manifest.permissions ?? [], pages: pagesOf(manifest.pages) } };
}

export class AppPackages {
	#server;
	#listening;
	#tickets = new Map();
	#dispatch = { serve: (...args) => this.#serve(...args) };

	constructor(folder) {
		this.folder = folder;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { server: this.#server, listening: this.#listening, tickets: this.#tickets, dispatch: this.#dispatch };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#server = state.server;
		this.#listening = state.listening;
		this.#tickets = state.tickets;
		this.#dispatch = state.dispatch;
	}

	activate() {
		this.#dispatch.serve = (...args) => this.#serve(...args);
	}

	async ids() {
		return (await readdir(this.folder).catch(() => [])).filter((name) => PACKAGED_APP_ID.test(name.slice(0, -4)) && name.endsWith('.app')).map((name) => name.slice(0, -4));
	}

	async read(id) {
		if (!PACKAGED_APP_ID.test(id)) return null;
		const source = await readFile(join(this.folder, id + '.app')).catch(() => null);
		if (!source) return null;
		if (source.length > MAX_PACKAGE) throw tooLarge();
		if ('pkg-' + createHash('sha256').update(source).digest('hex').slice(0, 24) !== id) throw invalid();
		try {
			return { ...unpack(JSON.parse(source.toString('utf8'))), source };
		} catch (error) {
			if (error?.statusCode) throw error;
			throw invalid();
		}
	}

	async metadata(id) {
		const pkg = await this.read(id);
		if (!pkg) return null;
		const { manifest } = pkg;
		const size = (value, fallback) => Number.isFinite(value) ? Math.max(200, Math.min(1600, Math.round(value))) : fallback;
		return {
			id,
			name: manifest.name.trim(),
			icon: typeof manifest.icon === 'string' ? manifest.icon.slice(0, 16) : '◆',
			description: typeof manifest.description === 'string' ? manifest.description.slice(0, 500) : '',
			width: size(manifest.width, 380), height: size(manifest.height, 480),
			permissions: manifest.permissions, kind: 'package', blocks: [], commands: [],
			pages: manifest.pages,
			...(manifest.controlNodes?.length ? { controlNodes: manifest.controlNodes } : {}),
		};
	}

	async list() {
		const apps = [];
		for (const id of await this.ids()) {
			try {
				const app = await this.metadata(id);
				if (app) apps.push(app);
			} catch {
				// A damaged package remains isolated and is not exposed as an app.
			}
		}
		return apps.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
	}

	async install(bundle) {
		unpack(bundle);
		const source = Buffer.from(JSON.stringify({ format: 1, files: bundle.files.map(({ path, base64 }) => ({ path, base64 })) }));
		if (source.length > MAX_PACKAGE) throw tooLarge();
		const id = 'pkg-' + createHash('sha256').update(source).digest('hex').slice(0, 24);
		await mkdir(this.folder, { recursive: true, mode: 0o700 });
		const pending = join(this.folder, randomUUID() + '.tmp');
		try {
			await writeFile(pending, source, { flag: 'wx', mode: 0o600 });
			await rename(pending, join(this.folder, id + '.app'));
		} finally {
			await rm(pending, { force: true });
		}
		return id;
	}

	async export(folder) {
		const files = [];
		let size = 0;
		const walk = async (under = '') => {
			const entries = await readdir(join(folder, under), { withFileTypes: true });
			for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
				const path = under ? under + '/' + entry.name : entry.name;
				if (!safeEntry(path) || /(?:^|\/)(?:secrets?|credentials?)\./iu.test(path)) continue;
				if (entry.isDirectory()) {
					await walk(path);
				} else if (entry.isFile()) {
					const file = join(folder, path);
					const info = await lstat(file);
					if (files.length >= MAX_FILES || size + info.size > MAX_PACKAGE * 0.75) throw tooLarge();
					const bytes = await readFile(file);
					size += bytes.length;
					files.push({ path, base64: bytes.toString('base64') });
				}
			}
		};
		await walk();
		const bundle = { format: 1, files };
		unpack(bundle);
		const output = JSON.stringify(bundle);
		if (Buffer.byteLength(output) > MAX_PACKAGE) throw tooLarge();
		return output;
	}

	async exportById(id) {
		const pkg = await this.read(id);
		if (!pkg) throw refuse(404, t('没有这个小程序'));
		return pkg.source.toString('utf8');
	}

	async file(id, path) {
		const pkg = await this.read(id);
		if (!pkg || typeof path !== 'string' || !safeEntry(path)) return null;
		const bytes = pkg.files.get(path);
		return bytes ? { type: extname(path).toLowerCase(), body: bytes } : null;
	}

	#serve(http, request, response) {
		if (request.headers.host !== '127.0.0.1:' + http.address()?.port) {
			response.writeHead(403).end();
			return;
		}
		const [, ticket, ...parts] = (request.url ?? '').split('?', 1)[0].split('/');
		const view = this.#tickets.get(ticket);
		const entry = parts.join('/') || 'app.html';
		if (request.method !== 'GET' || !view || !safeEntry(entry)) return response.writeHead(404).end();
		const staticFile = view.files.get(entry);
		if (!staticFile) return response.writeHead(404).end();
		const origin = 'http://' + request.headers.host;
		const source = origin + '/' + ticket + '/';
		const { type, body } = appAsset(entry, staticFile, ticket);
		const csp = [
			'sandbox allow-scripts', "default-src 'none'", "base-uri 'none'", "form-action 'none'",
			`script-src 'unsafe-inline' ${source}`, `style-src 'unsafe-inline' ${source}`,
			`img-src data: blob: ${source}`, `font-src data: ${source}`, `connect-src ${source}`,
		].join('; ');
		response.writeHead(200, {
			'Content-Type': type,
			'Content-Security-Policy': csp,
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
		}).end(body);
	}

	async view(id, entry = '') {
		const pkg = await this.read(id);
		if (!pkg) throw refuse(404, t('没有这个小程序'));
		const selected = entry || 'app.html';
		if (!safeEntry(selected) || !pkg.files.has(selected)) throw refuse(404, t('没有这个小程序页面'));
		// The assets server has no routes to the notes, plugins or host APIs.
		if (!this.#listening) {
			const dispatch = this.#dispatch;
			const http = createServer((request, response) => dispatch.serve(http, request, response));
			this.#server = http;
			this.#listening = new Promise((resolve, reject) => {
				http.once('error', reject);
				http.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + http.address().port));
				http.unref();
			}).catch((error) => {
				this.#listening = undefined;
				throw error;
			});
		}
		const origin = await this.#listening;
		const existing = [...this.#tickets].find(([, view]) => view.id === id);
		if (existing) return { url: origin + '/' + existing[0] + '/' + selected.split('/').map(encodeURIComponent).join('/'), ticket: existing[0] };
		const ticket = randomUUID();
		if (this.#tickets.size >= 64) this.#tickets.delete(this.#tickets.keys().next().value);
		this.#tickets.set(ticket, { id, files: pkg.files });
		return { url: origin + '/' + ticket + '/' + selected.split('/').map(encodeURIComponent).join('/'), ticket };
	}


	close() {
		this.#server?.close();
		this.#tickets.clear();
	}
}
