// @ts-check
import { join, relative } from 'node:path';

/** The most of the lines selected kept to be read (the AI reads the rest from the file, by the lines). */
const SELECTED_MAX = 4000;

/**
 * The page the author has open in the RetainNote, as its page last said (PUT /api/retainnote/open-page, as it changes;
 * and with each thing said to the AI panel): for an AI to ask what 「当前」「这篇」 is (the control /pages/open), without
 * looking at the screen. The last that said wins (the Mac's window, another device's); kept in memory only.
 */
export class OpenPage {
	/** @type {{ slug: string, selection: { start: number, end: number, text: string } | null, at: number, remote: boolean } | null} */
	#now = null;
	#articles;
	#blogRoot;
	#articleFolder;

	/**
	 * @param {{ articles: { list(): Promise<Array<{ slug: string, title?: string }>> }, blogRoot: string, articleFolder: (slug: string) => string }} parts
	 * @param {ReturnType<OpenPage["snapshot"]>} [state]
	 */
	constructor({ articles, blogRoot, articleFolder }, state = null) {
		if (state !== null) {
			if (typeof state?.slug !== 'string' || !state.slug || typeof state.remote !== 'boolean' ||
				!Number.isSafeInteger(state.at) || Number.isNaN(new Date(state.at).getTime())) {
				throw new TypeError('Invalid open page snapshot');
			}
			this.set(state, { remote: state.remote });
			if (this.#now) this.#now.at = state.at;
		}
		this.#articles = articles;
		this.#blogRoot = blogRoot;
		this.#articleFolder = articleFolder;
	}

	snapshot() { return this.#now; }

	/**
	 * What the page says is open: a slug (none: no page open), the lines selected in it if any.
	 * @param {unknown} said
	 * @param {{ remote?: boolean }} [from]
	 */
	set(said, { remote = false } = {}) {
		const report = said && typeof said === 'object' ? /** @type {Record<string, any>} */ (said) : {};
		const slug = typeof report.slug === 'string' && report.slug ? report.slug : null;
		if (!slug) {
			this.#now = null;
			return;
		}
		const selected = report.selection;
		const selection = selected && Number.isInteger(selected.start) && Number.isInteger(selected.end) && selected.start > 0 && selected.end >= selected.start
			? { start: selected.start, end: selected.end, text: typeof selected.text === 'string' ? selected.text.slice(0, SELECTED_MAX) : '' }
			: null;
		this.#now = { slug, selection, at: Date.now(), remote };
	}

	/** The page open, by its title and its file (from blog/), the lines selected in it; `open: false` for none. */
	async read() {
		const now = this.#now;
		if (!now) return { open: false };
		const found = (await this.#articles.list()).find((entry) => entry.slug === now.slug);
		if (!found) return { open: false };
		return {
			open: true,
			slug: now.slug,
			title: found.title || now.slug,
			path: relative(this.#blogRoot, join(this.#articleFolder(now.slug), 'index.md')),
			selection: now.selection,
			since: new Date(now.at).toISOString(),
			...(now.remote ? { device: 'remote' } : {}),
		};
	}
}
