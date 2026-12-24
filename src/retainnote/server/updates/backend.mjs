import { randomUUID } from 'node:crypto';
import { applyPlugins, Context } from '@blog/kernel/index.mjs';

import { createRuntimeStatusCapability } from '../capabilities/runtime-status.mjs';

// Only called with code authenticated by the update store. Keep each import tied to
// the bytes verified in memory. No executable path is accepted from the client.
async function load(code, fresh = false) {
	let timer;
	try {
		return await Promise.race([
			import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}${fresh ? '#' + randomUUID() : ''}`),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error('Backend module did not initialize')), 10_000);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

function checkProgram(name, program) {
	if (program?.name !== name || !program.label || typeof program.command !== 'function'
		|| typeof program.output !== 'string' || !Array.isArray(program.live) || !Array.isArray(program.scratch)) {
		throw new TypeError('Invalid computation program');
	}
	const probe = program.command('input.xyz', program.starter ?? '', 1);
	if (!Array.isArray(probe) || probe[0] !== name || !probe.every((value) => typeof value === 'string')) {
		throw new TypeError('Invalid computation command');
	}
}

/** Stable server-owned services. Publishing a new capability redirects new calls in
 * one registerAll operation. Retired calls keep the implementation that accepted
 * them until they finish, independent of a subsequent rollback. */
export function createUpdateBackend({ capabilities, runtime, aiProcess, warn = console.warn }) {
	const programs = new Map();
	const loaded = new Map();
	const retiring = new Set();
	// Registration order always moves forwards, even when returning to a lower
	// signed release. An old, outstanding permission cannot apply to a new handler.
	let serial = 1;
	const builtin = () => createRuntimeStatusCapability(runtime);
	loaded.set('server-runtime', { remove: [capabilities.register(builtin())] });

	function retire(entry) {
		if (!entry) return;
		for (const remove of entry.remove) remove();
		const done = Promise.allSettled(entry.remove.map((remove) => remove.drain()))
			.then(() => entry.fiber?.dispose()).catch((error) => warn(String(error)));
		retiring.add(done);
		void done.finally(() => retiring.delete(done));
	}

	async function publish(id, module) {
		let fiber;
		const previous = loaded.get(id);
		if (id === 'server-plugin' && !module) {
			loaded.delete(id);
			retire(previous);
			return;
		}
		try {
			const core = id === 'server-runtime';
			const packages = core ? [module ? module.createRuntimeStatusCapability(runtime) : builtin()] : module.capabilityPackages;
			if (!Array.isArray(packages) || !packages.length || (core && packages[0]?.id !== 'runtime-status')
				|| packages.some((item) => !Number.isSafeInteger(item?.version) || item.version < 1)) {
				throw new TypeError('Invalid capability package');
			}
			if (!core && (module.apply || module.default)) {
				// A private lifecycle context: effects cannot unregister the old
				// version's services or publish partial routes during initialization.
				const [started] = await applyPlugins(new Context(), [{ id, module }]);
				fiber = started.fiber;
				if (started.state !== 'active') throw new Error(started.error ?? started.state);
			}
			const generation = ++serial;
			const remove = capabilities.registerAll(packages.map((item) => ({ ...item, version: generation })), core ? 'runtime-status' : 'update:server-plugin');
			loaded.set(id, { remove, fiber });
		} catch (error) {
			await fiber?.dispose();
			throw error;
		}
		retire(previous);
	}

	let stopped = false;
	const pending = new Map();
	async function apply(id, version, code) {
		if (stopped) throw new Error('Update backend closed');
		if (!Number.isSafeInteger(version) || version < 0 || (version === 0 ? code !== null : typeof code !== 'string' || !code.trim())) {
			throw new TypeError('Invalid module release');
		}
		if (id === 'agent-host') {
			if (!aiProcess) throw new Error('Agent update requires a dedicated AI process');
			await aiProcess.replace(version, code);
			return;
		}
		if (id === 'server-runtime' || id === 'server-plugin') {
			// A plugin may hold resources at module scope. On rollback the old
			// instance can still be draining, so it must not share that state.
			await publish(id, code === null ? null : await load(code, id === 'server-plugin'));
			return;
		}
		if (id !== 'compute-xtb' && id !== 'compute-crest') throw new Error('Unknown backend module');
		const name = id.slice('compute-'.length);
		if (code === null) programs.delete(name);
		else {
			const program = (await load(code))[name];
			checkProgram(name, program);
			programs.set(name, program);
		}
	}
	return {
		// Called at the start of a job. An update cannot revive a disabled program.
		program: (original) => original && (programs.get(original.name) ?? original),
		apply(id, version, code) {
			const next = (pending.get(id) ?? Promise.resolve()).then(() => apply(id, version, code));
			const cleanup = () => { if (pending.get(id) === next) pending.delete(id); };
			pending.set(id, next);
			next.then(cleanup, cleanup);
			return next;
		},
		async dispose() {
			stopped = true;
			await Promise.allSettled(pending.values());
			for (const entry of loaded.values()) retire(entry);
			loaded.clear();
			programs.clear();
			await Promise.allSettled(retiring);
		},
	};
}
