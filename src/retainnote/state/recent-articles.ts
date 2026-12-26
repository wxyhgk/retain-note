import type { ArticlePayload } from '../types.ts';

const MAX_PAGES = 12;
const MAX_CHARS = 2_000_000;
const MAX_SOURCE = 256_000;

/**
 * Only clean responses from opening a page, never a draft or a live editor.
 * The original source stays immutable when ArticleStore saves later changes.
 * A hit is just a candidate until the server validates its body stamp.
 */
export class RecentArticles {
	readonly #items = new Map<string, { article: ArticlePayload; size: number }>();
	#size = 0;

	get(slug: string): ArticlePayload | undefined {
		return this.#items.get(slug)?.article;
	}

	invalidate(slug?: string): void {
		if (slug === undefined) {
			this.#items.clear();
			this.#size = 0;
			return;
		}
		this.#size -= this.#items.get(slug)?.size ?? 0;
		this.#items.delete(slug);
	}

	keep(article: ArticlePayload): void {
		const { slug } = article;
		const entry = this.#items.get(slug);
		this.invalidate(slug);
		if (!article.bodyStamp || article.source.length > MAX_SOURCE) return;
		const size = entry?.article === article ? entry.size : JSON.stringify(article).length;
		if (size > MAX_CHARS) return;
		this.#items.set(slug, { article, size });
		this.#size += size;
		while (this.#items.size > MAX_PAGES || this.#size > MAX_CHARS) this.invalidate(this.#items.keys().next().value!);
	}
}
