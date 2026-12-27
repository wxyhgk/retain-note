import { RetainNoteApi } from '../api.mjs';
import { planModules, selectServices } from './dependencies.mjs';

export async function loadModules(modules, context) {
	const { httpServer, warn } = context;
	let api, installing;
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
	const lifecycle = {
		get stopped() { return Boolean(closed); },
		onStart(run) { starts.push(run); },
		onClose(stop) { stops.push(stop); },
		onUpgrade(handle) {
			httpServer?.on('upgrade', handle);
			stops.push(() => httpServer?.off('upgrade', handle));
		},
		onRoutes(register) {
			if (!privateRoutes.has(installing)) privateRoutes.set(installing, []);
			privateRoutes.get(installing).push(register);
		},
		onRequest(observe) { observers.push(observe); },
		use(handle) { handlers.push(handle); },
	};
	function bind(mod) {
		const table = new RetainNoteApi();
		for (const register of privateRoutes.get(mod.name) ?? []) register(table);
		for (const { register, requires } of mod.routes ?? []) register(table, selectServices(services, requires));
		return table;
	}

	function prepareRoutes(mod) {
		if (closed) throw new Error('Backend closed');
		if (privateRoutes.has(mod.name)) throw new Error('Private routes require a restart');
		const next = bind(mod);
		if (next.signature() !== tables.get(mod.name).signature()) throw new Error('Incompatible backend routes: ' + mod.name);
		return () => {
			tables.set(mod.name, next);
			api = RetainNoteApi.combine([...tables.values()]);
		};
	}

	try {
		for (const mod of order) {
			installing = mod.name;
			const provided = await mod.install?.(selectServices(services, mod.requires), lifecycle) ?? {};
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
		api = RetainNoteApi.combine([...tables.values()]);
	} catch (error) {
		await close();
		if (error instanceof Error && Object.isExtensible(error)) error.backendModule = installing;
		throw error;
	}
	httpServer?.once('close', close);
	if (httpServer?.listening) start();
	else httpServer?.once('listening', start);

	async function middleware(request, response, next) {
		const router = api;
		for (const observe of observers) observe(request, response);
		const path = (request.url ?? '/').split('?', 1)[0];
		for (const handle of handlers) {
			if (await handle(request, response, path)) return;
		}
		if (!(await router.handle(request, response))) next();
	}
	return { middleware, prepareRoutes, services: Object.freeze(services), close };
}
