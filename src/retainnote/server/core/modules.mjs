import { RetainNoteApi } from '../api.mjs';
import { createHandoff } from './handoff.mjs';
import { planModules, selectServices } from './dependencies.mjs';

export async function loadModules(modules, context) {
	const { httpServer, warn } = context;
	let installing;
	// A request captures both the router and the middleware implementations.
	// Installers and their resources have the lifetime of the server.
	let current = { live: new Map(modules.map(mod => [mod.name, mod.live])) };
	const replacements = new Map(), handoffs = new Map();
	const tables = new Map();
	const starts = [], stops = [], privateRoutes = new Map(), observers = [], handlers = [];
	const { order } = planModules(modules, context);
	const services = Object.assign(Object.create(null), context);
	let closed;
	const report = error => warn(error instanceof Error ? error.message : String(error));
	function start() {
		for (const run of starts) {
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
			onReplace(commit) { replacements.set(name, commit); },
			get stopped() { return Boolean(closed); },
			onStart(run) { starts.push(run); },
			onClose(stop) { stops.push(stop); },
			onUpgrade(handle) {
				httpServer?.on('upgrade', handle);
				stops.push(() => httpServer?.off('upgrade', handle));
			},
			onRoutes(register) {
				if (!privateRoutes.has(name)) privateRoutes.set(name, []);
				privateRoutes.get(name).push(register);
			},
			onRequest(observe) { observers.push(observe); },
			use(handle) { handlers.push({ name, handle }); },
		};
	}
	function bind(mod) {
		const table = new RetainNoteApi();
		for (const register of privateRoutes.get(mod.name) ?? []) register(table, mod.live);
		for (const { register, requires } of mod.routes ?? []) register(table, selectServices(services, requires));
		return table;
	}

	function prepareReplacement(mod, migrate = false) {
		if (closed) throw new Error('Backend closed');
		const next = bind(mod);
		if (next.signature() !== tables.get(mod.name).signature()) throw new Error('Incompatible backend routes: ' + mod.name);
		// Called synchronously after the signed candidate wins the version
		// check. Neither requests nor competing activations can interleave.
		const api = RetainNoteApi.combine([...tables].map(([name, table]) => name === mod.name ? next : table));
		const live = new Map(current.live).set(mod.name, mod.live);
		const transfer = migrate ? handoffs.get(mod.name).prepare(mod) : null;
		return {
			abort: transfer?.abort,
			commit() {
				replacements.get(mod.name)?.(mod.live);
				tables.set(mod.name, next);
				current = { api, live };
				transfer?.commit();
			},
		};
	}

	try {
		for (const mod of order) {
			installing = mod.name;
			const inputs = selectServices(services, mod.requires);
			const life = lifecycle(mod.name);
			if (mod.handoff) handoffs.set(mod.name, createHandoff(mod, inputs, life, report));
			const provided = handoffs.get(mod.name)?.services ?? await mod.install?.(inputs, life) ?? {};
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
			tables.set(mod.name, bind(mod));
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
		const { api, live } = current;
		for (const observe of observers) observe(request, response);
		const path = (request.url ?? '/').split('?', 1)[0];
		for (const { name, handle } of handlers) {
			if (await handle(request, response, path, live.get(name))) return;
		}
		if (!(await api.handle(request, response))) next();
	}
	return { middleware, prepareReplacement, services: Object.freeze(services), close };
}
