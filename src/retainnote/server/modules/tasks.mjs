import { resolve } from 'node:path';
import { Tasks } from '@blog/process/tasks.mjs';
import { taskRoutes } from '../routes/tasks.mjs';
import { ocrRoutes } from '../routes/ocr.mjs';

export const tasksModule = {
	name: 'tasks',
	requires: ['privateRoot', 'warn'],
	provides: ['tasks'],
	install: installTasks,
	routes: [
		{ register: taskRoutes, requires: ['tasks'] },
		{ register: ocrRoutes, requires: ['tasks', 'articles', 'blogRoot', 'programEnv', 'drive'] },
	],
};

function installTasks({ privateRoot, warn }, life) {
	const tasks = new Tasks({ stateFile: resolve(privateRoot, '.retainnote-cache', 'tasks.json'), warn });
	life.onClose(() => {
		for (const task of tasks.list()) if (task.state === 'running') tasks.cancel(task.id);
		return tasks.flush();
	});
	return { tasks };
}
