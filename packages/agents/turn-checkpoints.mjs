import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, realpath, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import { promisify } from 'node:util';

import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from './atomic-write.mjs';

const run = promisify(execFile);

/**
 * The notes (blog/) as they were before and after each turn of the AI panel's conversations: what a turn changed
 * listed under it (改了哪些文件), each change looked at and undone, a conversation gone back to where it was said
 * (回退) with its files as they were then.
 *
 * Kept as git trees in a repository of the RetainNote's own (its cache; never the notes' own git, never pushed): a
 * snapshot is the notes' files written into its index and the index written as a tree, so only what changed since
 * the last one is read and kept (the first takes a second or two; the next ones, a few hundredths). Pictures,
 * videos, PDFs, archives and files over 1 MB are not copied: their size and when they changed are kept instead
 * (`SKIPPED_FILE` in the tree), so a turn that changed one says so, and one it made can be taken away, but one it
 * changed cannot be put back.
 *
 * The same, of a conversation's own working folder (chat-workspaces.mjs; a 子 AI's: its parent's), given `limits`: a
 * folder that may hold a computation's output, so more is left out (`WORKSPACE_LIMITS` in
 * src/retainnote/server/ai/workspace-checkpoints.mjs): files that keep keys never copied (noted by their size and
 * time only, never read), tools' folders of their own (a virtualenv) not looked into, at most `budget` bytes newly
 * copied in a snapshot (more noted), and a folder of more than `maxFiles` files not kept at all (that snapshot
 * refused: the turn not listed).
 * Nothing is followed out of the folder: links are left out, and a file is never put back through one.
 */

/** Files larger than this are not copied, only noted. */
const LARGEST = 1024 * 1024;
/** Extensions of files not copied, only noted (they are large and an AI rarely edits them). */
const NOT_COPIED = new Set([
	'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'tif', 'tiff', 'bmp', 'ico', 'psd',
	'mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', 'mp3', 'm4a', 'wav', 'aiff', 'flac', 'ogg',
	'pdf', 'zip', '7z', 'gz', 'tgz', 'bz2', 'xz', 'rar', 'tar', 'dmg',
	'npz', 'npy', 'pkl', 'pyc', 'chk', 'docx', 'pptx', 'xlsx', 'doc', 'ppt', 'xls',
]);
/** Folders never looked into: tools' own, and the RetainNote's own history of the files (ai/history). */
const SKIPPED_FOLDERS = new Set(['.git', 'node_modules', '__pycache__']);
/** Where a snapshot notes the files not copied (path → [size, mtime ms]). */
const SKIPPED_FILE = '.retainnote-not-copied.json';
const isMetadata = (path) => /^\.[a-z][a-z0-9-]*-not-copied\.json$/u.test(path);

/**
 * @typedef {{ path: string, status: 'added' | 'changed' | 'deleted', added?: number, removed?: number, copied: boolean }} Changed
 * a file a turn changed: `added`/`removed`, its lines (text kept in the snapshot); `copied`, whether how it was
 * before is kept (one added can always be taken away)
 */

/**
 * @typedef {{ budget?: number, maxFiles?: number, skipFolders?: Iterable<string>, secret?: ((path: string) => boolean) | null }} Limits
 * what a snapshot leaves out besides pictures and large files: `budget`, bytes newly copied in one (files not copied
 * before; past it, noted); `maxFiles`, more files than this and no snapshot (it throws, `code` 'TOO_MANY_FILES');
 * `skipFolders`, folders not looked into; `secret`, files never read (a path from the root): noted only
 */

/** Where the repository of a root's snapshots is, in `folder`. */
export const checkpointsGitDir = (root, folder) => join(folder, `${createHash('sha1').update(root).digest('hex').slice(0, 12)}.git`);

export class TurnCheckpoints {
	/** Files as last seen (path → `size:mtime`): one not changed since is not counted against `budget` again. */
	#seen = new Map();

	/**
	 * @param {string} root the folder whose files are kept (blog/)
	 * @param {string} folder where the repository goes (the RetainNote's cache); one for each root, by its path
	 * @param {Limits} [limits] none: the notes' (all but pictures and large files)
	 * @param {{ exclusive?: (path: string, task: () => Promise<unknown>) => Promise<unknown> }} [options] `exclusive`: runs
	 * what puts the file `path` (from the root) back while nothing else writes it (a page's lock)
	 */
	constructor(root, folder, { budget = Infinity, maxFiles = Infinity, skipFolders = [], secret = null } = {}, { exclusive = (_path, task) => task() } = {}) {
		this.root = root;
		this.exclusive = exclusive;
		this.gitDir = checkpointsGitDir(root, folder);
		this.limits = { budget, maxFiles, skipFolders: new Set(skipFolders), secret };
		/** One thing at a time on the index. */
		this.queue = Promise.resolve();
		this.ready = null;
	}

