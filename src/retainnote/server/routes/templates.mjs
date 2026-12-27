import { reply } from '../api.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'templates' | 'articles'>} services
 */
export function templateRoutes(api, { templates, articles }) {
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
}
