import { applyRelease } from '../updates/apply.live.mjs';
import { createUpdateBackend } from '../updates/backend.mjs';

export const updatesModule = {
	name: 'updates',
	live: { applyRelease },
	requires: ['capabilities', 'aiProcess', 'warn', 'semantic', 'tasks', 'loop'],
	provides: ['updateBackend', 'jobProgram'],
	install: installUpdates,
};

function installUpdates({ capabilities, aiProcess, warn, semantic, tasks, loop }, life) {
	const updateBackend = createUpdateBackend({
		capabilities, aiProcess, warn,
		runtime: {
			semantic,
			tasks,
			loops: async () => [loop?.describe(), ...(aiProcess ? [await aiProcess.loop()] : [])].filter(Boolean),
		},
	}, () => life.live);
	life.onClose(() => updateBackend.dispose());
	return { updateBackend, jobProgram: original => updateBackend.program(original) };
}
