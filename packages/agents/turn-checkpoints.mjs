import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';

import { t } from '@blog/i18n/index.mjs';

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

export class TurnCheckpoints {
	/**
	 * @param {string} root the folder whose files are kept (blog/)
	 * @param {string} folder where the repository goes (the RetainNote's cache); one for each root, by its path
	 */
	constructor(root, folder) {
		this.root = root;
		this.gitDir = join(folder, `${createHash('sha1').update(root).digest('hex').slice(0, 12)}.git`);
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
		const options = { env: { ...process.env, GIT_DIR: this.gitDir, GIT_WORK_TREE: this.root, GIT_CONFIG_NOSYSTEM: '1' }, maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' };
		const settings = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'gc.auto=0', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false'];
		if (input === null) return (await run('git', [...settings, ...args], options)).stdout;
		return new Promise((resolve, reject) => {
			const child = spawn('git', [...settings, ...args], { env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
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
			await run('git', ['--git-dir', this.gitDir, 'init', '-q'], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
			await run('git', ['--git-dir', this.gitDir, 'config', 'core.bare', 'false']);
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
			const copied = [];
			/** @type {Record<string, [number, number]>} */
			const noted = {};
			for (const [path, info] of await walk(this.root)) {
				if (info.size > LARGEST || NOT_COPIED.has(extensionOf(path))) noted[path] = [info.size, Math.round(info.mtimeMs)];
				else copied.push(path);
			}
			const wanted = new Set(copied);
			const indexed = (await this.#git(['ls-files', '-z'])).toString('utf8').split('\0').filter(Boolean);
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
					if (kept.has(path)) {
						const content = await this.#git(['cat-file', 'blob', `${tree}:${path}`]);
						await mkdir(dirname(file), { recursive: true });
						await writeFile(file, content);
						restored.push(path);
					} else if (noted[path]) {
						const info = await lstat(file).catch(() => null);
						if (info && info.size === noted[path][0] && Math.round(info.mtimeMs) === noted[path][1]) continue;
						failed.push({ path, why: t('图片、视频、大文件没有留底，放不回去') });
					} else {
						await rm(file, { force: true });
						restored.push(path);
					}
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

/** The files under `root` (paths relative to it, `/` between folders) and their size and time; links left out. */
async function walk(root, under = '', found = new Map()) {
	const entries = await readdir(join(root, under), { withFileTypes: true }).catch(() => []);
	const files = [];
	for (const entry of entries) {
		if (entry.name === '.DS_Store' || SKIPPED_FOLDERS.has(entry.name)) continue;
		if (entry.isDirectory() && /^\..+-cache$/u.test(entry.name)) continue;
		const path = under ? `${under}/${entry.name}` : entry.name;
		// The RetainNote's own copies of a page's files (ai/history), and of its versions.
		if (entry.isDirectory()) {
			if (entry.name === 'history' && under.split('/').at(-1) === 'ai') continue;
			await walk(root, path, found);
		} else if (entry.isFile() && !isMetadata(path)) {
			files.push(path);
		}
	}
	// A folder's files looked at all at once (thousands of notes: a tenth of a second, not one after another).
	const infos = await Promise.all(files.map((path) => lstat(join(root, path)).catch(() => null)));
	files.forEach((path, at) => infos[at]?.isFile() && found.set(path, infos[at]));
	return found;
}
