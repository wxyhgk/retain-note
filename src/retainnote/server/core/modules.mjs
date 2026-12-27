import { RetainNoteApi } from '../api.mjs';
import { createHandoff, createHooks } from './handoff.mjs';
import { planModules, selectServices } from './dependencies.mjs';

export async function loadModules(modules, context) {
	const { httpServer, warn } = context;
	let installing;
	// Each request captures one generation of routes, middleware and observers.
	let current = { live: new Map(modules.map(mod => [mod.name, mod.live])), hooks: new Map() };
	const handoffs = new Map(), tables = new Map();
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
	function lifecycle(name) {
		return {
			get live() { return current.live.get(name); },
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
	function bind(mod, hooks) {
		const table = new RetainNoteApi();
		for (const register of hooks.routes) register(table, mod.live);
		for (const { register, requires } of mod.routes ?? []) register(table, selectServices(services, requires));
		return table;
	}

	async function prepareResources(mod) {
		if (closed) throw new Error('Backend closed');
		return handoffs.get(mod.name).stage(mod);
	}

	function prepareReplacement(mod, migrate = false, resources) {
		if (closed) throw new Error('Backend closed');
		let transfer;
		try {
			transfer = migrate ? handoffs.get(mod.name).prepare(mod, resources) : null;
			const hooks = new Map(current.hooks);
			const previous = hooks.get(mod.name);
			const candidate = transfer?.hooks ?? previous;
			for (const type of ['handlers', 'observers', 'upgrades', 'routes']) {
				if (candidate[type].length !== previous[type].length || candidate[type].some(fn => typeof fn !== 'function')) {
					throw new Error('Incompatible backend callbacks: ' + mod.name);
				}
			}
			if (typeof candidate.replace !== typeof previous.replace) throw new Error('Incompatible backend replacement: ' + mod.name);
			hooks.set(mod.name, candidate);
			const next = bind(mod, candidate);
			if (next.signature() !== tables.get(mod.name).signature()) throw new Error('Incompatible backend routes: ' + mod.name);
			const api = RetainNoteApi.combine([...tables].map(([name, table]) => name === mod.name ? next : table));
			const live = new Map(current.live).set(mod.name, mod.live);
			return {
				abort: transfer?.abort,
				commit() {
					candidate.replace?.(mod.live);
					tables.set(mod.name, next);
					current = { api, live, hooks };
					transfer?.commit();
				},
			};
		} catch (error) {
			transfer?.abort();
			void resources?.close(false);
			throw error;
		}
	}

	try {
		for (const mod of order) {
			installing = mod.name;
			const inputs = selectServices(services, mod.requires);
			const life = lifecycle(mod.name);
			const { hooks, register } = createHooks();
			const handoff = mod.handoff ? await createHandoff(mod, inputs, life, report) : null;
			if (handoff) handoffs.set(mod.name, { prepare: handoff.prepare, stage: handoff.stage });
			const provided = handoff?.services ?? await mod.install?.(inputs, Object.assign(life, register)) ?? {};
			current.hooks.set(mod.name, handoff?.hooks ?? hooks);
			handoff?.hooks.replace?.(mod.live);
			for (const key of mod.provides) {
				if (!Object.hasOwn(provided, key)) throw new Error(`Missing export: ${mod.name}.${key}`);
				services[key] = provided[key];
			}
			for (const key of Object.keys(provided)) {
				if (!mod.provides.includes(key)) throw new Error(`Undeclared export: ${mod.name}.${key}`);
			}
		}
		for (const mod of order) {
			installing = mod.name;
			const hooks = current.hooks.get(mod.name);
			tables.set(mod.name, bind(mod, hooks));
			if (hooks.upgrades.length && httpServer) {
				const dispatch = (...args) => {
					for (const handle of current.hooks.get(mod.name).upgrades) handle(...args);
				};
				httpServer.on('upgrade', dispatch);
				stops.push(() => httpServer.off('upgrade', dispatch));
			}
		}
		current.api = RetainNoteApi.combine([...tables.values()]);
	} catch (error) {
		await close();
		if (error instanceof Error && Object.isExtensible(error)) error.backendModule = installing;
		throw error;
	}
	httpServer?.once('close', close);
	if (httpServer?.listening) start();
	else httpServer?.once('listening', start);

	async function middleware(request, response, next) {
		const { api, live, hooks } = current;
		for (const { observers } of hooks.values()) {
			for (const observe of observers) observe(request, response);
		}
		const path = (request.url ?? '/').split('?', 1)[0];
		for (const [name, { handlers }] of hooks) {
			for (const handle of handlers) {
				if (await handle(request, response, path, live.get(name))) return;
			}
		}
		if (!(await api.handle(request, response))) next();
	}
	return { middleware, prepareResources, prepareReplacement, services: Object.freeze(services), close };
}
