import { cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { projectRoot } from '../project-root.mjs';

import { resolveInside } from '../../../articles/bundle-paths.mjs';
import { colorDeclarations, siteColors } from '@blog/ui/palette.mjs';
import { publicFetch } from './public-fetch.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 小程序: small tools the author (or an AI, by the skill retainnote-mini-apps)
 * makes for the RetainNote, each a folder of `apps/` at the repository's root:
 *
 *     apps/energy-units/
 *       app.json   { "name": "能量单位换算", "icon": "⚡", "description": "…",
 *                    "width": 360, "height": 420, "permissions": ["insert"] }
 *       app.html   what it is: markup, style, script (and other files beside it)
 *
 * Each runs in a floating window of the RetainNote, in a frame of the RetainNote's own
 * origin (`/retainnote-apps/<id>/`): the author's own tools, not sandboxed (as the
 * author has them). It loads the files of its folder as any page does
 * (`./lib.js`, `fetch('./data.json')`), and `/vendor/…`; `retainnote` (BRIDGE) does
 * what a page cannot: the article, its files, inserting, fetching across sites,
 * running commands. `permissions` in app.json is no longer asked for.
 *
 * An app can also be a project of its own (React, TypeScript, npm packages, a server of its own: docs/apps-design.md):
 * `dev` in its app.json says how its development server is started, which the RetainNote runs (project-apps.mjs) and puts
 * under the same address (app-proxy.mjs). Where it is on this machine, when it is not in its folder, is said in
 * `app.local.json` beside it (not committed: the repository is public), whose fields go over app.json's.
 *
 *     "dev": { "command": ["npm", "run", "dev", "--", "--port", "{port}", "--base", "{base}"], "backend": ["npm", "run", "backend"] }
 *
 * And an app can be a block of the articles (`blocks`): a fence of its own (```structura), its state the fence's body,
 * shown in the article by a page of the app (`entry`, under its address) with `retainnote.block` to read and change it.
 *
 *     "blocks": [{ "fence": "structura", "entry": "block.html", "height": 420, "title": "结构式" }]
 */

export const APP_PERMISSIONS = Object.freeze({
	article: '读当前文章', // i18n-ignore: not shown
	insert: '往光标处插入内容', // i18n-ignore: not shown
	files: '读写当前文章的文件', // i18n-ignore: not shown
	net: '联网', // i18n-ignore: not shown
	run: '在后台运行命令', // i18n-ignore: not shown
});

const ID = /^(?!pkg-[a-f0-9]{24}$)[a-z0-9][a-z0-9-]{0,47}$/u;
const TEXT = 'text/plain; charset=utf-8';
const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.map': 'application/json; charset=utf-8',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf',
	'.txt': TEXT,
	'.md': TEXT,
	'.csv': 'text/csv; charset=utf-8',
	'.tsv': 'text/tab-separated-values; charset=utf-8',
	// Molecules and inputs, as text.
	'.sdf': TEXT,
	'.mol': TEXT,
	'.xyz': TEXT,
	'.pdb': TEXT,
	'.cif': TEXT,
	'.gjf': TEXT,
	'.inp': TEXT,
};

/** Messages between an app and the RetainNote carry this. */
export const APP_MESSAGE = 'retainnote-app';

/**
 * What `retainnote` (BRIDGE) asks the RetainNote, by name: the same list as the skill retainnote-mini-apps and the React template's
 * retainnote.d.ts (the tests hold them to it).
 */
export const RETAINNOTE_CALLS = Object.freeze(['article', 'insert', 'files.list', 'files.read', 'files.write', 'fetch', 'run', 'toast', 'appFile', 'storage.get', 'storage.set', 'data.readJson', 'data.writeJson', 'data.readFile', 'data.writeFile', 'openPage', 'block.get', 'block.set', 'block.picture', 'notes.code', 'notes.images', 'repos.list', 'repos.found', 'repos.add', 'repos.create', 'repos.remove', 'repos.tree', 'repos.file']);

/** What a new app starts as: one page, or a Vite + React + TypeScript project (templates/). */
export const APP_TEMPLATES = Object.freeze({ page: '一页网页', react: 'Vite + React + TypeScript 项目' }); // i18n-ignore: written into the app

const TEMPLATES = join(projectRoot, 'src', 'retainnote', 'server', 'apps', 'templates');
const REACT_DEV = join(projectRoot, 'src', 'retainnote', 'server', 'apps', 'react-dev.mjs');

/**
 * How a project app is run: its commands (`{port}`, `{base}` put in), in its folder.
 * @typedef {{ cwd: string, command: string[], backend: string[] | { command: string[], health: string } | null }} AppDev
 * A block an app gives the articles: its fence, the page of the app that shows it, how tall it starts.
 * @typedef {{ fence: string, entry: string, height: number, title: string }} AppBlock
 * A command an app gives ⌘K (`> …`): its window opened at `entry` (a page of its, or `#…` it reads).
 * @typedef {{ id: string, title: string, entry: string }} AppCommand
 * A named page an app exposes in its window's page menu.
 * @typedef {{ id: string, title: string, entry: string }} AppPage
 * @typedef {{ id: string, name: string, icon: string, description: string, width: number, height: number, permissions: string[], kind: 'page' | 'project', blocks: AppBlock[], commands: AppCommand[], pages: AppPage[], capabilities?: ('status' | 'csv-preflight')[], managedBackend?: boolean, problem?: string }} MiniApp
 */

/** The commands app.json says the app gives, those written right. */
function commandsOf(written) {
	if (!Array.isArray(written)) return [];
	return written.flatMap((command) => {
		if (!command || typeof command !== 'object' || typeof command.id !== 'string' || !/^[a-z][\w-]{0,31}$/u.test(command.id)) return [];
		if (typeof command.title !== 'string' || !command.title.trim()) return [];
		const entry = typeof command.entry === 'string' ? command.entry.replace(/^\.?\/+/u, '') : '';
		if (entry.split('/').includes('..')) return [];
		return [{ id: command.id, title: command.title.trim(), entry }];
	});
}

/** Named app pages are kept separate from commands because they navigate an already-open app. */
export function pagesOf(written) {
	if (!Array.isArray(written) || written.length > 32) return [];
	const pages = written.flatMap((page) => {
		if (!page || typeof page !== 'object' || typeof page.id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/u.test(page.id)) return [];
		if (typeof page.title !== 'string' || !page.title.trim() || page.title.length > 100) return [];
		const entry = typeof page.entry === 'string' ? page.entry.replace(/^\.?\/+|\/+$/gu, '') : '';
		if (!entry || entry.split('/').some((part) => !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u.test(part) || part === '.' || part === '..')) return [];
		return [{ id: page.id, title: page.title.trim(), entry }];
	});
	return new Set(pages.map(({ id }) => id)).size === pages.length ? pages : [];
}

/** A fence an app's block may take: a word of its own, not a language of code. */
const FENCE = /^[a-z][a-z0-9-]{1,31}$/u;

/** The blocks app.json says the app gives, those written right. */
function blocksOf(written, id) {
	if (!Array.isArray(written)) return [];
	return written.flatMap((block) => {
		if (!block || typeof block !== 'object' || typeof block.fence !== 'string' || !FENCE.test(block.fence)) return [];
		const entry = typeof block.entry === 'string' ? block.entry.replace(/^\.?\/+/u, '') : '';
		if (entry.split('/').includes('..')) return [];
		const height = Number.isFinite(block.height) ? Math.max(120, Math.min(1600, Math.round(block.height))) : 420;
		return [{ fence: block.fence, entry, height, title: typeof block.title === 'string' && block.title.trim() ? block.title.trim() : id }];
	});
}

/** A command as app.json writes it: a list of words, the first the program. */
const command = (value) => (Array.isArray(value) && value.length && value.every((word) => typeof word === 'string' && word) ? value : null);

export function validControlNodes(nodes) {
	return Array.isArray(nodes) && nodes.length <= 32 && new Set(nodes.map((node) => node?.path)).size === nodes.length && nodes.every((node) => {
		if (!node || typeof node !== 'object' || typeof node.path !== 'string' || !/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/u.test(node.path) ||
			typeof node.description !== 'string' || !node.description.trim() || node.description.length > 300 ||
			!['data', 'backend'].includes(node.source) || !['read', 'write', 'action'].includes(node.mode) ||
			!node.schema || typeof node.schema !== 'object' || Array.isArray(node.schema) || Buffer.byteLength(JSON.stringify(node.schema)) > 16 * 1024) return false;
		if (node.mode === 'action' && node.schema.type !== 'object') return false;
		if (node.source === 'data') return node.mode !== 'action' && typeof node.name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(node.name);
		return typeof node.endpoint === 'string' && /^\/api\/(?:[a-zA-Z0-9_-]+\/?)*$/u.test(node.endpoint) &&
			(node.mode === 'read' ? node.method === undefined || node.method === 'GET' : node.method === undefined || node.method === 'POST');
	});
}

export class MiniApps {
	/**
	 * @param {string} folder the author's apps/ (in their notes), where new ones are made
	 * @param {{ builtIn?: string | null }} [options] the RetainNote's own apps/ (代码库, 图片库…): there too, unless the author has
	 *   one of the same name
	 */
	constructor(folder, { builtIn = null } = {}) {
		this.folder = folder;
		this.builtIn = builtIn && resolve(builtIn) !== resolve(folder) ? builtIn : null;
	}

	/** The folders apps are in, the author's first. */
	#folders() {
		return this.builtIn ? [this.folder, this.builtIn] : [this.folder];
	}

	/** An app's folder: the author's, else the RetainNote's own; null for none. */
	folderOf(id) {
		return ID.test(String(id)) ? this.#where(id) : Promise.resolve(null);
	}

	async #where(id) {
		for (const folder of this.#folders()) {
			if ((await stat(join(folder, id)).catch(() => null))?.isDirectory()) return join(folder, id);
		}
		return null;
	}

	/** Every app, by name; one whose app.json cannot be read is listed with what is wrong (`problem`). */
	async list() {
		const ids = new Set();
		for (const folder of this.#folders()) {
			for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
				if (entry.isDirectory() && ID.test(entry.name)) ids.add(entry.name);
			}
		}
		const apps = [];
		for (const id of ids) apps.push(await this.#read(id));
		return apps.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
	}

	/** @returns {Promise<MiniApp | null>} */
	async get(id) {
		if (!ID.test(String(id))) return null;
		return (await this.#where(id)) ? this.#read(id) : null;
	}

	async #read(id) {
		return (await this.#manifest(id)).app;
	}

	/** An app's app.json, with its app.local.json over it: the app as listed, and how it is run when it is a project. */
	async #manifest(id) {
		const plain = { id, name: id, icon: '◆', description: '', width: 380, height: 480, permissions: [], kind: 'page', blocks: [], commands: [] };
		const folder = (await this.#where(id)) ?? join(this.folder, id);
		let manifest;
		try {
			manifest = JSON.parse(await readFile(join(folder, 'app.json'), 'utf8'));
			if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new TypeError(t('app.json 必须是对象'));
		} catch (error) {
			return { app: { ...plain, problem: t('app.json 读不了：{error}', { error: error instanceof Error ? error.message : String(error) }) }, dev: null };
		}
		let local = {};
		try {
			local = JSON.parse(await readFile(join(folder, 'app.local.json'), 'utf8'));
			if (!local || typeof local !== 'object' || Array.isArray(local)) throw new TypeError(t('app.local.json 必须是对象'));
		} catch (error) {
			if (error?.code !== 'ENOENT') return { app: { ...plain, problem: t('app.local.json 读不了：{error}', { error: error instanceof Error ? error.message : String(error) }) }, dev: null };
		}
		const text = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim() : fallback);
		const size = (value, fallback) => (Number.isFinite(value) ? Math.max(200, Math.min(1600, Math.round(value))) : fallback);
		const permissions = Array.isArray(manifest.permissions) ? manifest.permissions.filter((name) => name in APP_PERMISSIONS) : [];
		const pages = pagesOf(manifest.pages);
		const app = { id, name: text(manifest.name, id), icon: text(manifest.icon, '◆'), description: text(manifest.description, ''), width: size(manifest.width, plain.width), height: size(manifest.height, plain.height), permissions, kind: 'page', blocks: blocksOf(manifest.blocks, id), commands: commandsOf(manifest.commands), ...(pages.length ? { pages } : {}) };
		if (manifest.capabilities !== undefined) {
			const capabilities = manifest.capabilities;
			if (!/^[a-z]/u.test(id) || !Array.isArray(capabilities) ||
				capabilities.some((name) => name !== 'status' && name !== 'csv-preflight') ||
				new Set(capabilities).size !== capabilities.length) {
				return { app: { ...app, problem: t('小程序能力声明无效：ID 须以字母开头，capabilities 可声明 status 和 csv-preflight') }, dev: null };
			}
			app.capabilities = capabilities;
		}
		const controlNodes = manifest.controlNodes ?? [];
		const builtInPaths = new Set([
			...(app.capabilities?.includes('status') ? ['status'] : []),
			...(app.capabilities?.includes('csv-preflight') ? ['batch', 'preflight'] : []),
		]);
		if (!validControlNodes(controlNodes) || controlNodes.some((node) => builtInPaths.has(node.path))) {
			return { app: { ...app, problem: t('小程序 controlNodes 声明无效') }, dev: null };
		}
		if (controlNodes.length) app.controlNodes = controlNodes;
		const written = manifest.dev && typeof manifest.dev === 'object' ? manifest.dev : null;
		if (!written) {
			if (controlNodes.some((node) => node.source === 'backend')) return { app: { ...app, problem: t('backend 控制节点需要托管后端') }, dev: null };
			return { app, dev: null };
		}
		app.kind = 'project';
		// A path of this machine in what is committed: said, not run.
		if (typeof written.cwd === 'string' && isAbsolute(written.cwd)) return { app: { ...app, problem: t('app.json 里写了本机路径（dev.cwd）：写进不提交的 app.local.json') }, dev: null };
		const dev = { ...written, ...(local.dev && typeof local.dev === 'object' ? local.dev : {}) };
		const run = command(dev.command);
		if (!run) return { app: { ...app, problem: t('dev.command 要是一串词，比如 ["npm", "run", "dev", "--", "--port", "{port}", "--base", "{base}"]') }, dev: null };
		const cwd = typeof dev.cwd === 'string' && dev.cwd.trim() ? resolve(folder, dev.cwd) : folder;
		let backend = command(dev.backend);
		if (dev.backend && typeof dev.backend === 'object' && !Array.isArray(dev.backend)) {
			const runBackend = command(dev.backend.command);
			const health = dev.backend.health ?? '/health';
			if (!runBackend || typeof health !== 'string' || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/u.test(health)) {
				return { app: { ...app, problem: t('dev.backend 需要命令和有效的健康检查路径') }, dev: null };
			}
			backend = { command: runBackend, health };
			app.managedBackend = true;
		}
		return { app, dev: { cwd, command: run.map((word) => word === '{retainnoteReactDev}' ? REACT_DEV : word), backend } };
	}

	/** Where an app's code is: its project's folder (`dev.cwd`), or its own; null for none. */
	async root(id) {
		if (!ID.test(String(id))) return null;
		const { app, dev } = await this.#manifest(id);
		const folder = await this.#where(id);
		if (app.problem && !dev) return folder;
		return dev?.cwd ?? folder;
	}

	/**
	 * A new app named `name`, from a template: its folder (a name of its own, from the name's letters or the time), the
	 * template's files with its name put in. Its manifest, as listed.
	 * @param {{ name: string, template: keyof typeof APP_TEMPLATES }} asked
	 */
	async create({ name, template }) {
		const plain = String(name ?? '').replace(/[<>{}&"'`\\]/gu, '').trim().slice(0, 40);
		if (!plain) throw Object.assign(new Error(t('要给小程序起个名字')), { statusCode: 400 });
		if (!Object.hasOwn(APP_TEMPLATES, template)) throw Object.assign(new Error(t('没有这个模板：{template}', { template })), { statusCode: 400 });
		const words = plain.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 32);
		let id = /^[a-z]/u.test(words) && words.length > 1 ? words : `app-${Date.now().toString(36)}`;
		for (let n = 2; await this.#where(id); n += 1) id = `${id.replace(/-\d+$/u, '')}-${n}`;
		const target = join(this.folder, id);
		await mkdir(this.folder, { recursive: true });
		await cp(join(TEMPLATES, template), target, { recursive: true });
		// Its name where the template says {{name}}.
		const walk = async (folder) => {
			for (const entry of await readdir(folder, { withFileTypes: true })) {
				const path = join(folder, entry.name);
				if (entry.isDirectory()) await walk(path);
				else if (/\.(json|html|tsx?|md)$/u.test(entry.name)) await writeFile(path, (await readFile(path, 'utf8')).replaceAll('{{name}}', plain));
			}
		};
		await walk(target);
		return { ...(await this.#read(id)), folder: relative(resolve(this.folder, '..'), target) };
	}

	/**
	 * How a project app is run, or null for an app that is a page (or none, or one that cannot be read).
	 * @returns {Promise<AppDev | null>}
	 */
	async dev(id) {
		if (!ID.test(String(id))) return null;
		const { app, dev } = await this.#manifest(id);
		return app.problem ? null : dev;
	}

	/**
	 * A file of an app, for its frame: its pages (`app.html` for `''`) with the notes' style and the bridge put first in
	 * their head, the others as they are. Null when there is none.
	 * @returns {Promise<{ type: string, body: string | Buffer } | null>}
	 */
	async file(id, path) {
		if (!ID.test(String(id))) return null;
		const name = path || 'app.html';
		let file;
		try {
			const folder = await this.#where(id);
			if (!folder) return null;
			file = resolveInside(folder, name);
		} catch {
			return null;
		}
		const body = await readFile(file).catch(() => null);
		if (!body) return null;
		return appAsset(name, body);
	}
}

export function appAsset(name, bytes, ticket = null) {
	const ext = extname(name).toLowerCase();
	const type = Object.hasOwn(TYPES, ext) ? TYPES[ext] : 'application/octet-stream';
	return { type, body: ext === '.html' ? appDocument(bytes.toString('utf8'), { ticket }) : bytes };
}

/** What `retainnote.fetch` asks, fetched by the RetainNote: anywhere, this machine and its network too (an app's own server). */
export function proxyFetch(asked) {
	return publicFetch(asked, { allowed: () => true });
}

// The notes' font, as the RetainNote's own pages have it (design.css's --font-text): the same Inter the host
// loads, from the same package (served at /retainnote-apps/fonts/ by retainnote-dev.mjs); where that file is
// not there (a bundled app), the stack still falls back to the system's, as here the host's would.
const HOST_FONT = `'Inter Variable','PingFang SC','Hiragino Sans GB','Noto Sans SC',-apple-system,BlinkMacSystemFont,sans-serif`;
const FONT_FACE = `@font-face { font-family:'Inter Variable'; font-style:normal; font-weight:100 900; font-display:swap; src:url('/retainnote-apps/fonts/inter-latin-wght-normal.woff2') format('woff2-variations'); }`;
const HOST_VARS = `--retainnote-surface: var(--surface); --retainnote-ink: var(--ink); --retainnote-muted: var(--muted); --retainnote-line: var(--line); --retainnote-soft: var(--soft); --retainnote-danger: var(--danger); --retainnote-font: ${HOST_FONT}; --retainnote-font-mono: ui-monospace,'SF Mono',Menlo,monospace;`;
const STYLE = `
${FONT_FACE}
:root { ${colorDeclarations(siteColors('light'))} ${HOST_VARS} color-scheme: light; }
:root[data-theme='dark'] { ${colorDeclarations(siteColors('dark'))} ${HOST_VARS} color-scheme: dark; }
html, body { margin: 0; background: var(--surface); }
body { color: var(--ink); font: 14px/1.6 ${HOST_FONT}; overflow-wrap: anywhere; }
canvas, svg, img, video { max-width: 100%; }
input, button, select, textarea { font: inherit; color: inherit; accent-color: var(--ink); }
input, select, textarea { padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
button { padding: 3px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); cursor: pointer; }
button:hover { background: var(--soft); }
:focus-visible { outline: 2px solid var(--muted); outline-offset: 2px; }
`;

// The notes' colors only, for a project's own page (its style is its own).
const COLORS = `
${FONT_FACE}
:root { ${colorDeclarations(siteColors('light'))} ${HOST_VARS} }
:root[data-theme='dark'] { ${colorDeclarations(siteColors('dark'))} ${HOST_VARS} }
`;

// Runs in the app's frame first: what goes wrong in it is told to the RetainNote (its window shows it, for an AI to mend).
const ERRORS = `
(() => {
	const KIND = ${JSON.stringify(APP_MESSAGE)};
	const words = (value) => {
		// WebKit's stack has only where it was, not what.
		if (value instanceof Error) return value.stack?.includes(value.message) ? value.stack : String(value) + (value.stack ? '\\n' + value.stack : '');
		if (typeof value === 'string') return value;
		try { return JSON.stringify(value); } catch { return String(value); }
	};
	const say = (message) => {
		try { parent.postMessage({ kind: KIND, type: 'error', message: String(message).slice(0, 4000) }, '*'); } catch {}
	};
	addEventListener('error', (event) => {
		const target = event.target;
		if (target && target !== window && (target.src || target.href)) say(${JSON.stringify(t('加载失败：'))} + (target.src || target.href));
		else if (target === window) say(event.error ? words(event.error) : event.message + (event.filename ? ' (' + event.filename + ':' + event.lineno + ')' : ''));
	}, true);
	addEventListener('unhandledrejection', (event) => say(words(event.reason)));
	const original = console.error.bind(console);
	console.error = (...args) => {
		say(args.map(words).join(' '));
		original(...args);
	};
})();
`;

// Runs in the app's frame: `retainnote`, each call a message to the RetainNote, answered.
const bridge = (ticket) => `
(() => {
	const KIND = ${JSON.stringify(APP_MESSAGE)};
	const root = document.documentElement;
	const listeners = [];
	const notesListeners = [];
	let asked = 0;
	const answers = new Map();
	// The line to the RetainNote, given once this page is ready; calls made before wait for it.
	let port = null;
	const waiting = [];
	const call = (method, ...args) => new Promise((resolve, reject) => {
		asked += 1;
		answers.set(asked, { resolve, reject });
		const message = { type: 'call', id: asked, method, args };
		if (port) port.postMessage(message);
		else waiting.push(message);
	});
	const heard = (data) => {
		if (!data) return;
		if (data.type === 'answer') {
			const answer = answers.get(data.id);
			answers.delete(data.id);
			if (answer) 'error' in data ? answer.reject(Object.assign(new Error(data.error), { code: data.code })) : answer.resolve(data.result);
		} else if (data.type === 'theme' && data.theme !== retainnote.theme) {
			retainnote.theme = root.dataset.theme = data.theme;
			for (const listener of listeners) listener(retainnote.theme);
		} else if (data.type === 'notes-changed') {
			for (const listener of notesListeners) listener();
		}
	};
	const retainnote = {
		theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
		onTheme(listener) { listeners.push(listener); },
		color(name) { return getComputedStyle(root).getPropertyValue('--' + name).trim(); },
		article: () => call('article'),
		insert: (markdown) => call('insert', String(markdown)),
		files: { list: () => call('files.list'), read: (path) => call('files.read', String(path)), write: (path, text) => call('files.write', String(path), String(text)) },
		fetch: (url, init = {}) => call('fetch', String(url), init),
		run: (argv, options = {}) => call('run', argv, options),
		toast: (text) => call('toast', String(text)),
		appFile: (path) => call('appFile', String(path)),
		storage: { get: (key) => call('storage.get', String(key)), set: (key, value) => call('storage.set', String(key), value) },
		data: {
			readJson: (name) => call('data.readJson', name),
			writeJson: (name, value, revision) => call('data.writeJson', name, value, revision),
			readFile: (name) => call('data.readFile', name),
			writeFile: (name, bytes, revision) => call('data.writeFile', name, bytes, revision),
		},
		// Opened at the first block holding \`find\` (a line of code, a picture's path), when given.
		openPage: (slug, options = {}) => call('openPage', String(slug), options),
		// What is scattered in all the notes, gathered by the RetainNote: their code, their pictures; \`onChange\` when a note
		// or its files changed (asked again then).
		notes: {
			code: () => call('notes.code'),
			images: () => call('notes.images'),
			onChange(listener) { notesListeners.push(listener); },
		},
		// The git repositories on this machine the RetainNote shows (its own in repos/, and those added).
		repos: {
			list: () => call('repos.list'),
			found: () => call('repos.found'),
			add: (path) => call('repos.add', String(path)),
			create: (name, description = '') => call('repos.create', String(name), String(description)),
			remove: (id) => call('repos.remove', String(id)),
			tree: (id, dir = '') => call('repos.tree', String(id), String(dir)),
			file: (id, path) => call('repos.file', String(id), String(path)),
		},
		// In a block of an article: its state (the fence's body) and options (its info string), changed by \`set\`; its
		// picture for the blog (SVG text, or a PNG's data: address). Null in a window.
		block: {
			get: () => call('block.get'),
			set: (state) => call('block.set', String(state)),
			picture: (data, type = 'image/svg+xml') => call('block.picture', String(data), String(type)),
		},
	};
	root.dataset.theme = retainnote.theme;
	window.retainnote = retainnote;
	const attach = (connection, theme) => {
		port = connection;
		port.onmessage = (message) => heard(message.data);
		heard({ type: 'theme', theme });
		for (const message of waiting.splice(0)) port.postMessage(message);
	};
	const ticket = ${JSON.stringify(ticket)};
	addEventListener('message', (event) => {
		const data = event.data;
		if (port || event.source !== parent || !data || data.kind !== KIND) return;
		if (!ticket && data.type === 'port' && event.ports[0]) attach(event.ports[0], data.theme);
		if (ticket && data.type === 'connect' && typeof data.challenge === 'string') {
			const channel = new MessageChannel();
			parent.postMessage({ kind: KIND, type: 'package-port', ticket, challenge: data.challenge }, '*', [channel.port2]);
			attach(channel.port1, data.theme);
		}
	});
	if (!ticket) parent.postMessage({ kind: KIND, type: 'ready' }, '*');
})();
`;

/** What goes first in the head of an app's page: for a page app the notes' style too, for a project its colors only. */
function appHead(project, ticket) {
	const style = project ? COLORS : STYLE;
	return `${project ? '' : '<meta charset="utf-8"><meta name="viewport" content="width=device-width">'}<style>${style}</style><script>${ticket ? '' : ERRORS}</script><script>${bridge(ticket)}</script>`;
}

/** An app's page with the notes' style and `retainnote` first in its head; a project's page (`project`) keeps its own style. */
export function appDocument(source, { project = false, ticket = null } = {}) {
	const head = appHead(project, ticket);
	const text = String(source ?? '');
	if (/<head[\s>]/iu.test(text)) return text.replace(/<head(\s[^>]*)?>/iu, (tag) => tag + head);
	if (/<html[\s>]/iu.test(text)) return text.replace(/<html(\s[^>]*)?>/iu, (tag) => `${tag}<head>${head}</head>`);
	return `<!doctype html><html><head>${head}</head><body>${text}</body></html>`;
}