	/** Runs `work` once those before it are done (each takes the index). */
	#then(work) {
		const done = this.queue.then(work, work);
		this.queue = done.catch(() => {});
		return done;
	}

	async #git(args, input = null) {
		const options = { env: { ...process.env, GIT_DIR: this.gitDir, GIT_WORK_TREE: this.root, GIT_CONFIG_NOSYSTEM: '1' }, maxBuffer: 256 * 1024 * 1024, encoding: 'buffer', windowsHide: true };
		const settings = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'gc.auto=0', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false'];
		if (input === null) return (await run('git', [...settings, ...args], options)).stdout;
		return new Promise((resolve, reject) => {
			const child = spawn('git', [...settings, ...args], { env: options.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
			const out = [];
			const err = [];
			child.stdout.on('data', (chunk) => out.push(chunk));
			child.stderr.on('data', (chunk) => err.push(chunk));
			child.on('error', reject);
			child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(Buffer.concat(err).toString('utf8').trim() || `git ${args[0]}: ${code}`))));
			child.stdin.on('error', () => {});
			child.stdin.end(input);
		});
	}

	async #ready() {
		this.ready ??= (async () => {
			if (existsSync(join(this.gitDir, 'HEAD'))) return;
			await mkdir(dirname(this.gitDir), { recursive: true });
			// Each new chat has its own workspace. Hide both first-run processes, just like #git.
			const options = { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' }, windowsHide: true };
			await run('git', ['--git-dir', this.gitDir, 'init', '-q'], options);
			await run('git', ['--git-dir', this.gitDir, 'config', 'core.bare', 'false'], options);
		})();
		try {
			await this.ready;
		} catch (error) {
			this.ready = null;
			throw error;
		}
	}

	/** The notes as they are now, kept: the tree's name, to compare and go back to. */
	take() {
		return this.#then(async () => {
			await this.#ready();
			const { budget, maxFiles, skipFolders, secret } = this.limits;
			const files = await walk(this.root, { skip: skipFolders, limit: maxFiles });
			const indexed = (await this.#git(['ls-files', '-z'])).toString('utf8').split('\0').filter(Boolean);
			const copied = [];
			/** @type {Record<string, [number, number]>} */
			const noted = {};
			if (budget === Infinity && !secret) {
				for (const [path, info] of files) {
					if (info.size > LARGEST || NOT_COPIED.has(extensionOf(path))) noted[path] = [info.size, Math.round(info.mtimeMs)];
					else copied.push(path);
				}
			} else {
				// Decided once: one copied before stays copied, one noted (and not changed since) stays noted, so that
				// nothing seems changed for being copied one time and not the next. Only the others (new, or changed) are
				// counted against the budget, in order.
				const before = new Set(indexed);
				const notedBefore = await this.#notedInIndex();
				// Just begun (none seen yet): those copied before taken as they were.
				const fresh = this.#seen.size === 0;
				let left = budget;
				for (const [path, info] of [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
					const mtime = Math.round(info.mtimeMs);
					const stamp = `${info.size}:${mtime}`;
					const was = notedBefore[path];
					const same = fresh || this.#seen.get(path) === stamp;
					this.#seen.set(path, stamp);
					if (info.size > LARGEST || NOT_COPIED.has(extensionOf(path)) || secret?.(path)) noted[path] = [info.size, mtime];
					else if (was && was[0] === info.size && was[1] === mtime) noted[path] = was;
					else if (before.has(path) && same) copied.push(path);
					else if (info.size <= left) {
						copied.push(path);
						left -= info.size;
					} else noted[path] = [info.size, mtime];
				}
				for (const path of this.#seen.keys()) if (!files.has(path)) this.#seen.delete(path);
			}
			const wanted = new Set(copied);
			// Those copied before that are no more (gone, or grown past LARGEST): out of the index.
			const left = indexed.filter((path) => !wanted.has(path) && path !== SKIPPED_FILE);
			if (left.length) await this.#git(['update-index', '--force-remove', '-z', '--stdin'], nulled(left));
			// Unchanged files are not read again (the index knows their size and time).
			if (copied.length) await this.#git(['update-index', '--add', '--remove', '-z', '--stdin'], nulled(copied));
			const blob = (await this.#git(['hash-object', '-w', '--stdin'], JSON.stringify(noted))).toString('utf8').trim();
			await this.#git(['update-index', '--add', '--cacheinfo', `100644,${blob},${SKIPPED_FILE}`]);
			return (await this.#git(['write-tree'])).toString('utf8').trim();
		});
	}

	/** The files noted (not copied) in the last snapshot, as its index has them (none: no snapshot yet). */
	async #notedInIndex() {
		try {
			return JSON.parse((await this.#git(['cat-file', 'blob', `:${SKIPPED_FILE}`])).toString('utf8'));
		} catch {
			return {};
		}
	}

	/** What changed from the snapshot `from` to `to`, by path. @returns {Promise<Changed[]>} */
	async changes(from, to) {
		if (!isTree(from) || !isTree(to)) throw Object.assign(new Error(t('没有这个快照')), { statusCode: 404 });
		if (from === to) return [];
		await this.#ready();
		const STATUS = { A: 'added', M: 'changed', D: 'deleted', T: 'changed' };
		/** @type {Map<string, Changed>} */
		const found = new Map();
		const named = (await this.#git(['diff-tree', '-r', '-z', '--no-renames', '--name-status', from, to])).toString('utf8').split('\0');
		for (let at = 0; at + 1 < named.length; at += 2) {
			const [status, path] = [named[at], named[at + 1]];
			if (!path || isMetadata(path)) continue;
			found.set(path, { path, status: STATUS[status[0]] ?? 'changed', copied: true });
		}
		const counted = (await this.#git(['diff-tree', '-r', '-z', '--no-renames', '--numstat', from, to])).toString('utf8').split('\0');
		for (const line of counted) {
			const [added, removed, path] = line.split('\t');
			const entry = path ? found.get(path) : null;
			if (entry && added !== '-') Object.assign(entry, { added: Number(added), removed: Number(removed) });
		}
		// Those not copied, by their size and time.
		const [before, after] = await Promise.all([this.#noted(from), this.#noted(to)]);
		for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
			const was = before[path];
			const is = after[path];
			if (was && is && was[0] === is[0] && was[1] === is[1]) continue;
			const copiedBefore = found.get(path);
			// Copied on one side, noted on the other (grown past LARGEST, or come down under it).
			if (copiedBefore) {
				found.set(path, { path, status: 'changed', copied: Boolean(!was && copiedBefore.status !== 'added') });
				continue;
			}
			found.set(path, { path, status: !was ? 'added' : !is ? 'deleted' : 'changed', copied: !was });
		}
		return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
	}

	/** A file in two snapshots, as text (null: not there, or not kept as text). */
	async texts(from, to, path) {
		if (!isTree(from) || !isTree(to)) throw Object.assign(new Error(t('没有这个快照')), { statusCode: 404 });
		const name = safePath(path);
		await this.#ready();
		const [before, after] = await Promise.all([this.#text(from, name), this.#text(to, name)]);
		return { path: name, before, after };
	}

	/** Those of `paths` not as they were in the snapshot `tree` now (changed since). */
	async changedSince(tree, paths) {
		const now = await this.take();
		const changed = new Set((await this.changes(tree, now)).map((entry) => entry.path));
		return paths.filter((path) => changed.has(path));
	}

	/**
	 * Puts `paths` back as they were in the snapshot `tree`: one kept, written; one not there then, taken away; one
	 * not copied (a picture changed), left, said so. The notes as they were just before kept first (a snapshot,
	 * returned), so that this too can be undone.
	 */
	async restore(tree, paths) {
		if (!isTree(tree)) throw Object.assign(new Error(t('没有这个快照')), { statusCode: 404 });
		const names = [...new Set(paths.map(safePath))];
		const before = await this.take();
		return this.#then(async () => {
			const noted = await this.#noted(tree);
			const kept = new Set((await this.#git(['ls-tree', '-r', '-z', '--name-only', tree, '--', ...names])).toString('utf8').split('\0').filter(Boolean));
			const restored = [];
			const failed = [];
			for (const path of names) {
				const file = join(this.root, path);
				try {
					await this.exclusive(path, async () => {
						// Never through a link out of the folder (one made since in its place).
						if (!(await within(this.root, file))) {
							failed.push({ path, why: t('它所在的文件夹是指向别处的链接，不放回去') });
							return;
						}
						if (kept.has(path)) {
							const content = await this.#git(['cat-file', 'blob', `${tree}:${path}`]);
							await mkdir(dirname(file), { recursive: true });
							if (!(await within(this.root, file))) throw new Error(t('它所在的文件夹是指向别处的链接，不放回去'));
							// A link in its place taken away, not written through.
							if ((await lstat(file).catch(() => null))?.isSymbolicLink()) await rm(file, { force: true });
							await atomicWriteText(file, content);
							restored.push(path);
						} else if (noted[path]) {
							const info = await lstat(file).catch(() => null);
							if (info && info.size === noted[path][0] && Math.round(info.mtimeMs) === noted[path][1]) return;
							failed.push({ path, why: t('图片、视频、大文件没有留底，放不回去') });
						} else {
							await rm(file, { force: true });
							restored.push(path);
						}
					});
				} catch (error) {
					failed.push({ path, why: error instanceof Error ? error.message : String(error) });
				}
			}
			return { restored, failed, before };
		});
	}

	async #noted(tree) {
		try {
			return JSON.parse((await this.#git(['cat-file', 'blob', `${tree}:${SKIPPED_FILE}`])).toString('utf8'));
		} catch {
			// Find the sidecar by its file format in historical trees, whose IDs must stay stable.
			const entries = (await this.#git(['ls-tree', '-z', '--name-only', tree])).toString('utf8').split('\0');
			const metadata = entries.filter(isMetadata);
			if (metadata.length !== 1 || metadata[0] === SKIPPED_FILE) {
				throw Object.assign(new Error(t('没能读取快照的文件记录')), { statusCode: 422 });
			}
			return JSON.parse((await this.#git(['cat-file', 'blob', `${tree}:${metadata[0]}`])).toString('utf8'));
		}
	}

	async #text(tree, path) {
		try {
			const content = await this.#git(['cat-file', 'blob', `${tree}:${path}`]);
			return content.includes(0) ? null : content.toString('utf8');
		} catch {
			return null;
		}
	}
}

const isTree = (name) => typeof name === 'string' && /^[0-9a-f]{40}$/u.test(name);
const nulled = (paths) => `${paths.join('\0')}\0`;
const extensionOf = (path) => (/\.([^./]+)$/u.exec(path)?.[1] ?? '').toLowerCase();

/** A path under the root, as kept (forward slashes); one going out of it refused. */
function safePath(path) {
	const name = typeof path === 'string' ? normalize(path).split(sep).join('/') : '';
	if (!name || isAbsolute(name) || name.split('/').includes('..') || isMetadata(name)) throw Object.assign(new Error(t('文件的位置不对：{path}', { path: String(path) })), { statusCode: 400 });
	return name;
}

/**
 * The files under `root` (paths relative to it, `/` between folders) and their size and time; links left out (a link
 * to a folder not followed). `skip`: folders not looked into besides SKIPPED_FOLDERS; more than `limit` files: thrown.
 */
async function walk(root, { skip = new Set(), limit = Infinity } = {}, under = '', found = new Map()) {
	const entries = await readdir(join(root, under), { withFileTypes: true }).catch(() => []);
	const files = [];
	for (const entry of entries) {
		if (entry.name === '.DS_Store' || SKIPPED_FOLDERS.has(entry.name)) continue;
		if (entry.isDirectory() && (/^\..+-cache$/u.test(entry.name) || skip.has(entry.name))) continue;
		const path = under ? `${under}/${entry.name}` : entry.name;
		// The RetainNote's own copies of a page's files (ai/history), and of its versions.
		if (entry.isDirectory()) {
			if (entry.name === 'history' && under.split('/').at(-1) === 'ai') continue;
			await walk(root, { skip, limit }, path, found);
		} else if (entry.isFile() && !isMetadata(path)) {
			files.push(path);
		}
	}
	if (found.size + files.length > limit) throw Object.assign(new Error(t('文件太多（超过 {count} 个），不留底', { count: limit })), { code: 'TOO_MANY_FILES' });
	// A folder's files looked at all at once (thousands of notes: a tenth of a second, not one after another).
	const infos = await Promise.all(files.map((path) => lstat(join(root, path)).catch(() => null)));
	files.forEach((path, at) => infos[at]?.isFile() && found.set(path, infos[at]));
	return found;
}

/**
 * Whether `file` (under `root`) can be written or taken away without going out of `root`: the nearest folder on the way
 * to it that is there now is really in it (not reached through a link out). A link in the file's own place is taken
 * away by `restore`, never written through.
 */
async function within(root, file) {
	const top = await realpath(root);
	let folder = dirname(file);
	// Its nearest folder there now: where it really is must be in the root (mkdir would make the rest through it).
	for (;;) {
		const real = await realpath(folder).catch(() => null);
		if (real) {
			const tail = relative(top, real);
			if (tail === '..' || tail.startsWith(`..${sep}`) || isAbsolute(tail)) return false;
			break;
		}
		const up = dirname(folder);
		if (up === folder) return false;
		folder = up;
	}
	return true;
}
