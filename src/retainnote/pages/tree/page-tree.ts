import { comparePages } from '../../../articles/page-order.mjs';
import { fuzzyFilter } from '../../common/fuzzy-find.ts';
import type { ArticleSummary } from '../../types.ts';

export type PageTree = {
	roots: ArticleSummary[];
	/** The pages under each page (a database's: its rows). */
	children: Map<string, ArticleSummary[]>;
	placedUnder: (article: ArticleSummary) => string;
};

/**
 * The tree of pages: each under the one its `parent:` names. One whose
 * parent is not there (deleted, misspelt), or that would be under itself, is
 * at the top.
 */
export function pageTree(articles: ArticleSummary[]): PageTree {
	const bySlug = new Map(articles.map((article) => [article.slug, article]));
	const placedUnder = (article: ArticleSummary): string => {
		const parent = article.parent ?? '';
		if (!parent || !bySlug.has(parent)) return '';
		// Up the line of parents: back to itself is a loop.
		for (let at: string | undefined = parent, steps = 0; at && steps <= articles.length; at = bySlug.get(at)?.parent, steps += 1) {
			if (at === article.slug) return '';
		}
		return parent;
	};
	const roots: ArticleSummary[] = [];
	const children = new Map<string, ArticleSummary[]>();
	for (const article of [...articles].sort(comparePages)) {
		const parent = placedUnder(article);
		if (!parent) roots.push(article);
		else {
			const under = children.get(parent);
			if (under) under.push(article);
			else children.set(parent, [article]);
		}
	}
	return { roots, children, placedUnder };
}

/**
 * Whether the pages under a page are hidden: a page's when it was folded; a database's (its rows, maybe many) until it
 * was unfolded, as Notion's sidebar has them.
 */
export function isFolded(page: ArticleSummary, folded: ReadonlySet<string>, opened: ReadonlySet<string>): boolean {
	return page.type === 'database' ? !opened.has(page.slug) : folded.has(page.slug);
}

/**
 * Articles that match the query, best first (fuzzy-find.ts): by the title's letters or pinyin (`zb` → 周报), a word
 * allowed in the titles of the pages it is under (`ke zb` → 周报 under 课题); last, those whose folder holds it as typed.
 */
export function filterArticles(articles: ArticleSummary[], query: string): ArticleSummary[] {
	if (!query.trim()) return articles;
	const bySlug = new Map(articles.map((article) => [article.slug, article]));
	/** The titles of the pages it is under, top first. */
	const above = (article: ArticleSummary) => {
		const titles: string[] = [];
		const seen = new Set<string>();
		for (let at = article.parent; at && bySlug.has(at) && !seen.has(at); at = bySlug.get(at)!.parent) {
			seen.add(at);
			titles.unshift(bySlug.get(at)!.title);
		}
		return titles.join(' / ');
	};
	return fuzzyFilter(articles, query, { title: (article) => article.title, hint: above, also: (article) => article.slug });
}

/** The pages as the list shows them, top to bottom (the pages of folded ones left out, and the rows of databases not opened). */
export function visibleOrder(tree: PageTree, folded: ReadonlySet<string>, opened: ReadonlySet<string> = new Set()): string[] {
	const order: string[] = [];
	const walk = (pages: ArticleSummary[]) => {
		for (const page of pages) {
			order.push(page.slug);
			if (!isFolded(page, folded, opened)) walk(tree.children.get(page.slug) ?? []);
		}
	};
	walk(tree.roots);
	return order;
}

/** The pages by their folder's name, made once for a list of them (asked of every row of the tree at each draw). */
const indexed = new WeakMap<ArticleSummary[], Map<string, ArticleSummary>>();

/** Whether `slug` is `ancestor` or under it. */
export function within(articles: ArticleSummary[], slug: string, ancestor: string): boolean {
	let bySlug = indexed.get(articles);
	if (!bySlug) indexed.set(articles, (bySlug = new Map(articles.map((article) => [article.slug, article]))));
	for (let at: string | undefined = slug, steps = 0; at && steps <= articles.length; at = bySlug.get(at)?.parent, steps += 1) {
		if (at === ancestor) return true;
	}
	return false;
}
