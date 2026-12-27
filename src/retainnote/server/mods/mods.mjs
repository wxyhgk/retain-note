import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { t } from '@blog/i18n/index.mjs';

/**
 * 改装 (mods): changes to the RetainNote itself, each a small folder like a plugin's (`<name>/retainnote.ts`, `name`,
 * `inject`, `apply(ctx)`, and the files it imports), kept in the RetainNote's own data (`.retainnote-mods/` beside its
 * code, out of git; RETAINNOTE_MODS_DIR elsewhere), not among the notes. The page loads each from here (compiled:
 * `compile`), puts it in without being loaded again, and says how it went (`report`); an AI changes them by the
 * RetainNote's MCP (mods-capability.mjs), the author by hand or in 设置 › 插件.
 *
 * Every change is a version (`.history/<name>.json`: the mod's files as they were, who changed them, which version it
 * came from), so that any can be undone: `undo` puts back the version the latest came from (again: the one before
 * that), `restore` a version named; each makes a version of its own, so an undo is undone the same way. Changed on disk
 * by hand (an editor, an AI's own file tools), a version is kept too, once it has settled.
 *
 * @typedef {{ path: string, status: 'added' | 'changed' | 'deleted' }} ChangedFile
 * @typedef {{ n: number, at: string, by: string, note: string, hash: string | null, files: Record<string, string> | null, parent: number | null }} Version
 * @typedef {{ text: string, file: string | null, line: number | null, column: number | null }} CompileError
 * @typedef {{ ok: boolean, code: string | null, errors: CompileError[], hash: string }} Compiled
 * @typedef {{ hash: string, state: string, error: string | null, where: string | null, at: string }} PageStatus
 */

/** A mod's name: its folder's. */
export const MOD_NAME = /^[a-z][a-z0-9-]{0,39}$/u;
/** A file of a mod: a path in its folder, of these kinds. */
const FILE_PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/){0,4}[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:ts|js|mjs|css|json|md|svg|txt)$/u;
export const ENTRY = 'retainnote.ts';
/** Names the API's own addresses take (routes/mods.mjs): no mod is called so. */
const RESERVED = new Set(['report', 'ui-map', 'changes']);
const LARGEST_FILE = 256 * 1024;
const LARGEST_MOD = 1024 * 1024;
const MOST_FILES = 50;
/** Versions kept of each mod: the oldest beyond these let go. */
const KEPT_VERSIONS = 100;
/** Errors the page reported kept for each mod. */
const KEPT_ERRORS = 20;

/** A refusal of what was asked (its words for the AI or the author), as the API answers it. */
const refused = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** The files' fingerprint: the same files, the same. */
export function filesHash(files) {
	const hash = createHash('sha256');
	for (const path of Object.keys(files).sort()) hash.update(path).update('\0').update(files[path]).update('\0');
	return hash.digest('hex').slice(0, 16);
}

/** What changed from `before` to `after` (either none). */
export function changedFiles(before, after) {
	/** @type {ChangedFile[]} */
	const changed = [];
	const was = before ?? {};
	const now = after ?? {};
	for (const path of Object.keys(now).sort()) {
		if (!(path in was)) changed.push({ path, status: 'added' });
		else if (was[path] !== now[path]) changed.push({ path, status: 'changed' });
	}
	for (const path of Object.keys(was).sort()) if (!(path in now)) changed.push({ path, status: 'deleted' });
	return changed;
}

/** A mod's name, checked. */
export function checkName(name) {
	if (typeof name !== 'string' || !MOD_NAME.test(name) || RESERVED.has(name)) throw refused(t('改装的名字要用小写字母开头，只含小写字母、数字和 -，最多 40 个字：{name}', { name: String(name) }));
	return name;
}

