import { checkArticle } from '../articles/article-check.mjs';
import { pageVersion } from '../articles/page-version.mjs';
import { LastWriters, writerOf } from '../articles/last-writers.mjs';
import { refuse, reply, sendEvents, sendFile } from '../api.mjs';
import { ArticleExport } from '../articles/article-export.mjs';
import { ArticleImport } from '../articles/article-import.mjs';
import { Databases } from '../articles/databases.mjs';
import { FindReplace } from '../articles/find-replace.mjs';
import { t } from '@blog/i18n/index.mjs';
import { articleProperties } from '../../../articles/schemas.mjs';
import { describeLines } from '@blog/document/note-citations.ts';
import { articleGlance, headingAnchors } from '@blog/markdown/articles/heading-anchors.mjs';

/**
 * The articles: the list and search, one read, saved, deleted and put back,
 * its place in the tree of pages, its other names, its history, its library,
 * what links to it, what would be wrong with it once published, and git.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'site' | 'blogRoot' | 'articles' | 'databases' | 'aiColumns' | 'articleFilesText' | 'history' | 'manager' | 'articleGit' | 'library' | 'codeFiles' | 'watcher' | 'appChanges' | 'notesIndex' | 'templates' | 'semantic' | 'conversations' | 'chatDigest' | 'chatLibrary' | 'inbox' | 'toReview' | 'appearanceSettings' | 'authorPrefs' | 'devicesHere' | 'openPage' | 'mods' | 'liveArticles'>} retainnote
 */
