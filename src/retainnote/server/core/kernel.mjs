import { RetainNoteApi } from '../router.mjs';
import { bindHandoff } from './handoff.mjs';
import { planModules, selectServices } from './dependencies.mjs';

export const kernelApi = 1;

// A kernel owns the dispatcher and module replacement logic. Binding is
// synchronous and side-effect free: no installers, listeners or start hooks.
export function createKernel({ modules, context, services, hooks }) {
	const { order } = planModules([...modules.values()], context);
	const tables = new Map();
	for (const mod of order) {
		try {
			tables.set(mod.name, bind(mod, hooks.get(mod.name)));
		} catch (error) {
			if (error instanceof Error && Object.isExtensible(error)) error.backendModule = mod.name;
			throw error;
		}
	}
	let current = {
		api: RetainNoteApi.combine([...tables.values()]),
		live: new Map(order.map(mod => [mod.name, mod.live])),
		hooks,
	};

	function bind(mod, hooks) {
		const table = new RetainNoteApi();
		for (const register of hooks.routes) register(table, mod.live);
		for (const { register, requires } of mod.routes ?? []) register(table, selectServices(services, requires));
		return table;
	}

	async function prepareResources(slot, mod) {
		return bindHandoff(slot).stage(mod);
	}

	function prepareReplacement(slot, mod, migrate = false, resources) {
		let transfer;
		try {
			transfer = migrate ? bindHandoff(slot).prepare(mod, resources) : null;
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
				hooks: candidate,
				abort: transfer?.abort,
				activate: transfer?.commit,
				commit() {
					candidate.replace?.(mod.live);
					tables.set(mod.name, next);
					current = { api, live, hooks };
				},
			};
		} catch (error) {
			transfer?.abort();
			void resources?.close(false);
			throw error;
		}
	}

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

	return {
		middleware, prepareResources, prepareReplacement,
		upgrade(name, ...args) {
			for (const handle of current.hooks.get(name).upgrades) handle(...args);
		},
		signature: () => JSON.stringify([...tables].map(([name, table]) => [name, table.signature()])),
	};
}
