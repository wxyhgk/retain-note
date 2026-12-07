import { t } from '@blog/i18n/index.mjs';

const KINDS = ['page', 'drive', 'chat'];

/**
 * 按意思搜 (semantic/semantic-index.mjs): its settings (设置 › AI › 按意思搜: the vector model, its key kept here),
 * how far indexing is, the index made again, and a search.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'semantic'>} retainnote
 */
export function semanticRoutes(api, { semantic }) {
	const settings = semantic.settings;
	api.get('/semantic/settings', () => settings.shown());
	api.put('/semantic/settings', async ({ json }) => {
		const shown = await settings.set(await json());
		// Another model, or one set at last: indexed (again) now.
		semantic.schedule(0);
		return shown;
	});
	api.get('/semantic/status', () => semantic.describe());
	api.post('/semantic/rebuild', async () => {
		if (!(await settings.config()).configured) throw Object.assign(new Error(t('还没有设置向量模型')), { statusCode: 400 });
		void semantic.rebuild().catch(() => {});
		return semantic.describe();
	});
	api.get('/semantic/search', ({ query }) => {
		const kinds = (query.get('kinds') ?? '').split(',').filter((kind) => KINDS.includes(kind));
		const limit = Number(query.get('limit') ?? 20);
		return semantic.search(query.get('q') ?? '', { limit: Number.isFinite(limit) ? limit : 20, kinds });
	});
}
