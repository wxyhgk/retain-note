import { resolve } from 'node:path';
import { Tasks } from '@blog/process/tasks.mjs';
import { taskRoutes } from '../routes/tasks.mjs';
import { ocrRoutes } from '../routes/ocr.mjs';

export const tasksModule = {
	name: 'tasks',
	handoff: {
		version: 1,
		methods: { tasks: ['list', 'get', 'start', 'cancel', 'subscribe', 'flush'] },
		fields: { tasks: ['ready'] },
	},
	requires: ['privateRoot', 'warn'],
	provides: ['tasks'],
	install: installTasks,
	routes: [
		{ register: taskRoutes, requires: ['tasks'] },
		{ register: ocrRoutes, requires: ['tasks', 'articles', 'blogRoot', 'programEnv', 'drive'] },
	],
};

function installTasks({ privateRoot, warn }, life) {
	const tasks = life.resource('queue', (owner, previous) => {
		const queue = new Tasks({ stateFile: resolve(privateRoot, '.retainnote-cache', 'tasks.json'), warn, previous });
		owner.onShutdown(() => {
			for (const task of queue.list()) if (task.state === 'running') queue.cancel(task.id);
			return queue.flush();
		});
		return queue;
	});
	return { tasks };
}
