import type { NoteRef } from '@blog/document/note-citations.ts';
import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import { figureAlign, figureAlt, figureOriginal, figureWidth, leadingAttributes } from '@blog/markdown/figures/figures.mjs';

/**
 * What in an AI's answer points somewhere, as the panel reads it (ai-streamdown.tsx, ai-markdown.ts) and the server
 * will when it draws an answer ahead (docs/backend-render.md): the blog's articles it names (a link, a path in code,
 * 《标题》), a picture on this machine by its path and its width after it, where a link goes, a citation of the notes'
 * lines as written (the citations themselves: @blog/document/note-citations.ts `citationsInText`).
 */

/** An article of the blog as the panel names it. */
export type PageRef = { slug: string; title: string; icon?: string };

export type PageIndex = { bySlug: Map<string, PageRef>; byTitle: Map<string, PageRef> };
const indexes = new WeakMap<PageRef[], PageIndex>();

export function indexOf(pages: PageRef[]): PageIndex {
	let index = indexes.get(pages);
	if (!index) {
		index = { bySlug: new Map(pages.map((page) => [page.slug, page])), byTitle: new Map() };
		for (const page of pages) if (!index.byTitle.has(page.title)) index.byTitle.set(page.title, page);
		indexes.set(pages, index);
	}
	return index;
}

/** A path as written in Markdown (spaces as %20), as it is on disk. */
export function decoded(path: string): string {
	try {
		return decodeURI(path);
	} catch {
		return path;
	}
}

/**
 * The article an address or a path is of: `/blog/<slug>/`, its folder (`<slug>/`, `../<slug>`, `blog/<slug>`), its
 * index.md from wherever; null for anything else.
 */
export function pageAt(target: string, index: PageIndex): PageRef | null {
	const address = ARTICLE_ADDRESS.exec(target);
	if (address) return index.bySlug.get(address[2]!) ?? null;
	const path = decoded(target.replace(/^file:\/\//u, '')).replace(/[#?].*$/u, '');
	const file = /(?:^|\/)([^/]+)\/index\.md$/u.exec(path);
	if (file) return index.bySlug.get(file[1]!) ?? null;
	const folder = /^(?:\.{1,2}\/)?(?:blog\/)?([^/]+)\/?$/u.exec(path);
	return folder ? (index.bySlug.get(folder[1]!) ?? null) : null;
}

/** Code in a line that names an article (its index.md, its address): the article; else null. */
export function pageOfCode(words: string, index: PageIndex): PageRef | null {
	return /index\.md$|^\/(?:blog|wiki)\//u.test(words) ? pageAt(words, index) : null;
}

/** 《title》 in words: each with where it is (its title, without the 《》). */
export const TITLE_MARKS = /《([^《》\n]+)》/gu;

/** A picture on this machine, by its path (absolute, or from blog/), as the RetainNote shows it. */
export function pictureUrl(path: string): string {
	// Markdown URL parsing can add one initial slash before an absolute Windows drive path.
	return `/api/retainnote/conversations/picture?path=${encodeURIComponent(path.replace(/^\/(?=[a-z]:\/)/iu, ''))}`;
}

/** Whether a path is of a picture the panel shows. */
export const isPicture = (path: string): boolean => /\.(png|jpe?g|gif|webp|svg)$/iu.test(path);

/**
 * Where a picture an answer shows (`![](src)`) is fetched from: one on the web as it is; one on this machine (a path,
 * `file://`) through `picture`; null, one of any other scheme (`data:`, `javascript:`): not shown, its alt words instead.
 */
export function pictureSource(src: string, picture: (path: string) => string = pictureUrl): string | null {
	if (/^https?:\/\//iu.test(src)) return src;
	if (/^[a-z][a-z0-9+.-]*:/iu.test(src) && !src.startsWith('file://')) return null;
	return picture(decoded(src));
}

/** What stands for a picture not shown: its alt words in brackets. */
export const pictureWords = (alt: string): string => (alt ? `[${alt}]` : '');

/**
 * What the editor writes after a picture (`![图](./img/a.png){width=60%}`, its place, its crop): the CSS width (`''` when
 * it has none), and the words after it. Null when what follows is only words.
 */
export function widthAfter(after: string): { width: string; rest: string } | null {
	const found = leadingAttributes(after);
	if (!found) return null;
	const width = figureWidth(found.attributes);
	if (!width && !figureAlign(found.attributes) && !figureOriginal(found.attributes) && figureAlt(found.attributes) === null) return null;
	return { width: width ?? '', rest: after.slice(found.length) };
}

/**
 * Where a link of an answer goes: `web` (opened elsewhere), `anchor` (within the answer), else `target` (kept to be
 * read: an article of the blog, or a file looked at when clicked, `filePath`).
 */
export function linkKind(href: string): { kind: 'web' } | { kind: 'anchor' } | { kind: 'target'; filePath?: string } {
	if (/^https?:\/\//iu.test(href)) return { kind: 'web' };
	if (href.startsWith('#')) return { kind: 'anchor' };
	return href && (!/^[a-z][a-z0-9+.-]*:/iu.test(href) || href.startsWith('file://')) ? { kind: 'target', filePath: decoded(href) } : { kind: 'target' };
}

/** A table's cell longer than this (letters) is wrapped; the others are kept on one line. */
export const LONG_CELL = 24;
export const isLongCell = (words: string): boolean => Array.from(words).length > LONG_CELL;

/** The most of a title a citation's chip shows. */
export const CHIP_TITLE_MOST = 12;

/** A title as a citation's chip shows it: its first letters and …, past CHIP_TITLE_MOST. */
export function chipTitle(title: string): string {
	const letters = Array.from(title);
	return letters.length > CHIP_TITLE_MOST ? `${letters.slice(0, CHIP_TITLE_MOST - 1).join('')}…` : title;
}

/** One article's lines cited, as written (one of several in a pair of brackets, by itself). */
export const refWords = (ref: NoteRef) => `[${ref.path}#L${ref.from}${ref.to === ref.from ? '' : `-L${ref.to}`}]`;
