import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 待看: the pages an AI made or changed that the author has not looked at since — what it wrote faster than they read,
 * kept in view until they say 看过了. Each page with the files changed in it (its `index.md`, an `assets/` file a widget
 * runs, a picture), who changed them (a conversation of the AI panel, named; or something outside RetainNote: an AI in
 * the terminal, `retainnote` or MCP), and when. What the author changes in the editor is never put here.
 *
 * Kept apart from the notes, beside the conversations (`chats/to-review.json`: the author's, out of the public
 * repository's git, as chats/ is): nothing is written into a page for it. A page renamed is followed, one deleted
 * let go. Whoever follows (the page, by /api/retainnote/events, `event: review`) is told of each change.
 */

/**
 * @typedef {{ path: string, status: 'added' | 'changed', at: number }} ReviewFile a file of the page, by its path in
 *   the page's folder (`index.md`, `assets/dns.html`)
 * @typedef {{ conversation: string, title: string, agent: string, at: number } | { outside: true, at: number }} ReviewBy
 * @typedef {{ slug: string, files: ReviewFile[], by: ReviewBy[], first: number, last: number }} ReviewPage
 */

/** The most kept: the oldest let go (a page left unlooked at for long has been looked at otherwise). */
const PAGES_MAX = 500;
/** Who changed it, the latest kept. */
const BY_MAX = 10;

export class ToReview {
	/** Writes one after another; what is read is what was last written. */
	#writing = Promise.resolve();
	/** @type {Map<string, ReviewPage> | null} */
	#kept = null;
	#listeners = new Set();

	/**
	 * @param {{ file?: string | null, blogRoot?: string | null, now?: () => number }} options `file`: none, kept in
	 *   memory only; `blogRoot`: where the pages are, those no longer there let go as they are listed
	 */
	constructor({ file = null, blogRoot = null, now = Date.now } = {}) {
		this.file = file;
		this.blogRoot = blogRoot;
		this.now = now;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { writing: this.#writing, kept: this.#kept, listeners: this.#listeners };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#writing = state.writing;
		this.#kept = state.kept;
		this.#listeners = state.listeners;
	}

	/** Told `{ type: 'page', slug, page }` (`page` null: looked at, or gone); returns the function that stops it. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#tell(slug, page) {
		for (const listener of this.#listeners) {
			try {
				listener({ type: 'page', slug, page });
			} catch {
				// The listener's.
			}
		}
	}

	async #read() {
		if (this.#kept) return this.#kept;
		this.#kept = new Map();
		if (!this.file) return this.#kept;
		try {
			const kept = JSON.parse(await readFile(this.file, 'utf8'));
			for (const page of Array.isArray(kept.pages) ? kept.pages : []) if (page && typeof page.slug === 'string' && Array.isArray(page.files)) this.#kept.set(page.slug, page);
		} catch {
			// None yet, or kept wrong: started afresh.
		}
		return this.#kept;
	}

	/** `change` made to the pages, written; resolves with what it returns. */
	async #change(change) {
		const done = this.#writing.then(async () => {
			const pages = await this.#read();
			const result = change(pages);
			const newest = [...pages.values()].sort((one, other) => other.last - one.last).slice(0, PAGES_MAX);
			if (newest.length < pages.size) this.#kept = new Map(newest.map((page) => [page.slug, page]));
			if (this.file) {
				await mkdir(dirname(this.file), { recursive: true });
				await atomicWriteText(this.file, `${JSON.stringify({ pages: newest }, null, '\t')}\n`);
			}
			return result;
		});
		this.#writing = done.catch(() => {});
		return done;
	}

	/** Whether the page is still there (none known: taken as there). */
	#there(slug) {
		return !this.blogRoot || existsSync(join(this.blogRoot, slug, 'index.md'));
	}

	/** The pages to look at, the latest changed first. */
	async list() {
		const pages = [...(await this.#read()).values()].filter((page) => this.#there(page.slug));
		return { pages: pages.sort((one, other) => other.last - one.last) };
	}

	/** The page's, if it is to be looked at. */
	async page(slug) {
		const page = (await this.#read()).get(slug);
		return page && this.#there(slug) ? page : null;
	}

	/**
	 * Files of a page made or changed by an AI (`by`; a file deleted: no longer to be looked at). `since`: when the
	 * turn of the conversation that did it began — what was seen changed outside RetainNote meanwhile was that turn's,
	 * so it is named by the conversation instead.
	 * @param {string} slug
	 * @param {{ files: Array<{ path: string, status: 'added' | 'changed' | 'deleted' }>, by: { conversation: string, title?: string, agent?: string } | { outside: true }, since?: number }} touched
	 */
	async touched(slug, { files, by, since = null }) {
		const at = this.now();
		const page = await this.#change((pages) => {
			const before = pages.get(slug);
			const kept = new Map((before?.files ?? []).map((file) => [file.path, file]));
			for (const file of files) {
				if (file.status === 'deleted') kept.delete(file.path);
				// Made by it and changed after: still made by it.
				else kept.set(file.path, { path: file.path, status: kept.get(file.path)?.status === 'added' ? 'added' : file.status, at });
			}
			if (!kept.size) {
				pages.delete(slug);
				return null;
			}
			const who = 'conversation' in by ? { conversation: by.conversation, title: String(by.title ?? ''), agent: String(by.agent ?? ''), at } : { outside: true, at };
			const others = (before?.by ?? []).filter((each) => {
				if ('conversation' in who) return !('conversation' in each && each.conversation === who.conversation) && !('outside' in each && since !== null && each.at >= since);
				return !('outside' in each);
			});
			const next = { slug, files: [...kept.values()], by: [...others, who].slice(-BY_MAX), first: before?.first ?? at, last: at };
			pages.set(slug, next);
			return next;
		});
		this.#tell(slug, page);
		return page;
	}

	/** Files put back as they were (a turn's changes undone): no longer to be looked at. */
	async undone(slug, paths) {
		const gone = new Set(paths);
		const page = await this.#change((pages) => {
			const before = pages.get(slug);
			if (!before) return null;
			const files = before.files.filter((file) => !gone.has(file.path));
			if (!files.length) {
				pages.delete(slug);
				return null;
			}
			const next = { ...before, files };
			pages.set(slug, next);
			return next;
		});
		this.#tell(slug, page);
		return page;
	}

	/** 看过了: the page let go. */
	async seen(slug) {
		const was = await this.#change((pages) => pages.delete(slug));
		if (was) this.#tell(slug, null);
		return { seen: was };
	}

	/** A page given another folder: followed. */
	async renamed(from, to) {
		const page = await this.#change((pages) => {
			const before = pages.get(from);
			if (!before) return null;
			pages.delete(from);
			const next = { ...before, slug: to };
			pages.set(to, next);
			return next;
		});
		if (!page) return;
		this.#tell(from, null);
		this.#tell(to, page);
	}
}

/**
 * The files a turn changed (its `changes` item: paths under blog/), by page: `<slug>/<path in it>`; files not of a
 * page (at the top of blog/) and those of a page's private `ai/` (an AI's screenshots, its notes) left out.
 * @param {Array<{ path: string, status: 'added' | 'changed' | 'deleted' }>} files
 * @returns {Map<string, Array<{ path: string, status: 'added' | 'changed' | 'deleted' }>>}
 */
export function filesByPage(files) {
	const pages = new Map();
	for (const file of files) {
		const [slug, ...rest] = String(file.path).split('/');
		if (!slug || !rest.length || slug.startsWith('.') || rest[0] === 'ai') continue;
		const path = rest.join('/');
		pages.set(slug, [...(pages.get(slug) ?? []), { path, status: file.status }]);
	}
	return pages;
}
