import type { HastElement } from '@blog/markdown/code-files/render.mjs';
import type { ArticleIssue, ArticlePayload, ArticleSummary, Backlink, GitStatus, HistoryEntry, HistoryReason, SearchResult } from '../types.ts';
import type { CitedLines } from '@blog/document/note-citations.ts';
import { articleApi, articleWriteRequest, jsonOptions, request } from './http.ts';
import type { GlanceWord, HeadingAnchor } from '@blog/markdown/articles/heading-anchors.mjs';

/** The articles (server/routes/articles.mjs): read, made, saved, moved, renamed, looked through, their kept versions. */

export async function listArticles(): Promise<ArticleSummary[]> {
	return (await request<{ articles: ArticleSummary[] }>('/api/retainnote/articles')).articles;
}

/** The articles that link to this one. */
export async function articleBacklinks(slug: string): Promise<Backlink[]> {
	return (await request<{ backlinks: Backlink[] }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/backlinks`)).backlinks;
}

/** Lines `from`–`to` of an article's file, as an AI's citation of them shows them; `lines` null when it has no such lines. */
export function citedLines(slug: string, from: number, to: number): Promise<{ slug: string; title: string; total: number; lines: CitedLines | null }> {
	return request(`/api/retainnote/articles/${encodeURIComponent(slug)}/lines?from=${from}&to=${to}`);
}

/** The mark of what the page shows with this article open (page-version.mjs). */
export async function pageVersion(slug: string): Promise<string> {
	return (await request<{ version: string }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/page-version`)).version;
}

