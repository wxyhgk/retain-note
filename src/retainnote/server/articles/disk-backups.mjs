import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

import { JOBS_FOLDER } from '@blog/compute/job-fence.mjs';
import { PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';

import { watchMade, watchWrites } from '../files/atomic-write.mjs';

/** How many of the newest versions are looked through for the same text. */
const RECENT = 5;
/**
 * How long a page found that was not known is waited on before it is taken as made outside the RetainNote: the RetainNote's
 * own (made, renamed) is told a moment after the disk has it.
 */
const APPEARED_WAIT = 1500;
/** How long after the RetainNote says it put a file (or made a page) a change seen there is still its own. */
const OWN_WAIT = 5000;
/** The most files of a folder put in at once looked through (a whole folder of pictures moved in). */
const FOLDER_FILES_MAX = 500;

/**
 * What an article was before something outside the RetainNote changed it (an AI's tools, the terminal, another editor),
 * kept in its history (`before-change`) whether it is open or not: the RetainNote knows each article's `index.md` as it
 * last saw it, and when the disk has something else, what it knew is kept first. What the RetainNote writes itself
 * (`atomicWriteText`) is known as it lands, so the author's own saves keep nothing here (they keep a version a while,
 * `keepWritten`). The editor keeps one too when the article is open; the same text is not kept twice.
 *
 * Each page changed or made outside the RetainNote is told (`outside`: 待看, to-review.mjs), with the files changed: its
 * `index.md`, and those of its `img/` and `assets/` (a widget's code, a picture; not a job's runs, `assets/jobs/`).
 * Those the RetainNote puts there itself (an upload, a copy, a move: `toldMade`) are not.
 */
export class DiskBackups {
	/** By folder name: its `index.md` as last seen. */
	#known = new Map();
	/** By folder name: its files in `img/` and `assets/` as last seen, by path in it (`size:mtime`). */
	#files = new Map();
	/** By folder name: the check going on, so two do not keep at once. */
	#checks = new Map();
	/** The pages found new waited on (#appeared), till they are told or not. */
	#appearing = new Set();
	#stops = [];
	/** Every article read once (start): one not known after that is new. */
	#ready = false;
	/** By folder name: when the RetainNote itself last wrote its `index.md`, or gave it that name. */
	#madeHere = new Map();
	/** By folder name: when the RetainNote made the page (wrote one not known, gave it its name, put it back). */
	#bornHere = new Map();
	/** By `<folder>/<path in it>`: when the RetainNote put a file (or a folder of them) there. */
	#filesHere = new Map();

	/**
	 * @param {string} blogRoot
	 * @param {import('./article-history.mjs').ArticleHistory} history
	 * @param {{ subscribe(listener: (changes: { slug: string, paths: string[] }[]) => void): () => void }} watcher
	 * @param {{ outside?: ((slug: string, files: Array<{ path: string, status: 'added' | 'changed' }>) => void) | null, appearedWait?: number }} [options]
	 */
	constructor(blogRoot, history, watcher, { outside = null, appearedWait = APPEARED_WAIT } = {}) {
		this.blogRoot = blogRoot;
		this.history = history;
		this.watcher = watcher;
		this.outside = outside;
		this.appearedWait = appearedWait;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { known: this.#known, files: this.#files, checks: this.#checks, appearing: this.#appearing, ready: this.#ready, madeHere: this.#madeHere, bornHere: this.#bornHere, filesHere: this.#filesHere };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#known = state.known;
		this.#files = state.files;
		this.#checks = state.checks;
		this.#appearing = state.appearing;
		this.#ready = state.ready;
		this.#madeHere = state.madeHere;
		this.#bornHere = state.bornHere;
		this.#filesHere = state.filesHere;
	}

	/** Reads every article once, then follows them; resolves when they are all known. */
	async start() {
		this.#stops.push(
			watchWrites((path, content) => {
				const at = this.#placeOf(path);
				if (!at) return;
				if (at.path !== 'index.md') return this.#madeAt(at.slug, at.path);
				if (!this.#known.has(at.slug)) this.#bornHere.set(at.slug, Date.now());
				this.#known.set(at.slug, content);
				this.#madeHere.set(at.slug, Date.now());
			}),
			watchMade((path) => {
				const at = this.#placeOf(path);
				if (!at) return;
				if (at.path) return this.#madeAt(at.slug, at.path);
				// A whole page (put back from the trash).
				this.#bornHere.set(at.slug, Date.now());
				this.#madeHere.set(at.slug, Date.now());
			}),
			this.watcher.subscribe((changes) => {
				for (const { slug, paths } of changes) {
					const files = paths.filter(isFollowed);
					if (files.length || paths.includes('') || paths.includes('index.md')) void this.check(slug, files);
				}
			}),
		);
		if (this.#ready) return;
		const folders = await readdir(this.blogRoot, { withFileTypes: true }).catch(() => []);
		await Promise.all(
			folders
				.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
				.map(async ({ name }) => {
					const [source, files] = await Promise.all([this.#read(name), this.#scan(name)]);
					// Written by the RetainNote while this was reading: that is newer.
					if (source !== null && !this.#known.has(name)) this.#known.set(name, source);
					if (source !== null && !this.#files.has(name)) this.#files.set(name, files);
				}),
		);
		this.#ready = true;
	}

	/** A page given another folder by the RetainNote: known by its new name, not one made outside. */
	renamed(from, to) {
		const known = this.#known.get(from);
		const files = this.#files.get(from);
		this.#known.delete(from);
		this.#files.delete(from);
		if (known !== undefined) this.#known.set(to, known);
		if (files) this.#files.set(to, files);
		this.#madeHere.set(to, Date.now());
		this.#bornHere.set(to, Date.now());
	}

	stop() {
		for (const stop of this.#stops.splice(0)) stop();
	}

	/**
	 * Looks at an article's `index.md` again; keeps what it was when it is something else now. `files`: its files in
	 * `img/` or `assets/` the watcher saw change (paths in it), looked at too.
	 */
	check(slug, files = []) {
		const run = (this.#checks.get(slug) ?? Promise.resolve()).then(async () => {
			const source = await this.#read(slug);
			const before = this.#known.get(slug);
			if (source === null) {
				this.#known.delete(slug);
				this.#files.delete(slug);
				return;
			}
			this.#known.set(slug, source);
			if (before === undefined) return this.#appeared(slug);
			/** @type {Array<{ path: string, status: 'added' | 'changed' }>} */
			const told = before === source ? [] : [{ path: 'index.md', status: 'changed' }];
			told.push(...(await this.#filesSeen(slug, files)));
			if (told.length) this.outside?.(slug, told);
			if (before === source) return;
			// The editor, the article open, may have kept it already (and the edits not saved after it).
			const size = Buffer.byteLength(before);
			for (const entry of (await this.history.list(slug)).slice(0, RECENT)) if (entry.size === size && (await this.history.read(slug, entry.name)) === before) return;
			await this.history.keep(slug, before, 'before-change');
		});
		const done = run.catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
		this.#checks.set(slug, done);
		void done.then(() => {
			if (this.#checks.get(slug) === done) this.#checks.delete(slug);
		});
		return done;
	}

	/** The page's files seen changed: those that are, and not the RetainNote's own, as added or changed. */
	async #filesSeen(slug, paths) {
		if (!paths.length) return [];
		const now = Date.now();
		const ownPage = (this.#bornHere.get(slug) ?? -Infinity) >= now - OWN_WAIT;
		const known = this.#files.get(slug) ?? new Map();
		this.#files.set(slug, known);
		const seen = [];
		for (const path of new Set(paths)) {
			const found = await this.#filesAt(slug, path);
			if (!found.size) {
				// Gone (deleted, moved away): nothing to look at.
				for (const file of [...known.keys()]) if (file === path || file.startsWith(`${path}/`)) known.delete(file);
				continue;
			}
			for (const [file, state] of found) {
				const was = known.get(file);
				known.set(file, state);
				if (was === state || ownPage || this.#ownFile(slug, file, now)) continue;
				seen.push({ path: file, status: /** @type {'added' | 'changed'} */ (was === undefined ? 'added' : 'changed') });
			}
		}
		return seen;
	}

	/** Whether the RetainNote put this file there (or the folder it is in) just now. */
	#ownFile(slug, file, now) {
		const parts = file.split('/');
		for (let length = parts.length; length > 0; length -= 1) {
			if ((this.#filesHere.get(`${slug}/${parts.slice(0, length).join('/')}`) ?? -Infinity) >= now - OWN_WAIT) return true;
		}
		return false;
	}

	#madeAt(slug, path) {
		const now = Date.now();
		// Those long past let go, so the list stays short.
		if (this.#filesHere.size > 1000) for (const [key, at] of this.#filesHere) if (at < now - OWN_WAIT) this.#filesHere.delete(key);
		this.#filesHere.set(`${slug}/${path}`, now);
	}

	/** A page not known found: told as made outside, unless the RetainNote says in a moment that it made it (or renamed it). */
	#appeared(slug) {
		if (!this.#ready) return;
		const found = Date.now();
		const told = new Promise((resolve) => {
			setTimeout(async () => {
				try {
					const files = await this.#scan(slug);
					if (this.#known.has(slug)) this.#files.set(slug, files);
					if (!this.outside) return;
					const made = this.#madeHere.get(slug);
					if (made !== undefined && made >= found - this.appearedWait) return;
					if (!this.#known.has(slug)) return;
					this.outside?.(slug, [{ path: 'index.md', status: 'added' }, ...[...files.keys()].sort().map((path) => ({ path, status: /** @type {const} */ ('added') }))]);
				} catch (error) {
					console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`);
				} finally {
					this.#appearing.delete(told);
					resolve(undefined);
				}
			}, this.appearedWait).unref?.();
		});
		this.#appearing.add(told);
	}

	/** Resolves once nothing is being looked at and no page found new is waited on: what is to be told, told. For tests. */
	async settled() {
		while (this.#checks.size || this.#appearing.size) await Promise.all([...this.#checks.values(), ...this.#appearing]);
	}

	async #read(slug) {
		try {
			return await readFile(join(this.blogRoot, slug, 'index.md'), 'utf8');
		} catch {
			return null;
		}
	}

	/** The page's files in `img/` and `assets/` now, by path in it. */
	async #scan(slug) {
		/** @type {Map<string, string>} */
		const files = new Map();
		for (const folder of PUBLISHED_FOLDERS) for (const [path, state] of await this.#filesAt(slug, folder)) files.set(path, state);
		return files;
	}

	/** The file at `path` in the page (`size:mtime`), or those under it when it is a folder; none when it is not there. */
	async #filesAt(slug, path) {
		/** @type {Map<string, string>} */
		const found = new Map();
		const walk = async (inside) => {
			if (found.size >= FOLDER_FILES_MAX) return;
			const info = await lstat(join(this.blogRoot, slug, ...inside.split('/'))).catch(() => null);
			if (info?.isFile()) found.set(inside, `${info.size}:${info.mtimeMs}`);
			else if (info?.isDirectory()) {
				for (const entry of await readdir(join(this.blogRoot, slug, ...inside.split('/'))).catch(() => [])) {
					const next = `${inside}/${entry}`;
					if (isFollowed(next)) await walk(next);
				}
			}
		};
		await walk(path);
		return found;
	}

	/** Where in the blog `path` is: its page's folder and the path in it (`''`: the folder itself); null outside a page. */
	#placeOf(path) {
		const [slug, ...rest] = relative(this.blogRoot, path).split(sep);
		if (!slug || slug === '..' || slug.startsWith('.') || rest.includes('..')) return null;
		return { slug, path: rest.join('/') };
	}
}

/** A file of a page followed for 待看: in `img/` or `assets/` (not a job's runs), not hidden or half written. */
function isFollowed(path) {
	const parts = path.split('/');
	if (parts.length < 2 || !PUBLISHED_FOLDERS.includes(parts[0])) return false;
	if (path === JOBS_FOLDER || path.startsWith(`${JOBS_FOLDER}/`)) return false;
	return parts.every((part) => part && !part.startsWith('.') && !part.endsWith('.tmp'));
}
