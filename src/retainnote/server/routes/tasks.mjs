import { refuse, sendEvents } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'tasks'>} services
 */
export function taskRoutes(api, { tasks }) {
	api.get('/tasks/events', async ({ request, response }) => {
		await tasks.ready;
		return sendEvents(request, response, (send) => {
			send({ type: 'all', tasks: tasks.list() });
			return tasks.subscribe((event) => {
				// A page that reads slower than a program writes: its log is skipped (the task keeps it whole), not piled up here.
				if (event.type === 'log' && response.writableLength > 1024 * 1024) return;
				send(event);
			});
		});
	}, { streams: true });
	api.get('/tasks/:id', async ({ params }) => {
		await tasks.ready;
		const task = tasks.get(params.id);
		if (!task) throw refuse(404, t('没有这个任务'));
		return task;
	});
	api.post('/tasks/:id/cancel', async ({ params }) => { await tasks.ready; return { cancelled: tasks.cancel(params.id) }; });
}
