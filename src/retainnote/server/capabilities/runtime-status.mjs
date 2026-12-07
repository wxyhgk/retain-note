const EMPTY = { type: 'object', additionalProperties: false };

/**
 * What runs in the background, read: the semantic index, the background tasks, how long each process's event loop is
 * held up (`loops`: loop-delay.mjs's describe(), the main side's and the AI's process's).
 */
export function createRuntimeStatusCapability({ semantic, tasks, loops = async () => [] }) {
	return {
		id: 'runtime-status',
		version: 1,
		nodes: {
			'/settings/vector-index': { read: 'vector_index', schema: { type: 'object' }, select: (value) => value },
			'/tasks/background': { read: 'background_tasks', schema: { type: 'array', items: { type: 'object' } }, select: (value) => value },
			'/runtime/event-loop': { read: 'event_loop', schema: { type: 'array', items: { type: 'object' } }, select: (value) => value },
		},
		operations: {
			vector_index: {
				access: 'read', description: 'Read semantic index progress and counts.', inputSchema: EMPTY,
				async execute() {
					const { configured, state, done, total, available, sources, chunks, failed } = await semantic.describe();
					return { configured, state, done, total, available, sources, chunks, failed };
				},
			},
			background_tasks: {
				access: 'read', description: 'Read the state and result summary of current and recent background tasks.', inputSchema: EMPTY,
				execute: () => tasks.list().map(({ id, kind, slug, state, started, ended, result, logSize }) => ({
					id, kind, slug, state, started, ended, logSize, hasResult: result != null,
				})),
			},
			event_loop: {
				access: 'read',
				description: 'Read how long each RetainNote process (the main server, the AI process) has had its event loop held up: per-minute p50/p99/max delay in ms, busy share, GC time, and the recent stalls with the requests going on in them.',
				inputSchema: EMPTY,
				execute: () => loops(),
			},
		},
	};
}