export function articleRoutes(api, { site, blogRoot, articles, databases: sharedDatabases, aiColumns, articleFilesText, history, manager, articleGit, library, codeFiles, watcher, appChanges, notesIndex, templates, semantic, conversations, chatDigest, chatLibrary, inbox, toReview, appearanceSettings, authorPrefs, devicesHere, openPage, mods, liveArticles }) {
	/** Who wrote each page's last version through the RetainNote (its page here or on another device). */
	const writers = new LastWriters();
	// What changes in blog/, as server-sent events: `data: [{"slug":"note","paths":["index.md"]}]`; a page app's
	// files changed, `event: app-changed` (`data: {"id":"…"}`); how far 按意思搜's indexing is, `event: semantic-index`
	// (`data: {"state":"indexing","done":3,"total":40}`); the conversations' folders changed (by the author, or the AI that
	// files them), `event: chat-library`: one line for the page, which may keep only a few open.
	api.get('/events', ({ request, response }) =>
		sendEvents(request, response, (send) => {
			const stops = [watcher.subscribe((changes) => send(changes, undefined, watcher.cursor))];
			const since = request.headers['last-event-id'];
			const missed = since ? watcher.changesSince(since) : [];
			if (missed === null) send({}, 'disk-reset', watcher.cursor);
			else if (missed.length) send(missed, undefined, watcher.cursor);
			else send({}, 'disk-cursor', watcher.cursor);
			stops.push(appChanges.subscribe((id) => send({ id }, 'app-changed')));
			if (semantic) stops.push(semantic.subscribe((progress) => send(progress, 'semantic-index')));
			// A conversation's 要点 begun or made (ai/chat-digest.mjs), `event: chat-digest` (`data: {"id":"…"}`).
			if (chatDigest) stops.push(chatDigest.subscribe((id) => send({ id }, 'chat-digest')));
			// The conversations' folders changed (ai/chat-library.mjs), `event: chat-library`: the sidebar lists them anew.
			if (chatLibrary) stops.push(chatLibrary.subscribe(() => send({}, 'chat-library')));
			// A fresh subscription also invalidates the list, including any changes missed during a disconnect.
			if (conversations) stops.push(conversations.subscribeList(() => send({}, 'conversation-list')));
			// 消息 (notify/notice-inbox.mjs), `event: notice`: one added (`{"type":"added","item":{…},"unread":3}`) or read.
			if (inbox) stops.push(inbox.subscribe((event) => send(event, 'notice')));
			if (appearanceSettings) stops.push(appearanceSettings.subscribe((value) => send(value, 'appearance')));
			// What follows the author (author-prefs.mjs): a preference set, `event: prefs` (`{"key":"favorites","value":[…],"from":"…"}`);
			// a conversation's unsent words, `event: chat-draft` (`{"id":"…","text":"…","at":…,"from":"…"}`).
			if (authorPrefs) stops.push(authorPrefs.subscribe(({ kind, ...event }) => send(event, kind === 'draft' ? 'chat-draft' : 'prefs')));
			// Who has the RetainNote open and what each looks at (devices-here.mjs), `event: devices` (`{"pages":[…]}`).
			if (devicesHere) stops.push(devicesHere.subscribe((pages) => send({ pages }, 'devices')));
			// 待看 (articles/to-review.mjs), `event: review`: a page to look at, changed (`{"type":"page","slug":"…","page":{…}}`) or let go (`page: null`).
			if (toReview) stops.push(toReview.subscribe((event) => send(event, 'review')));
			// 改装 (mods/mods.mjs), `event: mods`: some changed, turned on or off (`{"names":["save-note"]}`): the page loads them again.
			if (mods) stops.push(mods.subscribe((event) => send(event, 'mods')));
			// AI 列 (articles/ai-columns.mjs), `event: ai-column`: a cell being filled, filled (`value`), failed (`error`), let go.
			if (aiColumns) stops.push(aiColumns.subscribe((event) => send(event, 'ai-column')));
			return () => stops.forEach((stop) => stop());
		}), { streams: true });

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
	// Page templates (templates/, and the RetainNote's own): the list, one filled in for a page made now, one of the
	// RetainNote's own copied into templates/ (复制为我的模板), a page's body kept as one (存为模板).
	api.get('/templates', async () => ({ templates: await templates.list() }));
	api.post('/templates/:id/render', async ({ params, json }) => templates.render(params.id, { title: String((await json()).title ?? '') }));
	api.post('/templates/:id/copy', async ({ params }) => reply(201, await templates.copy(params.id)));
	api.post('/templates', async ({ json }) => {
		const { name, slug } = await json();
		const { source } = await articles.read(String(slug ?? ''));
		return reply(201, await templates.save(name, source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '')));
	});
	// 导出 Markdown (article-export.mjs): the page's .md, or a .zip with its files (and the pages under it, asked).
	const exporter = new ArticleExport({ articles, manager, blogRoot, site });
	api.get('/articles/:slug/export', async ({ params, query, response }) => {
		const out = await exporter.export(params.slug, { children: query.get('children') === '1' });
		response.statusCode = 200;
		response.setHeader('Content-Type', out.type);
		response.setHeader('Content-Length', out.body.length);
		// The title as the file's name; where that cannot be read (filename*), the folder's.
		response.setHeader('Content-Disposition', `attachment; filename="${params.slug}${out.name.slice(out.name.lastIndexOf('.'))}"; filename*=UTF-8''${encodeURIComponent(out.name)}`);
		response.end(out.body);
	}, { streams: true });
	// 导入 Markdown (article-import.mjs): a zip of .md files and what they show, made pages (under `parent`).
	/** A folder name for a new page (`note-<date>-<time>`, numbered when taken), as the RetainNote makes them. */
	const freeSlug = (taken) => {
		const two = (value) => String(value).padStart(2, '0');
		const now = new Date();
		const wanted = `note-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
		let slug = wanted;
		for (let number = 2; taken.has(slug); number += 1) slug = `${wanted}-${number}`;
		return slug;
	};
	const importer = new ArticleImport({ articles, manager, slugs: freeSlug });

	// 数据库 (databases.mjs): a database is a page (`type: database`), its rows the pages under it. A database made; its
	// settings, title and icon (asked by a block showing it in another page), its settings changed there; its rows, one
	// value or title set, a row made, columns renamed, taken away, of another kind, a choice renamed or taken away, in
	// every row; a block from before databases were pages made one (`detach`), all of them as the server starts.
	// The server's own when given (AI 列 writes through it too: one queue of writes per page).
	const databases = sharedDatabases ?? new Databases({ articles, history, site });
	const migrated = databases.migrate().catch((error) => console.error(t('没能把旧的数据库块改成数据库页面：{error}', { error: error instanceof Error ? error.message : String(error) })));
	api.post('/databases', async ({ json }) => {
		const asked = await json();
		return reply(201, await databases.create({ title: String(asked.title ?? ''), parent: typeof asked.parent === 'string' ? asked.parent : '', config: asked.config ?? {} }));
	});
	api.get('/databases/:slug', async ({ params }) => {
		await migrated;
		return { rows: await databases.rows(params.slug) };
	});
	api.get('/databases/:slug/config', async ({ params }) => {
		await migrated;
		return (await databases.info(params.slug)) ?? { config: null };
	});
	api.put('/databases/:slug/config', async ({ params, json }) => databases.setConfig(params.slug, (await json()).config));
	api.post('/databases/:slug/options', async ({ params, json }) => {
		const asked = await json();
		return databases.addOption(params.slug, String(asked.column ?? ''), asked.option);
	});
	api.post('/databases/:slug/detach', async ({ params, json }) => databases.detach(params.slug, String((await json()).text ?? '')));
	api.put('/databases/rows/:slug', async ({ params, json }) => {
		const asked = await json();
		if (typeof asked.title === 'string') return databases.setTitle(params.slug, asked.title);
		if (Array.isArray(asked.values)) return databases.setValues(params.slug, asked.values);
		return databases.setValue(params.slug, asked.column, asked.type, asked.value);
	});
	api.post('/databases/:slug/rows', async ({ params, json }) => {
		const asked = await json();
		const slug = freeSlug(new Set((await articles.list()).map((article) => article.slug)));
		const made = asked.template ? await templates.render(String(asked.template), { title: String(asked.title ?? '') }) : null;
		return reply(201, await databases.addRow(params.slug, { slug, title: made?.title ?? String(asked.title ?? ''), props: asked.props ?? {}, body: made?.body ?? '' }));
	});
	// AI 列 (ai-columns.mjs): what is being filled and whether there is a model; a column filled (its empty cells, all of
	// them, some rows); its filling stopped.
	const noAiColumns = () => refuse(503, t('这个服务器上不能用 AI 列'));
	api.get('/databases/:slug/ai-columns', async ({ params }) => {
		if (!aiColumns) throw noAiColumns();
		return aiColumns.status(params.slug);
	});
	api.post('/databases/:slug/ai-columns/fill', async ({ params, json }) => {
		if (!aiColumns) throw noAiColumns();
		const asked = (await json()) ?? {};
		const scope = asked.scope === 'all' || asked.scope === 'rows' ? asked.scope : 'empty';
		const rows = Array.isArray(asked.rows) ? asked.rows.filter((row) => typeof row === 'string') : [];
		return aiColumns.fill(params.slug, { column: String(asked.column ?? ''), ...(typeof asked.prompt === 'string' ? { prompt: asked.prompt } : {}), scope, rows });
	});
	api.post('/databases/:slug/ai-columns/cancel', async ({ params, json }) => {
		if (!aiColumns) throw noAiColumns();
		const asked = (await json()) ?? {};
		return aiColumns.cancel(params.slug, typeof asked.column === 'string' && asked.column ? asked.column : null);
	});
	api.post('/databases/:slug/columns', async ({ params, json }) => {
		const asked = await json();
		return databases.changeColumns(params.slug, { renames: asked.renames ?? {}, removed: asked.removed ?? [], types: asked.types ?? {}, values: Array.isArray(asked.values) ? asked.values : [] });
	});
	api.post('/import', async ({ query, request }) => {
		const chunks = [];
		let size = 0;
		for await (const chunk of request) {
			size += chunk.length;
			if (size > 512 * 1024 * 1024) throw refuse(413, t('太大了（超过 512 MB）'));
			chunks.push(chunk);
		}
		return reply(201, await importer.import(Buffer.concat(chunks), { parent: query.get('parent') ?? '' }));
	}, { body: 'application/octet-stream' });
	// 查找替换 in all the articles (find-replace.mjs): where the words are, then the places chosen changed.
	const finder = new FindReplace({ articles, history, blogRoot, site });
	const findOptions = ({ caseSensitive, skipCode }) => ({ caseSensitive: caseSensitive === true, skipCode: skipCode !== false });
	api.post('/find', async ({ json }) => {
		const asked = await json();
		return { results: await finder.preview(String(asked.find ?? ''), findOptions(asked)) };
	});
	api.post('/replace', async ({ json }) => {
		const asked = await json();
		return finder.apply(String(asked.find ?? ''), asked.replacement, asked.picks, findOptions(asked));
	});
	// Articles whose title or text holds `q`.
	api.get('/search', async ({ query }) => ({ results: await articles.search(query.get('q') ?? '') }));
	// The files attached to them (img/, assets/) whose words hold `q`: a PDF, a Word file, a log.
	api.get('/search/files', ({ query }) => articleFilesText.search(query.get('q') ?? ''));
	// What is scattered in all the notes, gathered: their code (fences, scripts in their folders), their pictures.
	api.get('/notes/code', async () => ({ items: await notesIndex.code() }));
	api.get('/notes/images', async () => ({ items: await notesIndex.images() }));
	api.get('/notes/pictures/:slug/*path', async ({ params, response }) => sendFile(response, await notesIndex.picture(params.slug, params.path)), { streams: true });

	// With who wrote the version it is now, when it was the RetainNote's page here or on another device (last-writers.mjs).
	api.get('/articles/:slug', async ({ params }) => {
		const article = await articles.read(params.slug);
		const writer = writers.of(params.slug, article?.revision);
		return writer ? { ...article, writer } : article;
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
	api.post('/restored-articles', async ({ json }) => manager.restoreArticle((await json()).trashed));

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
		return articles.exclusive(slug, () => articleGit.commit(slug, message));
	});
}
