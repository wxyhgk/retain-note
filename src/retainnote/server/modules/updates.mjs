import { applyRelease } from '../updates/apply.live.mjs';
import { createUpdateBackend } from '../updates/backend.mjs';

export const updatesModule = {
	name: 'updates',
	handoff: { version: 1, methods: { updateBackend: ['apply', 'program', 'dispose'] }, functions: ['jobProgram'] },
	live: { applyRelease },
	requires: ['capabilities', 'aiProcess', 'warn', 'semantic', 'tasks', 'loop'],
	provides: ['updateBackend', 'jobProgram'],
	install: installUpdates,
};

function installUpdates({ capabilities, aiProcess, warn, semantic, tasks, loop }, life) {
	const updateBackend = life.resource('backend', (owner, previous) => {
		const backend = createUpdateBackend({
			capabilities, aiProcess, warn,
			runtime: {
				semantic,
				tasks,
				loops: async () => [loop?.describe(), ...(aiProcess ? [await aiProcess.loop()] : [])].filter(Boolean),
			},
		}, () => owner.live, previous?.state);
		owner.onShutdown(() => backend.dispose());
		return backend;
	});
	return { updateBackend, jobProgram: original => updateBackend.program(original) };
}
