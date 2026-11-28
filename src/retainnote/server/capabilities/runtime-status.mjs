const EMPTY = { type: 'object', additionalProperties: false };

export function createRuntimeStatusCapability({ semantic, tasks }) {
	return {
		id: 'runtime-status',
		version: 1,
		nodes: {
			'/settings/vector-index': { read: 'vector_index', schema: { type: 'object' }, select: (value) => value },
			'/tasks/background': { read: 'background_tasks', schema: { type: 'array', items: { type: 'object' } }, select: (value) => value },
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
		},
	};
}
