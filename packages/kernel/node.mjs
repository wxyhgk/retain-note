import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Blocks } from './blocks.mjs';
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
 * The blog's build: `ctx.blocks`, filled by every plugin's build.mjs. What
 * went wrong is in `problems`; `warn` is told of it too.
 * @param {string} root the project
 * @param {{ warn?: (message: string) => void }} [options]
 */
export async function buildKernel(root, { warn = (message) => console.warn(`[plugins] ${message}`) } = {}) {
	const ctx = new Context();
	await ctx.plugin(Blocks);
	const results = await applyPlugins(ctx, await pluginModules(root, 'build.mjs'));
	const problems = pluginProblems(results);
	problems.forEach(warn);
	return { ctx, blocks: ctx.blocks, problems };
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
		const { problems } = await syncPlugins(ctx, loaded, modules);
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
		status: (id) => pluginStatus(loaded.get(id)),
		dispose() {
			stopped = true;
			return schedule(async () => (await syncPlugins(ctx, loaded, [])).problems);
		},
	};
}
