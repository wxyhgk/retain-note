import { follow } from './events.ts';
import { jsonOptions, request } from './http.ts';

/** A background task (@blog/process/tasks.mjs), without its log. */
export type TaskSummary = { id: string; kind: string; title: string; slug: string | null; state: 'running' | 'done' | 'failed' | 'cancelled'; started: number; ended: number | null; error: string | null; result: unknown; logSize: number };

export type TaskEvent = { type: 'all'; tasks: TaskSummary[] } | { type: 'task'; task: TaskSummary } | { type: 'log'; id: string; text: string };

/** Follows the background tasks: all of them first, then each change. Returns the function that stops. */
export function followTasks(listener: (event: TaskEvent) => void): () => void {
	// Each time it is followed again it begins with them all (`all`): nothing to say meanwhile.
	return follow('/api/retainnote/tasks/events', listener, { reconnect: true });
}

export async function taskLog(id: string): Promise<string> {
	return (await request<{ log: string }>(`/api/retainnote/tasks/${encodeURIComponent(id)}`)).log;
}

export async function cancelTask(id: string): Promise<void> {
	await request(`/api/retainnote/tasks/${encodeURIComponent(id)}/cancel`, jsonOptions('POST', {}));
}

/** A background task, its log with it. */
export function getTask(id: string): Promise<TaskSummary & { log: string }> {
	return request(`/api/retainnote/tasks/${encodeURIComponent(id)}`);
}
