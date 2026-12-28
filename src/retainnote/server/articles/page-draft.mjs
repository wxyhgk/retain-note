import { articleSummary } from '../../../articles/schemas.mjs';
import { ArticleNotFoundError } from './article-conflict.mjs';

/**
 * What is to become of several pages, before any of it is written: each page's text as the changes so far leave it, so
 * that one can be worked out from another, and the steps that write it, in the order they were asked for
 * (page-operations.mjs writes them down, article-repository.mjs does them). A page changed several times is written once.
 */
export class PageDraft {
	/** The text of each page as it would be by now. */
	#sources = new Map();
	#summaries;
	/** The step writing each page's text. */
	#texts = new Map();
	/** @type {any[]} */
	#steps = [];
	#touched = new Set();

	/**
	 * @param {{ slug: string, source: string }[]} pages as they are
	 * @param {Map<string, { source: string, summary: any }>} [summaries] what was read from pages before, kept between
	 * drafts of the same ones: reading the properties of every page takes longer than reading the pages
	 */
	constructor(pages, summaries = new Map()) {
		for (const { slug, source } of pages) this.#sources.set(slug, source);
		this.#summaries = summaries;
	}

	get size() {
		return this.#sources.size;
	}

	/** The pages changed, whichever way. */
	get touched() {
		return [...this.#touched];
	}

	/** What to write, in order; a page whose text ends up as it was, left out. */
	get steps() {
		return this.#steps.filter((step) => step.do !== 'text' || step.was !== step.next);
	}

	has(slug) {
		return this.#sources.has(slug);
	}

	source(slug) {
		const source = this.#sources.get(slug);
		if (source === undefined) throw new ArticleNotFoundError();
		return source;
	}

	/** Its title, place and the like (`articleSummary`). */
	summary(slug) {
		const source = this.source(slug);
		const known = this.#summaries.get(slug);
		if (known?.source === source) return known.summary;
		const summary = articleSummary(source, slug);
		this.#summaries.set(slug, { source, summary });
		return summary;
	}

	/** The pages right under `slug` ('': at the top). */
	under(slug) {
		return [...this.#sources.keys()].filter((page) => (this.summary(page).parent ?? '') === slug);
	}

	/** The pages under `slug`, all the way down, the nearest first. */
	below(slug) {
		const children = Map.groupBy(this.#sources.keys(), (page) => this.summary(page).parent ?? '');
		const found = new Set([slug]);
		for (const page of found) for (const child of children.get(page) ?? []) found.add(child);
		found.delete(slug);
		return [...found];
	}

	/** The pages whose text has `slug` in it: those that may link to it (not read as Markdown: a book's takes a while). */
	mentioning(slug) {
		return [...this.#sources].filter(([, source]) => source.includes(slug)).map(([page]) => page);
	}

	/**
	 * The page's text changed by `change`, a function of it that waits for nothing: asked again should the page be
	 * written by someone else before this is.
	 * @param {string} slug
	 * @param {(source: string) => string} change
	 * @param {{ keep?: boolean | ((slug: string, source: string) => unknown), needs?: string[] }} [options] `keep`: the
	 * text before kept as a version of the page first, when this changes it (a function: that keeps it); `needs`:
	 * pages to be written before this one, which is left as it is if one of them could not be
	 */
	change(slug, change, { keep = false, needs = [] } = {}) {
		const source = this.source(slug);
		const next = change(source);
		this.#touched.add(slug);
		let step = this.#texts.get(slug);
		if (next === source) return;
		if (!step) {
			step = { do: 'text', slug, was: source, next, needs: [], keep: false };
			// Not written down: it lives as long as this program does.
			Object.defineProperties(step, { changes: { value: [] }, change: { value: (text) => step.changes.reduce((now, each) => each(now), text) }, keepWith: { value: undefined, writable: true } });
			this.#texts.set(slug, step);
			this.#steps.push(step);
		} else if (needs.length) {
			// After those too.
			this.#steps.push(...this.#steps.splice(this.#steps.indexOf(step), 1));
		}
		step.next = next;
		step.changes.push(change);
		step.needs = [...new Set([...step.needs, ...needs])];
		if (keep) step.keep = true;
		if (typeof keep === 'function') step.keepWith = keep;
		this.#sources.set(slug, next);
	}

	/** A page made, with this text; `made`: what goes with it (its parent's files it names: `ArticleRepository.create`). */
	make(slug, source, made) {
		this.#touched.add(slug);
		this.#sources.set(slug, source);
		this.#steps.push({ do: 'make', slug, next: source, ...made });
	}

	/** The page's folder given another name; asked for as `to` from then on. `folder`: its file number. */
	rename(slug, to, place) {
		const source = this.source(slug);
		this.move(slug, place);
		this.#touched.add(to);
		this.#sources.set(to, source);
		this.#steps.push({ do: 'renamed', slug, to, needs: [slug] });
	}

	/** The page's folder moved to `path` (from the pages' folder); no page any more. */
	move(slug, { path, folder, needs = [] }) {
		this.#touched.add(slug);
		this.#steps.push({ do: 'move', slug, to: path, was: this.source(slug), folder: String(folder), needs });
		this.#sources.delete(slug);
	}
}
