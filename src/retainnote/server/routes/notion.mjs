import { Databases } from '../articles/databases.mjs';
import { retainnoteSettingsFile } from '../locale-settings.mjs';
import { NotionConnector } from '../notion/notion-connector.mjs';
import { autoSlug, freeSlug } from '@blog/document/page-names.ts';
import { reply } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 连接 Notion (notion/notion-connector.mjs): its key kept, whom it lets in, the pages and databases shared with it
 * found, one brought in as pages here, a page here sent there.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'projectRoot' | 'blogRoot' | 'articles' | 'history' | 'manager' | 'site'>} retainnote
 */
export function notionRoutes(api, { projectRoot, blogRoot, articles, history, manager, site }) {
	const notion = new NotionConnector({
		settingsFile: retainnoteSettingsFile(projectRoot),
		blogRoot,
		articles,
		manager,
		databases: new Databases({ articles, history, site }),
		slugs: (taken) => freeSlug(autoSlug(), taken),
	});
	// The key: set on this machine only, never by a device let in by 其他设备访问.
	const here = (request) => {
		if (request.headers['x-retainnote-remote']) throw Object.assign(new Error(t('Notion 的密钥只能在这台 Mac 上设置')), { statusCode: 403 });
	};
	api.get('/notion', () => notion.shown());
	api.put('/notion', async ({ request, json }) => {
		here(request);
		return notion.setToken((await json())?.token);
	});
	api.get('/notion/check', () => notion.check());
	api.get('/notion/search', async ({ query }) => ({ results: await notion.search(query.get('q') ?? '') }));
	api.post('/notion/import', async ({ json }) => {
		const { id, kind, parent } = (await json()) ?? {};
		if (typeof id !== 'string' || !id) throw Object.assign(new Error(t('要导入哪一页？')), { statusCode: 400 });
		return reply(201, await notion.import(id, { kind: kind === 'database' ? 'database' : 'page', parent: typeof parent === 'string' ? parent : '' }));
	});
	api.get('/articles/:slug/notion', async ({ params }) => ({ link: await notion.link(params.slug) }));
	api.post('/articles/:slug/notion', async ({ params, json }) => {
		const { parent, force } = (await json()) ?? {};
		// Sent in the background: how far it has come asked at /notion/sending/:id.
		return reply(202, await notion.startSending(params.slug, { parent: typeof parent === 'string' ? parent : '', force: force === true }));
	});
	api.get('/notion/sending/:id', ({ params }) => notion.sending(params.id));
}
