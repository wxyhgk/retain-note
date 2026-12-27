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
	const shared = new Map();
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

	// Long-lived services have consumers outside their own module. Look up
	// methods at call time, with the real receiver (including private fields).
	function forward(key) {
		const methods = new Map();
		const get = () => current.exports[key];
		return new Proxy({}, {
			get(_, name) {
				const value = get()[name];
				if (typeof value !== 'function') return value;
				if (!methods.has(name)) methods.set(name, (...args) => track(get()[name](...args)));
				return methods.get(name);
			},
			has: (_, name) => name in get(),
			set: (_, name, value) => Reflect.set(get(), name, value),
			ownKeys: () => Reflect.ownKeys(get()),
			getOwnPropertyDescriptor(_, name) {
				const descriptor = Object.getOwnPropertyDescriptor(get(), name);
				return descriptor && { ...descriptor, configurable: true };
			},
		});
	}

	// Prepare asynchronous dependencies before opening the store transaction.
	// Mutable state and exclusive handles are only handed over synchronously.
	async function stage(mod) {
		let base = current;
		const values = new Map(), stops = [], shutdown = [], starts = [], active = [];
		let stopped = false, closing, pending = 0;
		const owner = {
			get stopped() { return stopped || life.stopped; },
			get live() { return life.live; },
			track(promise) {
				pending++;
				return Promise.resolve(promise).finally(() => pending--);
			},
			onClose(stop) { stops.push(stop); },
			onShutdown(stop) { shutdown.push(stop); },
			onStart(start) { starts.push(start); },
			onActive(run) { active.push(run); },
		};
		const close = final => {
			if (stopped) return closing;
			stopped = true;
			if (final) stops.unshift(...shutdown);
			shutdown.length = starts.length = active.length = 0;
			closing = release(stops);
			return closing;
		};
		try {
			const acquired = await mod.handoff.acquire?.(inputs, owner, base?.resources.acquired);
			return {
				acquired, values, owner, close,
				get busy() { return pending > 0; },
				check() {
					if (current !== base || stopped || life.stopped) throw new Error('Stale backend resource candidate');
				},
				activate() {
					base = null;
					for (const run of active.splice(0)) {
						try { Promise.resolve(run()).catch(report); } catch (error) { report(error); }
					}
					for (const start of starts.splice(0)) life.onStart(() => { if (!owner.stopped) return start(); });
				},
			};
		} catch (error) {
			await close(false);
			throw error;
		}
	}

	function prepare(mod, candidate) {
		candidate?.check();
		const resources = candidate ?? current.resources;
		if (busy || (candidate && current?.resources.busy)) throw Object.assign(new Error('Backend service busy'), { code: 'UPDATE_BUSY' });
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
			...register, state, services, track, acquired: resources.acquired,
			get stopped() { return life.stopped; },
			get live() { return life.live; },
			onStart(start) { if (!current) life.onStart(start); },
			onClose(stop) { stops.push(stop); },
			// Only inert state or exclusive host handles belong here.
			keep(key, create, close) {
				if (!key || used.has(key)) throw new Error('Duplicate backend resource: ' + key);
				used.add(key);
				if (!shared.has(key)) {
					if (current) throw new Error('Unknown backend resource: ' + key);
					const value = sync(create());
					shared.set(key, value);
					if (close) life.onClose(() => close(value));
				}
				return shared.get(key);
			},
			resource(key, create, close) {
				if (!key || used.has(key)) throw new Error('Duplicate backend resource: ' + key);
				used.add(key);
				const previous = current?.resources.values;
				if (previous && !previous.has(key)) throw new Error('Unknown backend resource: ' + key);
				if (candidate) {
					const value = sync(create(resources.owner, previous?.get(key)));
					resources.values.set(key, value);
					if (close) resources.owner.onClose(() => close(value));
				}
				return resources.values.get(key);
			},
		};
		try {
			const provided = sync(mod.install?.(inputs, scope)) ?? {};
			scope.state = undefined; // A persistent listener may retain this scope.
			if (used.size !== shared.size + (current?.resources ?? resources).values.size) throw new Error('Missing backend resource');
			if (!provided || Object.keys(provided).length !== mod.provides.length) throw new Error('Invalid backend exports');
			for (const key of mod.provides) {
				const value = provided[key];
				if (!Object.hasOwn(provided, key)) throw new Error('Missing backend export: ' + key);
				const methods = spec.methods[key];
				if (spec.forward?.includes(key)) {
					if (!value || typeof value !== 'object') throw new Error('Invalid backend service: ' + key);
					if (!current) services[key] = forward(key);
					else {
						// Inspect descriptors without invoking getters that may start work.
						for (let object = current.exports[key]; object && object !== Object.prototype; object = Object.getPrototypeOf(object)) {
							for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(object))) {
								if (name === 'constructor' || typeof descriptor.value !== 'function') continue;
								if (typeof value[name] !== 'function') throw new Error('Missing backend method: ' + key + '.' + name);
							}
						}
					}
					continue;
				}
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
			const next = { spec, exports: provided, stops, hooks, resources };
			return {
				hooks,
				abort: () => Promise.all([release(stops), candidate?.close(false)]),
				commit() {
					const old = current;
					current = next;
					if (old) void release(old.stops);
					if (candidate) {
						void old?.resources.close(false);
						candidate.activate();
					}
				},
			};
		} catch (error) {
			void release(stops);
			throw error;
		}
	}
	const first = await stage(initial);
	try {
		prepare(initial, first).commit();
	} catch (error) {
		await first.close(true);
		throw error;
	}
	life.onClose(() => Promise.all([release(current.stops), current.resources.close(true)]));
	return { services: Object.freeze(services), hooks: current.hooks, prepare, stage };
}
