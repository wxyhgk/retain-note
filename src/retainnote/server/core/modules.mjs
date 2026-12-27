import * as builtin from './kernel.mjs';
import { createHandoff, createHooks } from './handoff.mjs';
import { planModules, selectServices } from './dependencies.mjs';

export async function loadModules(modules, context) {
	const { httpServer, warn } = context;
	let installing;
	let kernel, signature;
	let generation = 0;
	const installed = new Map(modules.map(mod => [mod.name, mod]));
	const prepared = new WeakMap();
	const hooks = new Map(), slots = new Map();
	const starts = [], stops = [];
	const { order } = planModules(modules, context);
	const services = Object.assign(Object.create(null), context);
	let closed, started = false;
	const report = error => warn(error instanceof Error ? error.message : String(error));
	function start() {
		started = true;
		for (const run of starts.splice(0)) {
			try { Promise.resolve(run()).catch(report); } catch (error) { report(error); }
		}
	}
	function close() {
		if (closed) return closed;
		httpServer?.off('listening', start);
		httpServer?.off('close', close);
		// Start teardown synchronously, even on a server which does not await
		// event handlers. One failed cleanup must not strand the next resource.
		const pending = [];
		closed = Promise.resolve().then(() => Promise.all(pending));
		for (const stop of stops.reverse()) {
			try { pending.push(Promise.resolve(stop()).catch(report)); } catch (error) { report(error); }
		}
		return closed;
	}
	function lifecycle(mod) {
		return {
			get live() { return installed.get(mod.name).live; },
			get stopped() { return Boolean(closed); },
			onStart(run) {
				if (!started) starts.push(run);
				else {
					try { Promise.resolve(run()).catch(report); } catch (error) { report(error); }
				}
			},
			onClose(stop) { stops.push(stop); },
		};
	}
	// Listeners and service identities outlive the kernel. Only expose stable
	// entrypoints to the HTTP server and the signed package loader.
	function bindKernel(candidate) {
		if (candidate?.kernelApi !== 1 || typeof candidate.createKernel !== 'function') throw new Error('Incompatible server kernel');
		const next = candidate.createKernel({ modules: new Map(installed), hooks: new Map(hooks), services, context });
		if (typeof next?.then === 'function') {
			Promise.resolve(next).catch(() => {});
			throw new TypeError('Server kernel binding must be synchronous');
		}
		for (const key of ['middleware', 'upgrade', 'signature', 'prepareResources', 'prepareReplacement']) {
			if (typeof next?.[key] !== 'function') throw new Error('Invalid server kernel: ' + key);
		}
		return next;
	}

	function prepareKernel(candidate = builtin) {
		if (closed) throw new Error('Backend closed');
		const next = bindKernel(candidate);
		if (next.signature() !== signature) throw new Error('Incompatible server kernel routes');
		return { commit() {
			kernel = next;
			generation++;
		} };
	}

	try {
		for (const mod of order) {
			installing = mod.name;
			const inputs = selectServices(services, mod.requires);
			const life = lifecycle(mod);
			const { hooks: callbacks, register } = createHooks();
			const handoff = mod.handoff ? await createHandoff(mod, inputs, life, report) : null;
			if (handoff) slots.set(mod.name, handoff.slot);
			const provided = handoff?.services ?? await mod.install?.(inputs, Object.assign(life, register)) ?? {};
			hooks.set(mod.name, handoff?.hooks ?? callbacks);
			handoff?.hooks.replace?.(mod.live);
			for (const key of mod.provides) {
				if (!Object.hasOwn(provided, key)) throw new Error(`Missing export: ${mod.name}.${key}`);
				services[key] = provided[key];
			}
			for (const key of Object.keys(provided)) {
				if (!mod.provides.includes(key)) throw new Error(`Undeclared export: ${mod.name}.${key}`);
			}
		}
		Object.freeze(services);
		kernel = bindKernel(builtin);
		signature = kernel.signature();
		for (const { name } of order) {
			if (hooks.get(name).upgrades.length && httpServer) {
				const dispatch = (...args) => kernel.upgrade(name, ...args);
				httpServer.on('upgrade', dispatch);
				stops.push(() => httpServer.off('upgrade', dispatch));
			}
		}
	} catch (error) {
		await close();
		if (error instanceof Error && Object.isExtensible(error)) error.backendModule ??= installing;
		throw error;
	}
	httpServer?.once('close', close);
	if (httpServer?.listening) start();
	else httpServer?.once('listening', start);

	return {
		services, close, prepareKernel,
		middleware: (...args) => kernel.middleware(...args),
		async prepareResources(mod) {
			if (closed) throw new Error('Backend closed');
			const owner = generation;
			const resources = await kernel.prepareResources(slots.get(mod.name), mod);
			prepared.set(resources, owner);
			return resources;
		},
		prepareReplacement(mod, migrate, resources) {
			if (closed) throw new Error('Backend closed');
			// A kernel switch may have overtaken asynchronous acquisition.
			// Retry that release under the new implementation, never mix the two.
			if (resources && prepared.get(resources) !== generation) {
				throw Object.assign(new Error('Server kernel changed'), { code: 'UPDATE_BUSY' });
			}
			const plan = kernel.prepareReplacement(slots.get(mod.name), mod, migrate, resources);
			return {
				abort: plan.abort,
				commit() {
					plan.commit();
					installed.set(mod.name, mod);
					hooks.set(mod.name, plan.hooks);
					plan.activate?.();
				},
			};
		},
	};
}
