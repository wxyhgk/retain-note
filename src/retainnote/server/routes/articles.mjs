import { trashedSlug } from '../files/file-manager.mjs';
import { checkArticle } from '../articles/article-check.mjs';
import { pageVersion } from '../articles/page-version.mjs';
import { LastWriters, writerOf } from '../articles/last-writers.mjs';
import { refuse, reply } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';
import { articleProperties } from '../../../articles/schemas.mjs';
import { describeLines } from '@blog/document/note-citations.ts';
import { articleGlance, headingAnchors } from '@blog/markdown/articles/heading-anchors.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'site' | 'blogRoot' | 'articles' | 'migrated' | 'history' | 'manager' | 'articleGit' | 'library' | 'codeFiles' | 'toReview' | 'openPage' | 'liveArticles' | 'sharing'>} services
 */
export function articleRoutes(api, { site, blogRoot, articles, migrated, history, manager, articleGit, library, codeFiles, toReview, openPage, liveArticles, sharing }) {
	/** Who wrote each page's last version through the RetainNote (its page here or on another device). */
	const writers = new LastWriters();
	// 待看: the pages an AI made or changed that the author has not looked at (articles/to-review.mjs); 看过了.
	api.get('/to-review', () => toReview.list());
	api.post('/to-review/seen', async ({ json }) => {
		const slug = (await json())?.slug;
		if (typeof slug !== 'string' || !slug) throw Object.assign(new Error(t('要说是哪个页面')), { statusCode: 400 });
		return toReview.seen(slug);
	});

	// The page open now (and the lines selected in it), as the RetainNote's page says each time it changes: for an AI to
	// ask (the control /pages/open, articles/open-page.mjs). Another device's too: the author is there.
	api.put('/open-page', async ({ json, request }) => {
		openPage?.set(await json(), { remote: Boolean(request.headers['x-retainnote-remote']) });
		return { ok: true };
	});

	api.get('/articles', async () => {
		// The databases from before made pages first, the tree showing them as they now are.
		await migrated;
		return { articles: await articles.list() };
	});
	api.post('/articles', async ({ json }) => reply(201, await articles.create(await json())));

	// With who wrote the version it is now, when it was the RetainNote's page here or on another device (last-writers.mjs).
	// Reattach the owner's existing editor on return, including a cache hit. Never
	// issue an invitation or open a listener merely because a page was read.
	const shared = slug => sharing?.rooms.get(slug)?.data.links.some(link => link.expires > Date.now()) ?? false;
	api.get('/articles/:slug/body-version', async ({ params }) => ({
		...await articles.bodyVersion(params.slug), shared: shared(params.slug),
	}));
	api.get('/articles/:slug', async ({ params }) => {
		const article = await articles.read(params.slug, { forWindow: true });
		const writer = writers.of(params.slug, article?.revision);
		return { ...article, ...(writer ? { writer } : {}), shared: shared(params.slug) };
	});
	// What was written kept as a version every while (as Notion keeps a page's history). Written by the scribe of a page
	// of 实时协同 (`x-retainnote-collab`): its shared document told the revision it now stands on (server/collab/).
	api.put('/articles/:slug', async ({ params, json, request }) => {
		const change = await json();
		const saved = await articles.save(params.slug, change, { site, before: (current) => history.keepWritten(params.slug, current) });
		const writer = writerOf(request.headers);
		writers.mark(params.slug, saved?.revision, writer);
		if (writer.collab && saved?.revision) await liveArticles?.written(params.slug, saved.revision, change.source);
		return saved;
	});
	// To the trash, from where it can be put back.
	api.delete('/articles/:slug', ({ params }) => articles.exclusive(params.slug, () => manager.trashArticle(params.slug)));
	api.post('/restored-articles', async ({ json }) => {
		const { trashed } = await json();
		return articles.exclusive(trashedSlug(trashed), () => manager.restoreArticle(trashed));
	});

	// Under another page, or at the top (`parent` empty): the tree of pages.
	api.post('/articles/:slug/parent', async ({ params, json }) => {
		const { parent, before, after } = await json();
		const text = (value) => (typeof value === 'string' ? value : '');
		return articles.setParent(params.slug, text(parent), { before: text(before), after: text(after) });
	});
	// 并入上级页面: its text into the page it is under (whose text as it was goes into that page's history), then itself to the trash.
	api.post('/articles/:slug/merge', async ({ params: { slug } }) => {
		const merged = await articles.merge(slug, { site, before: (parent, source) => history.keep(parent, source, 'before-change') });
		const { trashed } = await articles.exclusive(slug, () => manager.trashArticle(slug));
		return { ...merged, trashed };
	});
	// Another folder name for an article, or a copy of it under one.
	api.post('/articles/:slug/rename', async ({ params, json }) => articles.rename(params.slug, (await json()).to, { site }));
	api.post('/articles/:slug/duplicate', async ({ params, json }) => reply(201, await articles.duplicate(params.slug, (await json()).to)));

	// Earlier versions of an article, kept in its ai/history: the list, one of them, one more.
	api.get('/articles/:slug/history', async ({ params }) => ({ versions: await history.list(params.slug) }));
	api.get('/articles/:slug/history/:name', async ({ params }) => ({ source: await history.read(params.slug, params.name) }));
	api.post('/articles/:slug/history', async ({ params, json }) => {
		const { source, reason } = await json();
		return reply(201, await history.keep(params.slug, source, reason));
	});

	// A work added to the article's library (assets/refs.bib) by its DOI.
	api.post('/articles/:slug/references', async ({ params, json }) => library.addDoi(params.slug, (await json()).doi));
	// What would be wrong with the article, as the editor holds it, once published.
	api.post('/articles/:slug/check', async ({ params: { slug }, json }) => {
		const { source } = await json();
		if (typeof source !== 'string') throw refuse(400, t('页面内容必须是文本'));
		await manager.locate(slug, '');
		return { issues: await checkArticle(blogRoot, slug, source) };
	});
	// Lines of its file, as an AI's citation of them (`[slug#L12-L18]`) shows them: the lines, the heading they are
	// under, how many it has; `lines: null` for lines it does not have. Only the article's own index.md is read.
	api.get('/articles/:slug/lines', async ({ params: { slug }, query }) => {
		const from = Number(query.get('from'));
		const to = Number(query.get('to') ?? from);
		if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < 1) throw refuse(400, t('行号要是正整数'));
		const { source } = await articles.snapshot(slug);
		const lines = describeLines(source, from, to);
		return { slug, title: articleProperties(source, slug).title, total: (lines ?? describeLines(source, 1))?.total ?? 0, lines };
	});
	// A glance at an article, for a link to it pointed at (editor/link-preview.ts) and for linking to one of its headings
	// (the `#` of 链接到页面): its title, its headings with the ids the blog gives them, and its first words, or those
	// under the heading `heading` (an id; none such: the first words). Formulas in the words as `{ math }`.
	api.get('/articles/:slug/glance', async ({ params: { slug }, query }) => {
		const { source } = await articles.snapshot(slug);
		const { heading, words } = articleGlance(source, query.get('heading') ?? '');
		return { slug, title: articleProperties(source, slug).title, headings: headingAnchors(source), heading, words };
	});
	// The articles that link to this one.
	api.get('/articles/:slug/backlinks', async ({ params }) => ({ backlinks: await articles.backlinks(params.slug, { site }) }));
	// The mark the page keeps its picture of itself under (page-version.mjs).
	api.get('/articles/:slug/page-version', async ({ params }) => ({ version: await pageVersion(blogRoot, params.slug) }));
	// A code block's `@file`, drawn as the blog draws it.
	api.get('/articles/:slug/code-file', async ({ params, query }) => ({
		figure: await codeFiles.figure(params.slug, query.get('path') ?? '', query.get('language') ?? '', query.get('meta') ?? ''),
	}));
	api.put('/articles/:slug/chemistry-views/:key', async ({ params, json }) => articles.saveMoleculeView(params.slug, params.key, await json()));

	// Which articles have changes not committed; one committed, with the folders of articles gone from disk.
	api.get('/git', () => articleGit.status());
	api.post('/articles/:slug/commit', async ({ params: { slug }, json }) => {
		const { message } = await json();
		return articles.queued(slug, () => articleGit.commit(slug, message));
	});
}
