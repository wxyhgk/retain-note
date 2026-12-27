import { createUpdateBackend } from '../updates/backend.mjs';

export function installUpdates({ capabilities, aiProcess, warn, semantic, tasks, loop }, life) {
	const updateBackend = createUpdateBackend({
		capabilities, aiProcess, warn,
		runtime: {
			semantic,
			tasks,
			loops: async () => [loop?.describe(), ...(aiProcess ? [await aiProcess.loop()] : [])].filter(Boolean),
		},
	});
	life.onClose(() => updateBackend.dispose());
	return { updateBackend };
}
