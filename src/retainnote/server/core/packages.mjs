import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kernelId } from '../../updates/backend-catalog.mjs';
import { builtIn } from '../../updates/catalog.mjs';
import { loadModules } from './modules.mjs';

function contract(mod) {
	return JSON.stringify([
		mod.name, mod.requires, mod.provides, typeof mod.install,
		mod.handoff && [mod.handoff.methods, mod.handoff.fields, mod.handoff.functions, mod.handoff.forward, typeof mod.handoff.acquire, mod.handoff.resources],
		Object.keys(mod.live ?? {}).sort().map(key => [key, typeof mod.live[key]]),
		(mod.routes ?? []).map(route => [route.requires, typeof route.register]),
	]);
}

// The store has authenticated the exact bytes and the (id, version) pair.
// Load from memory, never from a path supplied by an update. The build links
// shared dependencies by stable name against the installed host.
function unpack(expected, code) {
	const { format, id, source, setup } = JSON.parse(code);
	if (format !== 1 || id !== expected || typeof source !== 'string' ||
		typeof setup !== 'string' || !/^[a-f0-9]{64}$/.test(setup)) throw new Error('Invalid backend package');
	return { id, source, setup };
}

async function link(root, { id, source }) {
	const folder = join(root, 'server-parts');
	const location = pathToFileURL(join(folder, id + '.mjs')).href;
	const linked = 'const __backendModuleURL = ' + JSON.stringify(location) + ';\n' + source.replace(/"\.\/(host-[a-f0-9]{24}\.mjs)"/gu, (_, file) => {
		const path = join(folder, file);
		if (!existsSync(path)) throw new Error('Missing installed backend dependency: ' + file);
		return JSON.stringify(pathToFileURL(path).href);
	});
	let timer;
	try {
		return await Promise.race([
			import('data:text/javascript;base64,' + Buffer.from(linked).toString('base64')),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error('Backend package import timed out')), 10_000);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

async function readPackage(root, original, code) {
	if (code === builtIn) return original;
	const { id, source, setup } = unpack('backend-' + original.name, code);
	const namespace = await link(root, { id, source });
	const mod = namespace[original.name + 'Module'];
	if (!mod || contract(mod) !== contract(original)) throw new Error('Incompatible backend contract: ' + id);
	return { ...mod, setupHash: setup, resourceHash: namespace.resourceHash };
}

async function readKernel(root, code) {
	if (code === builtIn) return undefined;
	return link(root, unpack(kernelId, code));
}

export async function installPackages(modules, context, store) {
	const originals = new Map(modules.map(mod => ['backend-' + mod.name, mod]));
	const selected = new Map(originals);
	const pending = await store.pending();
	const active = await store.active();
	const candidates = new Map();

	async function select(id) {
		while (pending[id] || active[id]) {
			const version = pending[id] || active[id];
			try {
				const code = await store.source(id, version);
				selected.set(id, await readPackage(context.projectRoot, originals.get(id), code));
				if (pending[id]) candidates.set(id, version);
				return;
			} catch (error) {
				await discard(id, error);
			}
		}
		selected.set(id, originals.get(id));
	}

	async function discard(id, error) {
		context.warn(id + ' v' + (pending[id] || active[id]) + ' failed: ' + (error?.message ?? String(error)));
		if (pending[id]) {
			await store.reject(id, pending[id]);
			candidates.delete(id);
			delete pending[id];
		} else active[id] = await store.rollback(id);
	}

	for (const id of originals.keys()) await select(id);
	let backend;
	for (;;) {
		try {
			backend = await loadModules([...selected.values()], context);
			break;
		} catch (error) {
			// loadModules has already released all partial resources.
			const id = 'backend-' + error.backendModule;
			if (!originals.has(id) || (!pending[id] && !active[id])) throw error;
			await discard(id, error);
			await select(id);
		}
	}
	try {
		// Bootstrap always owns recovery. An incompatible signed kernel must
		// never force the workspace to run installers or acquire ports twice.
		while (pending[kernelId] || active[kernelId]) {
			const version = pending[kernelId] || active[kernelId];
			try {
				const next = await readKernel(context.projectRoot, await store.source(kernelId, version));
				backend.prepareKernel(next).commit();
				if (pending[kernelId]) candidates.set(kernelId, version);
				break;
			} catch (error) {
				await discard(kernelId, error);
			}
		}
		if (candidates.size) await store.activateBatch(candidates);
	} catch (error) {
		await backend.close();
		throw error;
	}

	// In-flight requests retain their router. Only a module declaring resource
	// ownership and migration can replace an installer on a live workspace.
	const deferred = new Map();
	async function update(id, version) {
		if (deferred.get(id) === version) return;
		let resources;
		try {
			const code = await store.source(id, version);
			if (id === kernelId) {
				const next = await readKernel(context.projectRoot, code);
				await store.activateBackend(id, version, () => backend.prepareKernel(next));
				return;
			}
			const original = originals.get(id);
			const setup = code === builtIn ? original.setupHash : unpack(id, code).setup;
			const migrate = setup !== selected.get(id).setupHash;
			if (!setup || (migrate && !original.handoff)) {
				deferred.set(id, version);
				return;
			}
			const next = await readPackage(context.projectRoot, original, code);
			if (next.resourceHash !== selected.get(id).resourceHash) {
				if (!next.handoff) {
					deferred.set(id, version);
					context.warn(id + ' v' + version + ' requires restart for a legacy installer');
					return;
				}
				resources = await backend.prepareResources(next);
			}
			await store.activateBackend(id, version, () => backend.prepareReplacement(next, migrate || Boolean(resources), resources));
			selected.set(id, next);
			deferred.delete(id);
		} catch (error) {
			await resources?.close(false);
			if (error?.code === 'UPDATE_BUSY') return;
			context.warn(id + ' v' + version + ' failed: ' + (error?.message ?? String(error)));
			await store.reject(id, version);
		}
	}
	return { ...backend, packages: { update } };
}
