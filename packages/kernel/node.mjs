import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Blocks } from './blocks.mjs';
import { Checks } from './checks.mjs';
import { applyPlugins, Context, pluginProblems, pluginStatus, syncPlugins } from './index.mjs';
import { Routes } from './routes.mjs';
import { Capabilities } from './server.mjs';
import { t } from '@blog/i18n/index.mjs';

/** How long a plugin's file is waited for as it loads. */
const LOAD_PATIENCE = 10_000;

/**
 * The plugins of this project (`<root>/plugins/<name>/`) that take part in
 * this environment: those with this entry (`build.mjs`, `server.mjs`), by
 * folder name. One that cannot be loaded comes with its `error`.
 * @param {string} root the project
 * @param {'build.mjs' | 'server.mjs'} entry
 * @param {{ patience?: number, revisioned?: boolean, disabled?: string[] }} [options]
 */
export async function pluginModules(root, entry, { patience = LOAD_PATIENCE, revisioned = false, disabled = [] } = {}) {
	const folder = join(root, 'plugins');
	if (!existsSync(folder)) return [];
	const names = readdirSync(folder, { withFileTypes: true })
		.filter((item) => item.isDirectory() && !item.name.startsWith('.') && !disabled.includes(item.name) && existsSync(join(folder, item.name, entry)))
		.map((item) => item.name)
		.sort();
	return Promise.all(names.map(async (name) => {
		// One whose loading never ends (waiting on what does not come) is left out, not waited for.
		let timer;
		try {
			const file = join(folder, name, entry);
			const url = pathToFileURL(file);
			if (revisioned) url.searchParams.set('revision', createHash('sha256').update(await readFile(file)).digest('hex'));
			const late = new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(t('{seconds} 秒内没有载入完', { seconds: patience / 1000 }))), patience);
			});
			return { id: name, module: await Promise.race([import(url.href), late]) };
		} catch (error) {
			return { id: name, error };
		} finally {
			clearTimeout(timer);
		}
	}));
}

/**
 * The blog's build: `ctx.blocks` and `ctx.checks`, filled by every plugin's build.mjs. What
 * went wrong is in `problems`; `warn` is told of it too.
 * @param {string} root the project
 * @param {{ warn?: (message: string) => void }} [options]
 */
export async function buildKernel(root, { warn = (message) => console.warn(`[plugins] ${message}`) } = {}) {
	const ctx = new Context();
	await ctx.plugin(Blocks);
	await ctx.plugin(Checks);
	const results = await applyPlugins(ctx, await pluginModules(root, 'build.mjs'));
	const problems = pluginProblems(results);
	problems.forEach(warn);
	return { ctx, blocks: ctx.blocks, checks: ctx.checks, problems };
}

/** The plugin folders of this project, by name, with the environments they take part in (the entries they have). */
export function listPlugins(root) {
	const folder = join(root, 'plugins');
	if (!existsSync(folder)) return [];
	return readdirSync(folder, { withFileTypes: true })
		.filter((item) => item.isDirectory() && !item.name.startsWith('.'))
		.map((item) => ({ id: item.name, entries: ENTRIES.filter((entry) => existsSync(join(folder, item.name, entry))) }))
		.filter((plugin) => plugin.entries.length > 0)
		.sort((left, right) => left.id.localeCompare(right.id));
}

const ENTRIES = ['build.mjs', 'page.ts', 'retainnote.ts', 'server.mjs'];

/**
 * The RetainNote's server plugins, with routes, host services and optional capabilities.
 * `refresh()` applies newly installed or changed server entries and disposes removed entries.
 * @param {string} root the project
 * @param {import('./server.mjs').RetainNoteServer} server
 * @param {{ warn?: (message: string) => void, disabled?: string[], capabilities?: import('./server.mjs').CapabilityRegistrar }} [options]
 */
export async function serverKernel(root, server, { warn = (message) => console.warn(`[plugins] ${message}`), disabled = [], capabilities } = {}) {
	const ctx = new Context();
	ctx.provide('server', server);
	await ctx.plugin(Routes);
	if (capabilities) await ctx.plugin(Capabilities, capabilities);
	/** @type {Map<string, any>} */
	const loaded = new Map();
	// Declarative packages are published together after the replacement starts successfully.
	const managed = new Map();
	const retiring = new Set();
	const retire = (entry) => {
		for (const remove of entry.remove) remove();
		const cleanup = Promise.all(entry.remove.map((remove) => remove.drain())).then(() => entry.fiber?.dispose());
		retiring.add(cleanup);
		void cleanup.catch((error) => warn(String(error))).finally(() => retiring.delete(cleanup));
	};
	const syncCapabilities = async (modules) => {
		const remaining = [];
		const problems = [];
		const seen = new Set();
		for (const candidate of modules) {
			const { id, module, error } = candidate;
			const previous = managed.get(id);
			const packages = module?.capabilityPackages;
			if (!previous && packages === undefined) {
				remaining.push(candidate);
				continue;
			}
			seen.add(id);
			if (previous?.module === module) continue;
			let fiber;
			try {
				if (error) throw error;
				if (!Array.isArray(packages) || !packages.length || !capabilities?.registerAll) {
					throw new TypeError('A capability plugin must declare capabilityPackages');
				}
				if (module.apply || module.default) {
					const [started] = await applyPlugins(ctx, [candidate]);
					fiber = started.fiber;
					if (started.state !== 'active') throw new Error(started.error ?? started.state);
				}
				const remove = capabilities.registerAll(packages, 'plugin:' + id);
				managed.set(id, { module, remove, fiber });
				if (previous) retire(previous);
			} catch (failure) {
				await fiber?.dispose();
				problems.push(t('插件 {id} 没能启动：{error}', { id, error: String(failure) }));
			}
		}
		for (const [id, entry] of managed) {
			if (seen.has(id)) continue;
			managed.delete(id);
			retire(entry);
		}
		return { remaining, problems };
	};
	let stopped = false;
	let pending = Promise.resolve();
	/** @template T @param {() => Promise<T>} run */
	const schedule = (run) => {
		const next = pending.then(run);
		pending = next.then(() => {}, () => {});
		return next;
	};
	const synchronize = async () => {
		if (stopped) return [];
		const modules = await pluginModules(root, 'server.mjs', { revisioned: true, disabled });
		const { remaining, problems } = await syncCapabilities(modules);
		problems.push(...(await syncPlugins(ctx, loaded, remaining)).problems);
		problems.forEach(warn);
		return problems;
	};
	const refresh = () => schedule(synchronize);
	const problems = await refresh();
	return {
		ctx,
		routes: ctx.routes,
		problems,
		refresh,
		setDisabled(off) {
			return schedule(() => {
				disabled = off;
				return synchronize();
			});
		},
		status: (id) => managed.has(id) ? { state: 'active', error: null } : pluginStatus(loaded.get(id)),
		dispose() {
			stopped = true;
			return schedule(async () => {
				await syncCapabilities([]);
				await Promise.allSettled(retiring);
				return (await syncPlugins(ctx, loaded, [])).problems;
			});
		},
	};
}
