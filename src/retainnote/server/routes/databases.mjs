import { refuse, reply } from '../api.mjs';
import { freeSlug } from '../articles/new-slug.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'articles' | 'templates' | 'databases' | 'aiColumns' | 'migrated'>} services
 */
export function databaseRoutes(api, { articles, templates, databases, aiColumns, migrated }) {
	// Under another page, or at the top (`parent` empty): the tree of pages. Here, as a page put under a database is a
	// row of it, its values carried into its columns. `back`: the page's last move taken back.
	api.post('/articles/:slug/parent', async ({ params, json }) => {
		const { parent, before, after, back, drawn } = await json();
		const text = (value) => (typeof value === 'string' ? value : '');
		return databases.movePage(params.slug, text(parent), { before: text(before), after: text(after), back: back === true, drawn: drawn === true });
	});
	// 数据库 (databases.mjs): a database is a page (`type: database`), its rows the pages under it. A database made; its
	// settings, title and icon (asked by a block showing it in another page), its settings changed there; its rows, one
	// value or title set, a row made, columns renamed, taken away, of another kind, a choice renamed or taken away, in
	// every row; a block from before databases were pages made one (`detach`), all of them as the server starts.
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
}