export async function getArticle(slug: string, previous?: ArticlePayload): Promise<ArticlePayload> {
	if (previous?.slug === slug && previous.bodyStamp) {
		const { stamp, shared } = await request<{ stamp: string; shared?: boolean }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/body-version`, { cache: 'no-store' });
		if (previous.bodyStamp === stamp) return previous.shared === shared ? previous : { ...previous, shared };
	}
	return request<ArticlePayload>(`/api/retainnote/articles/${encodeURIComponent(slug)}`).then((article) => ({
		...article,
		source: article.source ?? '',
		revision: article.revision ?? '',
		properties: article.properties,
		problems: article.problems ?? [],
		chemistryViews: article.chemistryViews ?? {},
		macros: article.macros ?? {},
	}));
}

/**
 * 剪藏网页 (server/routes/web.mjs): the article at `url` read and made a draft page (under `parent`, linked from it), its
 * properties saying where it is from; what went wrong said as the author is told it.
 */
export function clipWebPage(url: string, parent = ''): Promise<{ slug: string; title: string; source: string; site: string; chars: number; truncated: boolean; rendered: boolean }> {
	return articleWriteRequest('/api/retainnote/clip', jsonOptions('POST', { url, parent }));
}

/** A new page; `link`: the page it is under links to it at its end (as Notion's page block). */
export function createArticle(slug: string, title: string, parent = '', made: { body?: string; files?: string[]; link?: boolean; tags?: string[] } = {}): Promise<{ slug: string }> {
	return articleWriteRequest('/api/retainnote/articles', jsonOptions('POST', { slug, title, parent, ...made }));
}

/**
 * A page template (templates/<id>.md, or one of the RetainNote's own: `builtin`, `builtin:<name>`): its name, what it is
 * for, the title it gives a page (`{{date}}`… not filled in).
 */
export type PageTemplate = { id: string; name: string; description: string; title: string; builtin?: boolean };

export function listTemplates(): Promise<{ templates: PageTemplate[] }> {
	return request('/api/retainnote/templates');
}

/** A template filled in for a page made now: its title (`title` when given), its tags and its body. */
export function renderTemplate(id: string, title = ''): Promise<{ id: string; name: string; title: string; tags?: string[]; body: string }> {
	return request(`/api/retainnote/templates/${encodeURIComponent(id)}/render`, jsonOptions('POST', { title }));
}

/** 复制为我的模板: one of the RetainNote's own templates copied into templates/, to be changed there. */
export function copyTemplate(id: string): Promise<{ id: string; name: string }> {
	return request(`/api/retainnote/templates/${encodeURIComponent(id)}/copy`, jsonOptions('POST', {}));
}

/** 存为模板: the article's body kept as a template called `name`. */
export function saveAsTemplate(slug: string, name: string): Promise<{ id: string; name: string }> {
	return request('/api/retainnote/templates', jsonOptions('POST', { slug, name }));
}

/** 查找替换: how to look (by default, case not minded, code and formulas left out). */
export type FindOptions = { caseSensitive?: boolean; skipCode?: boolean };

/** An article where the words are: each place with the words round it, and the revision it was looked at in. */
export type FoundIn = { slug: string; title: string; icon?: string; revision: string; matches: Array<{ line: number; before: string; text: string; after: string }> };

export function findInArticles(find: string, options: FindOptions): Promise<{ results: FoundIn[] }> {
	return request('/api/retainnote/find', jsonOptions('POST', { find, ...options }));
}

/** The places chosen (slug → its revision as found, the indexes of its places) put `replacement` in. */
export function replaceInArticles(find: string, replacement: string, picks: Record<string, { revision: string; indexes: number[] }>, options: FindOptions): Promise<{ changed: Array<{ slug: string; count: number }>; skipped: Array<{ slug: string; title: string; why: string }> }> {
	return articleWriteRequest('/api/retainnote/replace', jsonOptions('POST', { find, replacement, picks, ...options }));
}

/** 导入 Markdown: a zip of .md files (and what they show), made pages under `parent` ('' for none). */
export function importMarkdown(zip: Blob, parent = ''): Promise<{ pages: Array<{ slug: string; title: string }>; files: number; missing: string[] }> {
	return articleWriteRequest(`/api/retainnote/import${parent ? `?parent=${encodeURIComponent(parent)}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: zip });
}

/** 并入上级页面: the article's text into the page it is under; the article to the trash. */
export function mergeArticle(slug: string): Promise<{ slug: string; parent: string; trashed: string }> {
	return articleWriteRequest(`/api/retainnote/articles/${encodeURIComponent(slug)}/merge`, jsonOptions('POST', {}));
}

/** Where a page goes among those under the same one: just before or after this one (its folder name). */
export type PagePlace = { before?: string; after?: string; /** Its page block is in that page already, where it was dropped. */ drawn?: boolean };

/** Puts an article under another page (its folder name), or at the top with `parent` empty; with `place`, there among them (`back`: its last move taken back). `without`: its values the database it went into has no column for. */
export function setArticleParent(slug: string, parent: string, place: PagePlace & { back?: boolean } = {}): Promise<{ slug: string; parent: string; without?: string[] }> {
	return articleWriteRequest(`/api/retainnote/articles/${encodeURIComponent(slug)}/parent`, jsonOptions('POST', { parent, ...place }));
}

/** The articles whose title or text holds `query`. */
export async function searchArticles(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
	return (await request<{ results: SearchResult[] }>(`/api/retainnote/search?${new URLSearchParams({ q: query })}`, { signal })).results;
}

/** A file attached to a page (its img/, assets/) whose words hold what was searched for: where, and the words round it. */
export type ArticleFileHit = { slug: string; path: string; snippet: string };

/** The files attached to the pages whose words hold `query` (a PDF, a Word file, a log); `indexing`: not all read yet. */
export function searchArticleFiles(query: string, signal?: AbortSignal): Promise<{ results: ArticleFileHit[]; indexing: boolean }> {
	return request(`/api/retainnote/search/files?${new URLSearchParams({ q: query })}`, { signal });
}

/** Which articles have changes not committed to git. */
export function gitStatus(): Promise<GitStatus> {
	return request('/api/retainnote/git');
}

/** Commits the article's folder (and those of articles gone from disk) with `message`. */
export function commitArticle(slug: string, message: string): Promise<{ commit: string; vanished: string[] }> {
	return request(articleApi(slug, 'commit'), jsonOptions('POST', { message }));
}

/** Gives an article another folder name, which is its address on the blog. */
export function renameArticle(slug: string, to: string): Promise<{ slug: string; relinked?: number }> {
	return articleWriteRequest(articleApi(slug, 'rename'), jsonOptions('POST', { to }));
}

/** Copies an article into a new folder: a draft titled 副本. */
export function duplicateArticle(slug: string, to: string): Promise<{ slug: string }> {
	return articleWriteRequest(articleApi(slug, 'duplicate'), jsonOptions('POST', { to }));
}

/** Moves a whole article to the trash; `trashed` puts it back (`restoreArticle`). */
export function deleteArticle(slug: string): Promise<{ trashed: string }> {
	return articleWriteRequest(`/api/retainnote/articles/${encodeURIComponent(slug)}`, { method: 'DELETE' });
}

/** Puts back an article `deleteArticle` removed. */
export function restoreArticle(trashed: string): Promise<{ slug: string }> {
	return articleWriteRequest('/api/retainnote/restored-articles', jsonOptions('POST', { trashed }));
}

/**
 * This page's id, sent with what it saves (`x-retainnote-client`): the server tells who wrote a version (last-writers.mjs),
 * so that this page knows its own from another window's or another device's.
 */
export const THIS_PAGE = globalThis.crypto?.randomUUID?.() ?? `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** `collab`: written as the scribe of a page of 实时协同 (`x-retainnote-collab`: server/collab/ is told the revision). */
export function saveArticle(slug: string, source: string, expectedRevision: string, { collab = false, expectedIdentity }: { collab?: boolean; expectedIdentity?: string } = {}): Promise<{ revision: string; problems: string[] }> {
	const options = jsonOptions('PUT', { source, expectedRevision, expectedIdentity });
	const headers = { ...(options.headers as Record<string, string>), 'x-retainnote-client': THIS_PAGE, ...(collab ? { 'x-retainnote-collab': '1' } : {}) };
	return articleWriteRequest<{ revision?: string; problems?: string[] }>(`/api/retainnote/articles/${encodeURIComponent(slug)}`, { ...options, headers }).then((result) => ({ revision: result.revision ?? '', problems: result.problems ?? [] }));
}

export function saveMoleculeView(
	slug: string,
	key: string,
	format: string,
	view: number[],
	expectedRevision: string,
	display?: unknown,
): Promise<{ revision: string; chemistryViews: ArticlePayload['chemistryViews'] }> {
	return articleWriteRequest(
		`/api/retainnote/articles/${encodeURIComponent(slug)}/chemistry-views/${encodeURIComponent(key)}`,
		jsonOptions('PUT', { format, view, display, expectedRevision }),
	);
}

/** What would be wrong with the article, as `source`, once published. */
export async function checkArticle(slug: string, source: string): Promise<ArticleIssue[]> {
	return (await request<{ issues: ArticleIssue[] }>(articleApi(slug, 'check'), jsonOptions('POST', { source }))).issues;
}

/**
 * A code block that shows a file of the article (`@file ./assets/opt.log`),
 * drawn by the server as the blog draws it: only the lines shown come over.
 */
export async function codeFileFigure(slug: string, reference: string, language: string, meta: string): Promise<HastElement> {
	const query = new URLSearchParams({ path: reference, language, meta });
	return (await request<{ figure: HastElement }>(`${articleApi(slug, 'code-file')}?${query}`)).figure;
}

/** All the code in the notes, gathered (fences and the scripts in their folders): for the 小程序 (`retainnote.notes.code`). */
export async function notesCode(): Promise<unknown[]> {
	return (await request<{ items: unknown[] }>('/api/retainnote/notes/code', { cache: 'no-store' })).items;
}

/** All the pictures of the notes, gathered (shown in them or only kept): for the 小程序 (`retainnote.notes.images`). */
export async function notesImages(): Promise<unknown[]> {
	return (await request<{ items: unknown[] }>('/api/retainnote/notes/images', { cache: 'no-store' })).items;
}

/** Keeps a version of the article in its ai/history (nothing when the newest kept one is the same). */
export async function keepVersion(slug: string, source: string, reason: HistoryReason): Promise<void> {
	await request(`/api/retainnote/articles/${encodeURIComponent(slug)}/history`, jsonOptions('POST', { source, reason }));
}

/** The article's kept versions, newest first. */
export async function listVersions(slug: string): Promise<HistoryEntry[]> {
	return (await request<{ versions: HistoryEntry[] }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/history`)).versions;
}

/** One kept version's text. */
export async function readVersion(slug: string, name: string): Promise<string> {
	return (await request<{ source: string }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/history/${encodeURIComponent(name)}`)).source;
}

/** Adds the work with this DOI to the article's assets/refs.bib (asking doi.org); its key. */
export async function addReference(slug: string, doi: string): Promise<{ key: string; added: boolean }> {
	return articleWriteRequest(`/api/retainnote/articles/${encodeURIComponent(slug)}/references`, jsonOptions('POST', { doi }));
}

/** A glance at an article (routes/articles.mjs `/glance`): its title, its headings with the blog's ids, its first words or those under `heading`. */
export type ArticleGlance = { slug: string; title: string; headings: HeadingAnchor[]; heading: HeadingAnchor | null; words: GlanceWord[] };

export function articleGlance(slug: string, heading = '', signal?: AbortSignal): Promise<ArticleGlance> {
	const query = heading ? `?${new URLSearchParams({ heading })}` : '';
	return request<ArticleGlance>(`/api/retainnote/articles/${encodeURIComponent(slug)}/glance${query}`, { signal });
}

/**
 * The page open now (null: none) and the lines selected in it, said to the server as it changes: an AI asks it there
 * (the control /pages/open, server/articles/open-page.mjs).
 */
export function reportOpenPage(slug: string | null, selection: { start: number; end: number; text: string } | null): Promise<unknown> {
	return request('/api/retainnote/open-page', jsonOptions('PUT', { slug, selection }));
}
