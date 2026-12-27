import { cacheFolder, ownEnv } from '../own-names.mjs';
import { trackRequest } from '../loop-request.live.mjs';
import { watchLoop } from '../loop-delay.mjs';
import { cpuSampler } from '../loop-profile.mjs';

export const monitorModule = {
	name: 'monitor',
	handoff: { version: 1, methods: { loop: ['track', 'describe', 'flush', 'stop'] } },
	live: { trackRequest },
	requires: ['httpServer', 'projectRoot', 'privateRoot', 'tasks', 'answering'],
	provides: ['loop'],
	install: installMonitor,
};

function installMonitor({ httpServer, projectRoot, privateRoot, tasks, answering }, life) {
	// How long this process's event loop is held up, and by what (loop-delay.mjs): `npm run retainnote:loop-delay`.
	// The AI's own process measures its own; here, the AI too when it runs here.
	// Not without a server of its own (Vite in middleware mode, a test of the routes): nothing would stop it.
	const loop = life.resource('loop', (owner, previous) => {
		if (!httpServer) return null;
		const sampler = watchLoop({
			name: 'main',
			file: cacheFolder(privateRoot, 'loop-delay-main.jsonl'),
			// RETAINNOTE_LOOP_PROFILE=1: each stall put down to the functions it was spent in too (loop-profile.mjs).
			profile: ownEnv('LOOP_PROFILE') === '1' ? cpuSampler({ root: projectRoot }) : null,
			context: () => ({
				tasks: tasks.list().filter((task) => task.state === 'running').length,
				...(answering ? { answering: answering() } : {}),
			}),
		}, previous);
		let active = false;
		owner.onActive(() => { active = true; });
		owner.onClose(() => {
			if (active) sampler.flush();
			sampler.stop();
		});
		return sampler;
	});
	life.onRequest((request, response) => life.live.trackRequest(loop, request, response));
	return { loop };
}
