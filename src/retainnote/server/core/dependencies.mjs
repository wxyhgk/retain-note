/**
 * Resolve the entire graph before opening files, starting watchers or touching the
 * HTTP server. Route dependencies are checked here too, but only needed after
 * installation. An article route can wait for a database built from articles.
 */
export function planModules(modules, context) {
	const providers = new Map(Object.keys(context).map(key => [key, null]));
	const names = new Set();
	for (const mod of modules) {
		if (!mod.name || names.has(mod.name)) throw new Error(`Invalid or duplicate backend module: ${mod.name}`);
		names.add(mod.name);
		for (const key of mod.provides) {
			if (providers.has(key)) {
				throw new Error(`Duplicate backend service: ${key} (${providers.get(key)?.name ?? 'host'}, ${mod.name})`);
			}
			providers.set(key, mod);
		}
	}

	function dependencies(keys, consumer) {
		return keys.map(key => {
			if (!providers.has(key)) throw new Error(`Missing backend service: ${key} required by ${consumer}`);
			return providers.get(key);
		}).filter(Boolean);
	}
	const order = [];
	const installed = new Set();
	const path = [];
	function visit(mod) {
		if (installed.has(mod)) return;
		const cycle = path.indexOf(mod);
		if (cycle !== -1) {
			const chain = [...path.slice(cycle), mod].map(item => item.name);
			throw new Error(`Backend dependency cycle: ${chain.join(' -> ')}`);
		}
		path.push(mod);
		for (const dep of dependencies(mod.requires, mod.name)) visit(dep);
		for (const route of mod.routes ?? []) dependencies(route.requires, `${mod.name}.${route.register.name}`);
		path.pop();
		installed.add(mod);
		order.push(mod);
	}
	for (const mod of modules) visit(mod);
	return { order, providers };
}

// Never give an installer or route the service registry. Values such as the
// optional development server may legitimately be undefined in production.
export function selectServices(services, keys) {
	return Object.freeze(Object.fromEntries(keys.map(key => [key, services[key]])));
}
