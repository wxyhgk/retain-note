// Only explicitly opted-in, synchronous installers run again. A snapshot
// contains data only. Handles are borrowed by name and owned by the host.
function sync(value) {
	if (typeof value?.then === 'function') {
		Promise.resolve(value).catch(() => {});
		throw new TypeError('Backend handoff must be synchronous');
	}
	return value;
}

// Candidate callbacks are inert until the whole module has been validated.
export function createHooks() {
	const hooks = { routes: [], upgrades: [], observers: [], handlers: [], replace: null };
	const register = {
		onRoutes(fn) { hooks.routes.push(fn); },
		onUpgrade(fn) { hooks.upgrades.push(fn); },
		onRequest(fn) { hooks.observers.push(fn); },
		use(fn) { hooks.handlers.push(fn); },
		onReplace(fn) {
			if (hooks.replace) throw new Error('Duplicate backend replacement callback');
			if (typeof fn !== 'function') throw new TypeError('Invalid backend replacement callback');
			hooks.replace = live => sync(fn(live));
		},
	};
	return { hooks, register };
}

export async function createHandoff(initial, inputs, life, report) {
	const acquired = await initial.handoff.acquire?.(inputs, life);
	const resources = new Map();
	const services = Object.create(null);
	let current;
	let busy = 0;

	function release(callbacks) {
		const pending = [];
		for (const close of callbacks.splice(0).reverse()) {
			try { pending.push(Promise.resolve(close()).catch(report)); } catch (error) { report(error); }
		}
		return Promise.all(pending);
	}

	function track(result) {
		if (typeof result?.then !== 'function') return result;
		busy++;
		const done = () => { busy--; };
		Promise.resolve(result).then(done, done);
		return result;
	}

	function expose(key, methods) {
		const facade = {};
		for (const method of methods) {
			facade[method] = (...args) => {
				const instance = current.exports[key];
				return track(instance[method](...args));
			};
		}
		for (const field of initial.handoff.fields?.[key] ?? []) {
			Object.defineProperty(facade, field, { get: () => current.exports[key][field] });
		}
		return Object.freeze(facade);
	}

	function prepare(mod) {
		if (busy) throw Object.assign(new Error('Backend service busy'), { code: 'UPDATE_BUSY' });
		const spec = mod.handoff;
		if (!Number.isSafeInteger(spec.version) || spec.version < 1) throw new Error('Invalid backend state version');
		const used = new Set(), stops = [];
		let state;
		if (current) {
			const previous = current.spec;
			state = structuredClone(sync(previous.snapshot?.(current.exports)));
			if (previous.version !== spec.version) {
				const migrate = previous.version > spec.version ? previous.downgrade : spec.migrate;
				if (!migrate) throw new Error('No migration for backend state');
				state = structuredClone(sync(migrate(state, previous.version, spec.version)));
			}
		}
		const { hooks, register } = createHooks();
		const scope = {
			...register, state, services, track, acquired,
			get stopped() { return life.stopped; },
			get live() { return life.live; },
			onStart(start) { if (!current) life.onStart(start); },
			onClose(stop) { stops.push(stop); },
			resource(key, create, close) {
				if (!key || used.has(key)) throw new Error('Duplicate backend resource: ' + key);
				used.add(key);
				if (!resources.has(key)) {
					if (current) throw new Error('Unknown backend resource: ' + key);
					const value = sync(create(life));
					resources.set(key, value);
					if (close) life.onClose(() => close(value));
				}
				return resources.get(key);
			},
		};
		try {
			const provided = sync(mod.install?.(inputs, scope)) ?? {};
			scope.state = undefined; // A persistent listener may retain this scope.
			if (used.size !== resources.size) throw new Error('Missing backend resource');
			if (!provided || Object.keys(provided).length !== mod.provides.length) throw new Error('Invalid backend exports');
			for (const key of mod.provides) {
				const value = provided[key];
				if (!Object.hasOwn(provided, key)) throw new Error('Missing backend export: ' + key);
				const methods = spec.methods[key];
				if (spec.functions?.includes(key)) {
					if (typeof value !== 'function') throw new Error('Missing backend function: ' + key);
					if (!current) services[key] = (...args) => track(current.exports[key](...args));
					continue;
				}
				if (methods && value != null) {
					if (current && services[key] == null) throw new Error('Changed optional service: ' + key);
					for (const name of methods) {
						if (typeof value?.[name] !== 'function') throw new Error('Missing backend method: ' + key + '.' + name);
					}
					for (const field of spec.fields?.[key] ?? []) {
						if (!(field in value)) throw new Error('Missing backend field: ' + key + '.' + field);
					}
				} else if (current && value !== services[key]) throw new Error('Changed shared service: ' + key);
				if (!current) services[key] = methods && value != null ? expose(key, methods) : value;
			}
			const next = { spec, exports: provided, stops, hooks };
			return {
				hooks,
				abort: () => release(stops),
				commit() {
					const old = current;
					current = next;
					if (old) void release(old.stops);
				},
			};
		} catch (error) {
			void release(stops);
			throw error;
		}
	}
	prepare(initial).commit();
	life.onClose(() => release(current.stops));
	return { services: Object.freeze(services), hooks: current.hooks, prepare };
}