/** A mod's files, checked: their paths, sizes, its entry. */
function checkFiles(files) {
	const paths = Object.keys(files);
	if (paths.length > MOST_FILES) throw refused(t('一个改装最多 {count} 个文件', { count: MOST_FILES }));
	let total = 0;
	for (const path of paths) {
		if (!FILE_PATH.test(path) || path.split('/').some((part) => part === '..' || part.startsWith('.'))) throw refused(t('文件路径不对：{path}（相对改装的文件夹；只能是 .ts .js .mjs .css .json .md .svg .txt）', { path }));
		const text = files[path];
		if (typeof text !== 'string') throw refused(t('文件 {path} 的内容要是文字', { path }));
		const size = Buffer.byteLength(text);
		if (size > LARGEST_FILE) throw refused(t('文件 {path} 太大了（最多 {limit} KB）', { path, limit: LARGEST_FILE / 1024 }));
		total += size;
	}
	if (total > LARGEST_MOD) throw refused(t('一个改装的文件加起来最多 {limit} KB', { limit: LARGEST_MOD / 1024 }));
	if (paths.length && !(ENTRY in files)) throw refused(t('改装要有入口文件 {entry}（导出 name、inject、apply(ctx)）', { entry: ENTRY }));
	return files;
}

/** What a mod says it is (`export const description = '…'` in its entry). */
function descriptionOf(source) {
	return /export\s+const\s+description\s*=\s*(['"`])((?:(?!\1).){1,300})\1/u.exec(source ?? '')?.[2] ?? null;
}

/**
 * What of the RetainNote's asking for the author's leave a mod's files reach for (the address it is answered at, its CSS
 * guard): none may (a mod is an AI's, which would give itself the leave). Its card may be restyled (its class named in
 * CSS), never hidden (page/render.tsx's guard) nor pressed by a script (its buttons take the author's own clicks only),
 * and its slot is refused (`ctx.ui` keeps `ai.card.permission` locked). The first found, as a compile error; null:
 * none. A check of the words, not a sandbox: what a mod runs, runs in the page.
 */
const LEAVE_PARTS = /\/permissions\/|permissions%2F|request_permission|retainnote-guard/iu;
function leaveTouched(files) {
	for (const [path, text] of Object.entries(files)) {
		const found = LEAVE_PARTS.exec(text);
		if (!found) continue;
		const line = text.slice(0, found.index).split('\n').length;
		return { text: t('改装不能碰 RetainNote 问作者要不要允许的卡片和它的回答（{what}）：只能用 ctx.styles、ctx.theme 改它的样子', { what: found[0] }), file: path, line, column: null };
	}
	return null;
}

export class Mods {
	/** @type {string} */
	root;
	#warn;
	/** @type {Map<string, Compiled>} */
	#compiled = new Map();
	/** @type {Map<string, PageStatus>} what the page said of each mod, as it loaded it */
	#status = new Map();
	/** @type {Map<string, Array<PageStatus>>} */
	#errors = new Map();
	/** @type {Set<(event: { names: string[] }) => void>} */
	#listeners = new Set();
	/** @type {Set<() => void>} waiting for the page to say how a mod went */
	#waiting = new Set();
	/** @type {{ at: string, slots: unknown[], page: string | null, lookedAt: number } | null} */
	#uiMap = null;
	/** One change at a time (versions numbered in turn). */
	#queue = Promise.resolve();
	/** @type {import('node:fs').FSWatcher | null} */
	#watcher = null;
	#settle = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
	#esbuild = /** @type {Promise<typeof import('esbuild')> | null} */ (null);

	/** @param {{ root: string, warn?: (message: string) => void }} options */
	constructor({ root, warn = () => {} }) {
		this.root = resolve(root);
		this.#warn = warn;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { status: this.#status, errors: this.#errors, listeners: this.#listeners, waiting: this.#waiting, uiMap: this.#uiMap, queue: this.#queue };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#status = state.status;
		this.#errors = state.errors;
		this.#listeners = state.listeners;
		this.#waiting = state.waiting;
		this.#uiMap = state.uiMap;
		this.#queue = state.queue;
	}

	#folder(name) {
		return join(this.root, checkName(name));
	}

	#historyFile(name) {
		return join(this.root, '.history', `${checkName(name)}.json`);
	}

	#stateFile() {
		return join(this.root, '.state.json');
	}

	/** One change at a time, in the order asked. */
	#serial(work) {
		const done = this.#queue.then(work, work);
		this.#queue = done.catch(() => {});
		return done;
	}

	/** The mods' names: their folders. */
	async names() {
		const entries = await readdir(this.root, { withFileTypes: true }).catch(() => []);
		return entries.filter((entry) => entry.isDirectory() && MOD_NAME.test(entry.name)).map((entry) => entry.name).sort();
	}

	/** A mod's files as they are on disk (none: null). */
	async files(name) {
		const folder = this.#folder(name);
		/** @type {Record<string, string>} */
		const found = {};
		const walk = async (dir, depth) => {
			const entries = await readdir(dir, { withFileTypes: true }).catch(() => null);
			if (!entries) return false;
			for (const entry of entries) {
				if (entry.name.startsWith('.')) continue;
				const path = join(dir, entry.name);
				if (entry.isDirectory()) {
					if (depth < 4) await walk(path, depth + 1);
					continue;
				}
				const inside = relative(folder, path).split(sep).join('/');
				if (!entry.isFile() || !FILE_PATH.test(inside)) continue;
				const info = await stat(path).catch(() => null);
				if (!info || info.size > LARGEST_FILE) continue;
				found[inside] = await readFile(path, 'utf8');
			}
			return true;
		};
		return (await walk(folder, 0)) ? found : null;
	}

	/** @returns {Promise<{ versions: Version[] }>} */
	async #history(name) {
		try {
			const kept = JSON.parse(await readFile(this.#historyFile(name), 'utf8'));
			return { versions: Array.isArray(kept?.versions) ? kept.versions : [] };
		} catch {
			return { versions: [] };
		}
	}

	async #keepHistory(name, history) {
		const file = this.#historyFile(name);
		await mkdir(dirname(file), { recursive: true });
		const kept = { versions: history.versions.slice(-KEPT_VERSIONS) };
		await writeFile(`${file}.tmp`, JSON.stringify(kept));
		await rename(`${file}.tmp`, file);
	}

	/** Those turned off. */
	async disabled() {
		try {
			const state = JSON.parse(await readFile(this.#stateFile(), 'utf8'));
			return Array.isArray(state?.disabled) ? state.disabled.filter((name) => typeof name === 'string') : [];
		} catch {
			return [];
		}
	}

	/** A version kept of `files` (null: the mod taken away), from `parent`. */
	async #record(name, files, { by, note, parent }) {
		const history = await this.#history(name);
		const n = (history.versions.at(-1)?.n ?? 0) + 1;
		/** @type {Version} */
		const version = { n, at: new Date().toISOString(), by, note, hash: files ? filesHash(files) : null, files, parent };
		history.versions.push(version);
		await this.#keepHistory(name, history);
		return version;
	}

	/** The latest version of a mod, if any is kept. */
	async latest(name) {
		return (await this.#history(name)).versions.at(-1) ?? null;
	}

	/** Puts `files` on disk as the mod's (null: its folder taken away). */
	async #lay(name, files) {
		const folder = this.#folder(name);
		if (!files) {
			await rm(folder, { recursive: true, force: true });
			return;
		}
		const before = (await this.files(name)) ?? {};
		for (const path of Object.keys(before)) if (!(path in files)) await rm(join(folder, path), { force: true });
		for (const [path, text] of Object.entries(files)) {
			const file = join(folder, path);
			if (!file.startsWith(folder + sep)) throw refused(t('文件路径不对：{path}', { path }));
			if (before[path] === text) continue;
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, text);
		}
	}

	/**
	 * Writes files of a mod (made if it is not there): `files` path → text (null: that file taken away); `replace`, those
	 * not named taken away. A version kept; the page told. What changed, and how it compiled.
	 * @param {string} name
	 * @param {Record<string, string | null>} files
	 * @param {{ replace?: boolean, by?: string, note?: string }} [options]
	 */
	write(name, files, { replace = false, by = 'ai', note = '' } = {}) {
		checkName(name);
		if (!files || typeof files !== 'object' || Array.isArray(files)) throw refused(t('files 要是 { 路径: 内容 } 的对象'));
		return this.#serial(async () => {
			const before = await this.files(name);
			/** @type {Record<string, string>} */
			const next = replace ? {} : { ...(before ?? {}) };
			for (const [path, text] of Object.entries(files)) {
				if (text === null) delete next[path];
				else next[path] = text;
			}
			checkFiles(next);
			if (!Object.keys(next).length) throw refused(t('改装不能没有文件；要去掉它用撤销，或关掉它'));
			const changed = changedFiles(before, next);
			const previous = await this.#ensureKept(name, before);
			if (!changed.length) return { name, version: previous?.n ?? null, before: previous?.n ?? null, changed, compile: await this.compile(name), unchanged: true };
			await this.#lay(name, next);
			const version = await this.#record(name, next, { by, note, parent: previous?.n ?? null });
			this.#tell([name]);
			return { name, version: version.n, before: previous?.n ?? null, changed, compile: await this.compile(name) };
		});
	}

	/** The mod as it is now kept as a version, if it is not (made by hand, before any was kept): the latest. */
	async #ensureKept(name, files) {
		const latest = await this.latest(name);
		const hash = files ? filesHash(files) : null;
		if ((latest?.hash ?? null) === hash) return latest;
		if (!files && !latest) return null;
		return this.#record(name, files, { by: 'hand', note: t('手动改的'), parent: latest?.n ?? null });
	}

	/**
	 * Puts back version `n` of a mod (0: as before it was made: taken away) as a version of its own, its parent that
	 * version's, so that undoing it goes on back.
	 */
	restore(name, n, { by = 'ai', note = '' } = {}) {
		checkName(name);
		return this.#serial(() => this.#restore(name, n, { by, note }));
	}

	async #restore(name, n, { by, note }) {
		const history = await this.#history(name);
		const before = await this.files(name);
		const current = await this.#ensureKept(name, before);
		const target = n === 0 ? null : history.versions.find((version) => version.n === n);
		if (n !== 0 && !target) throw refused(t('改装 {name} 没有第 {n} 版（可能太旧，没留着）', { name, n }), 404);
		const files = target ? target.files : null;
		const changed = changedFiles(before, files);
		await this.#lay(name, files);
		const version = await this.#record(name, files, { by, note: note || (files ? t('回到第 {n} 版', { n }) : t('去掉了这个改装')), parent: target ? target.parent : null });
		this.#tell([name]);
		return { name, version: version.n, before: current?.n ?? null, restored: n, changed, compile: files ? await this.compile(name) : null };
	}

	/** Undoes the latest change of a mod: back to the version it came from (none: the mod taken away). */
	undo(name, { by = 'ai' } = {}) {
		checkName(name);
		return this.#serial(async () => {
			const current = await this.#ensureKept(name, await this.files(name));
			if (!current) throw refused(t('没有叫 {name} 的改装', { name }), 404);
			if (!current.files && current.parent === null) throw refused(t('改装 {name} 已经没有了，没有可撤销的', { name }), 409);
			return this.#restore(name, current.parent ?? 0, { by, note: t('撤销了第 {n} 版', { n: current.n }) });
		});
	}

	/** Turns a mod on or off (kept beside them); the page told. */
	async setEnabled(name, enabled) {
		checkName(name);
		return this.#serial(async () => {
			if (!(await this.names()).includes(name)) throw refused(t('没有叫 {name} 的改装', { name }), 404);
			const off = new Set(await this.disabled());
			if (enabled) off.delete(name);
			else off.add(name);
			await mkdir(this.root, { recursive: true });
			await writeFile(this.#stateFile(), JSON.stringify({ disabled: [...off].sort() }, null, '\t'));
			this.#tell([name]);
			return { name, enabled };
		});
	}

	/** A mod's versions, the latest first (without their files: what changed in each). */
	async history(name) {
		const versions = (await this.#history(name)).versions;
		return versions
			.map((version, at) => ({ n: version.n, at: version.at, by: version.by, note: version.note, parent: version.parent, removed: !version.files, changed: changedFiles(versions[at - 1]?.files ?? null, version.files).map((file) => `${file.status === 'added' ? '+' : file.status === 'deleted' ? '-' : '~'}${file.path}`) }))
			.reverse();
	}

	#loadEsbuild() {
		return (this.#esbuild ??= import('esbuild'));
	}

	/**
	 * A mod compiled for the page (esbuild: TypeScript, its own files bundled; a file outside its folder, or a package,
	 * refused: what it uses comes from `ctx`). Kept by its files' fingerprint.
	 * @returns {Promise<Compiled | null>}
	 */
	async compile(name) {
		const files = await this.files(name);
		if (!files) return null;
		const hash = filesHash(files);
		const kept = this.#compiled.get(name);
		if (kept?.hash === hash) return kept;
		// By its real name (a temporary folder is under a link on macOS): the files named from it, not from elsewhere.
		const folder = await realpath(this.#folder(name));
		/** @type {Compiled} */
		let result;
		const touching = leaveTouched(files);
		if (!(ENTRY in files)) {
			result = { ok: false, code: null, hash, errors: [{ text: t('没有入口文件 {entry}', { entry: ENTRY }), file: null, line: null, column: null }] };
		} else if (touching) {
			result = { ok: false, code: null, hash, errors: [touching] };
		} else {
			const esbuild = await this.#loadEsbuild();
			try {
				const built = await esbuild.build({
					entryPoints: [join(folder, ENTRY)],
					absWorkingDir: folder,
					bundle: true,
					write: false,
					format: 'esm',
					platform: 'browser',
					target: 'es2022',
					sourcemap: 'inline',
					sourceRoot: `retainnote-mods/${name}/`,
					logLevel: 'silent',
					loader: { '.css': 'text', '.svg': 'text', '.md': 'text', '.txt': 'text' },
					plugins: [{
						name: 'mod-files-only',
						setup(build) {
							build.onResolve({ filter: /.*/ }, (args) => {
								if (args.kind === 'entry-point') return null;
								const inside = resolve(args.resolveDir, args.path);
								if (!/^\.\.?\//u.test(args.path) || !(inside === folder || inside.startsWith(folder + sep))) {
									return { errors: [{ text: t('改装只能 import 自己文件夹里的文件（{path}）；RetainNote 给的东西从 ctx 拿，类型用 import type', { path: args.path }) }] };
								}
								return null;
							});
						},
					}],
				});
				result = { ok: true, code: built.outputFiles[0]?.text ?? '', hash, errors: [] };
			} catch (error) {
				const errors = /** @type {any} */ (error)?.errors ?? [{ text: error instanceof Error ? error.message : String(error) }];
				result = {
					ok: false,
					code: null,
					hash,
					errors: errors.map((/** @type {any} */ each) => ({ text: String(each.text ?? ''), file: each.location?.file ? String(each.location.file) : null, line: each.location?.line ?? null, column: each.location?.column ?? null })),
				};
			}
		}
		this.#compiled.set(name, result);
		return result;
	}

	/** What the page said as it loaded a mod (its files' fingerprint, how it went: active, failed and why). */
	report({ name, hash, state, error = null, where = null }) {
		checkName(name);
		if (typeof hash !== 'string' || typeof state !== 'string') throw refused(t('要说是哪一版、怎么样了'));
		/** @type {PageStatus} */
		const status = { hash, state, error: typeof error === 'string' ? error.slice(0, 4000) : null, where: typeof where === 'string' ? where.slice(0, 200) : null, at: new Date().toISOString() };
		// An error of a step drawn or a button run: kept with the others, the state left as the load said it.
		if (state === 'error') {
			const errors = [...(this.#errors.get(name) ?? []), status].slice(-KEPT_ERRORS);
			this.#errors.set(name, errors);
		} else {
			this.#status.set(name, status);
			if (status.error) this.#errors.set(name, [...(this.#errors.get(name) ?? []), status].slice(-KEPT_ERRORS));
		}
		for (const wake of this.#waiting) wake();
		return { ok: true };
	}

	/** How the page has the mod at this fingerprint, once it says (none said within `patience` ms: null). */
	async statusOf(name, hash, patience = 0) {
		const now = () => {
			const status = this.#status.get(name);
			return status && status.hash === hash ? status : null;
		};
		if (now() || patience <= 0) return now();
		return new Promise((done) => {
			const wake = () => {
				if (!now()) return;
				finish();
			};
			const finish = () => {
				clearTimeout(timer);
				this.#waiting.delete(wake);
				done(now());
			};
			const timer = setTimeout(finish, patience);
			this.#waiting.add(wake);
		});
	}

	/** The errors the page reported of a mod since `since` (ISO), the latest last. */
	errorsOf(name, since = '') {
		return (this.#errors.get(name) ?? []).filter((error) => error.at >= since);
	}

	/**
	 * Each mod: what it says it is, on or off, its latest version, its files, how it compiled, how the page has it, the
	 * errors it reported.
	 */
	async list() {
		const off = new Set(await this.disabled());
		const listed = [];
		for (const name of await this.names()) {
			const files = (await this.files(name)) ?? {};
			const compiled = await this.compile(name);
			const latest = await this.latest(name);
			const hash = filesHash(files);
			const page = this.#status.get(name) ?? null;
			listed.push({
				name,
				description: descriptionOf(files[ENTRY]),
				enabled: !off.has(name),
				version: latest?.hash === hash ? latest.n : null,
				hash,
				files: Object.keys(files).sort(),
				compile: compiled ? { ok: compiled.ok, errors: compiled.errors } : null,
				page: page && page.hash === hash ? page : null,
				errors: this.errorsOf(name).filter((error) => error.hash === hash).map(({ at, error, where }) => ({ at, error, where })),
			});
		}
		return listed;
	}

	/**
	 * The UI map, as a page said it: the slots on screen, their items. Of two pages (the RetainNote, the AI's window of its
	 * own), the one the author looked at last (`lookedAt`) is kept; the other's map does not overwrite it, its own later
	 * ones do. Whether it was kept.
	 */
	setUiMap(map) {
		const slots = Array.isArray(map?.slots) ? map.slots.slice(0, 200) : [];
		const page = typeof map?.page === 'string' ? map.page.slice(0, 40) : null;
		const lookedAt = Number.isFinite(map?.lookedAt) ? Number(map.lookedAt) : 0;
		const kept = this.#uiMap;
		if (kept && kept.page !== page && lookedAt < kept.lookedAt) return false;
		this.#uiMap = { at: new Date().toISOString(), slots, page, lookedAt };
		return true;
	}

	/** The UI map kept (without which page said it). */
	uiMap() {
		if (!this.#uiMap) return null;
		const { at, slots } = this.#uiMap;
		return { at, slots };
	}

	/** Told when mods change (written here, by hand, turned on or off): their names. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#tell(names) {
		for (const name of names) this.#compiled.delete(name);
		for (const listener of this.#listeners) {
			try {
				listener({ names });
			} catch (error) {
				this.#warn(`[mods] ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	}

	/**
	 * Follows the folder: a mod changed on disk by hand (not here) is kept as a version once it has stayed a moment, and
	 * the page told. Returns how to stop.
	 */
	async follow() {
		await mkdir(this.root, { recursive: true });
		try {
			this.#watcher = watch(this.root, { recursive: true }, (_event, file) => {
				const first = String(file ?? '').split(/[\\/]/u)[0] ?? '';
				if (!MOD_NAME.test(first)) return;
				if (this.#settle) clearTimeout(this.#settle);
				this.#settle = setTimeout(() => void this.#settled(), 300);
			});
			this.#watcher.on('error', () => this.#watcher?.close());
			this.#watcher.unref?.();
		} catch (error) {
			this.#warn(`[mods] ${t('跟不上改装文件夹的变化：{error}', { error: error instanceof Error ? error.message : String(error) })}`);
		}
		return () => {
			if (this.#settle) clearTimeout(this.#settle);
			this.#watcher?.close();
		};
	}

	/** After changes on disk: those whose files are not their latest version kept, and told. */
	#settled() {
		return this.#serial(async () => {
			const changed = [];
			const names = new Set([...(await this.names())]);
			const kept = await readdir(join(this.root, '.history')).catch(() => []);
			for (const file of kept) if (file.endsWith('.json') && MOD_NAME.test(file.slice(0, -5))) names.add(file.slice(0, -5));
			for (const name of names) {
				const files = await this.files(name);
				const latest = await this.latest(name);
				const hash = files ? filesHash(files) : null;
				if ((latest?.hash ?? null) === hash) continue;
				if (files) {
					try {
						checkFiles(files);
					} catch {
						// Kept all the same: what is there is what the page loads (and says what is wrong with).
					}
				}
				await this.#record(name, files, { by: 'hand', note: files ? t('手动改的') : t('文件夹被删掉了'), parent: latest?.n ?? null });
				changed.push(name);
			}
			if (changed.length) this.#tell(changed);
		}).catch((error) => this.#warn(`[mods] ${error instanceof Error ? error.message : String(error)}`));
	}
}

/** Where the mods are: RETAINNOTE_MODS_DIR, else `.retainnote-mods/` beside the RetainNote's code. An installed app's
 * code may be read-only (/Applications, /opt): the desktop passes RETAINNOTE_RUNTIME_ROOT, a folder it can write. */
export function modsRoot(projectRoot, env = process.env) {
	return env.RETAINNOTE_MODS_DIR ? resolve(env.RETAINNOTE_MODS_DIR) : resolve(env.RETAINNOTE_RUNTIME_ROOT || projectRoot, '.retainnote-mods');
}
