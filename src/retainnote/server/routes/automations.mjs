import { reply } from '../api.mjs';
import { previewSchedule } from '../ai/schedule.mjs';

/**
 * 定时任务 (ai/automations.mjs): the list, each with its runs; one made, changed, paused or resumed, run now, removed.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'automations'>} retainnote
 */
export function automationRoutes(api, { automations }) {
	api.get('/automations', () => automations.list());
	api.post('/automations/preview', async ({ json }) => previewSchedule(await json()));
	api.post('/automations', async ({ json }) => reply(201, await automations.create(await json())));
	api.put('/automations/:id', async ({ params, json }) => automations.update(params.id, await json()));
	api.post('/automations/:id/pause', async ({ params, json }) => automations.pause(params.id, (await json())?.paused !== false));
	api.post('/automations/:id/run', async ({ params }) => reply(202, await automations.runNow(params.id)));
	api.post('/automations/:id/delete', async ({ params }) => automations.remove(params.id));
}
