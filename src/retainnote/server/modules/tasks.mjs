import { resolve } from 'node:path';
import { Tasks } from '@blog/process/tasks.mjs';
import { taskRoutes } from '../routes/tasks.mjs';
import { ocrRoutes } from '../routes/ocr.mjs';

export function installTasks({ privateRoot, warn }, life) {
	const tasks = new Tasks({ stateFile: resolve(privateRoot, '.retainnote-cache', 'tasks.json'), warn });
	life.onClose(() => {
		for (const task of tasks.list()) if (task.state === 'running') tasks.cancel(task.id);
		return tasks.flush();
	});
	life.routes(taskRoutes, ocrRoutes);
	return { tasks };
}
