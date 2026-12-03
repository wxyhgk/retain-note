import { t } from '@blog/i18n/index.mjs';
import { pluginStatus, syncPlugins, type Context, type LoadedPlugin, type PluginStatus } from '@blog/kernel/index.mjs';
import type { SlotFailure, Ui } from '@blog/kernel/slots.ts';

import { listMods, modModuleUrl, reportMod, type ModEntry } from './api/mods';
import { watchMods } from './common/disk-events';
import { showToast } from './common/toast';
import { editorParts, pluginOfFiber, retainnotePlugins } from './plugins';
import { connectSlots } from './slots/slot-host';

/**
 * 改装 (mods) in the RetainNote: changes to it kept in its own data (server/mods/mods.mjs), each a plugin of the same
 * shape (`name`, `inject`, `apply(ctx)`), applied to the plugins' context after them, compiled by the server and
 * imported by their files' fingerprint, put in again without the page being loaded again whenever they change (`mods`
 * of the server's events). How each loaded is told to the server (an AI reads it: mods_check); one that fails as it
 * draws (`ctx.ui`) is taken out, told why, until it changes. Not in 安全模式.
 */

/** What is applied: each mod's module and its fiber. */
const loaded = new Map<string, LoadedPlugin>();
/** Each mod's module, by the fingerprint it was imported at. */
const modules = new Map<string, { hash: string; module: unknown }>();
/** Mods taken out for failing as they drew: at that fingerprint (a change tries again). */
const broken = new Map<string, { hash: string; error: string }>();
/** What was told the server of each mod (its fingerprint and state), so as not to tell it again. */
const told = new Map<string, string>();
let listed: ModEntry[] = [];
/** The context they are applied to: the plugins' (the RetainNote's page), or one of their own (the AI's window). */
let context: Context = retainnotePlugins;
let started = false;
let syncing: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();
/** How long a mod's module is waited for. */
const PATIENCE = 8000;

/** The mod a fiber is of (or one under it), by walking up to the mod's own; null for none. */
type FiberLike = { name?: string; runtime?: { callback?: unknown } | null; parent?: { fiber?: FiberLike } };

/** The same plugin's fibers: by what it applies (a fiber kept is Cordis' wrapper of the one a service sees). */
const sameRun = (one: unknown, other: FiberLike): boolean => Boolean(one && other.runtime?.callback && (one as FiberLike).runtime?.callback === other.runtime.callback);

/** The mod a fiber is of (or one under it), by walking up to the mod's own; null for none. */
function modOfFiber(fiber: object): string | null {
	let at: FiberLike | undefined = fiber as FiberLike;
	for (let depth = 0; at && depth < 20; depth += 1) {
		for (const [name, entry] of loaded) if (sameRun(entry.fiber, at)) return name;
		// Being applied now (its fiber not kept yet): by its module's apply.
		for (const [name, { module }] of modules) if (at.runtime?.callback && applyOf(module) === at.runtime.callback) return name;
		const up: FiberLike | undefined = at.parent?.fiber;
		if (!up || up === at) break;
		at = up;
	}
	return null;
}

/** What a module applies (its `apply`, or itself a function), as Cordis keeps it. */
function applyOf(module: unknown): unknown {
	const plugin = (module as { default?: unknown })?.default ?? module;
	if (typeof plugin === 'function') return plugin;
	return (plugin as { apply?: unknown })?.apply;
}

/** Who registered something: `mod:<name>`, `plugin:<id>`, or its plugin's name. */
function ownerName(fiber: object): string {
	const mod = modOfFiber(fiber);
	if (mod) return `mod:${mod}`;
	let at: FiberLike | undefined = fiber as FiberLike;
	for (let depth = 0; at && depth < 20; depth += 1) {
		const plugin = pluginOfFiber(at);
		if (plugin) return `plugin:${plugin}`;
		const up: FiberLike | undefined = at.parent?.fiber;
		if (!up || up === at) break;
		at = up;
	}
	return (fiber as { name?: string }).name ?? 'plugin';
}

const errorText = (error: unknown): string => (error instanceof Error ? `${error.message}${error.stack ? `\n${error.stack.split('\n').slice(1, 4).join('\n')}` : ''}` : String(error));

/** An item failed as it drew or ran: a mod's told to the server, and (drawn) the mod taken out till it changes. */
function failed(failure: SlotFailure, by: string): void {
	const name = by.startsWith('mod:') ? by.slice(4) : null;
	const where = `${failure.slot} ${failure.id} (${failure.during})`;
	if (!name) {
		if (failure.during !== 'run') showToast(t('{by} 画 {id} 时出错，先不显示它：{error}', { by, id: failure.id, error: failure.error instanceof Error ? failure.error.message : String(failure.error) }), true);
		return;
	}
	const hash = listed.find((entry) => entry.name === name)?.hash ?? modules.get(name)?.hash ?? '';
	if (failure.during === 'run') {
		void reportMod({ name, hash, state: 'error', error: errorText(failure.error), where });
		return;
	}
	// Taken out (sync), and told the server so, with where and why.
	broken.set(name, { hash, error: `${where}: ${errorText(failure.error)}` });
	showToast(t('改装 {name} 出错，已关掉它，RetainNote 自己的显示回来了：{error}', { name, error: failure.error instanceof Error ? failure.error.message : String(failure.error) }), true);
	void sync();
}

/** A mod's module, imported (again only when its files changed); one that does not load is an error, said why. */
async function moduleOf(entry: ModEntry): Promise<{ id: string; module?: unknown; error?: unknown }> {
	if (entry.compile && !entry.compile.ok) return { id: entry.name, error: new Error(t('编译出错：{errors}', { errors: entry.compile.errors.map((error) => `${error.file ?? ''}${error.line ? `:${error.line}:${error.column ?? 0}` : ''} ${error.text}`.trim()).join('；') })) };
	const kept = modules.get(entry.name);
	if (kept?.hash === entry.hash) return { id: entry.name, module: kept.module };
	let timer = 0;
	try {
		const late = new Promise<never>((_, reject) => {
			timer = window.setTimeout(() => reject(new Error(t('{seconds} 秒内没有载入完', { seconds: PATIENCE / 1000 }))), PATIENCE);
		});
		const module = await Promise.race([import(/* @vite-ignore */ modModuleUrl(entry.name, entry.hash)), late]);
		modules.set(entry.name, { hash: entry.hash, module });
		return { id: entry.name, module };
	} catch (error) {
		return { id: entry.name, error: new Error(t('载入失败：{error}', { error: error instanceof Error ? error.message : String(error) })) };
	} finally {
		window.clearTimeout(timer);
	}
}

/** Brings what is applied in line with the mods as the server has them: changed ones put in again, others left. */
function sync(): Promise<void> {
	syncing = syncing.then(async () => {
		try {
			listed = await listMods();
		} catch (error) {
			console.warn('[mods] 读不到改装', error); // i18n-ignore: developer log
			return;
		}
		for (const [name, was] of broken) if (listed.find((entry) => entry.name === name)?.hash !== was.hash) broken.delete(name);
		const wanted = listed.filter((entry) => entry.enabled && !broken.has(entry.name));
		const plugins = await Promise.all(wanted.map(moduleOf));
		// What the editor is made with (the RetainNote's page only: no editor in the AI's window).
		const parts = () => (context === retainnotePlugins ? editorParts() : []);
		const before = parts();
		const { changed, problems } = await syncPlugins(context, loaded, plugins);
		for (const name of [...modules.keys()]) if (!listed.some((entry) => entry.name === name)) modules.delete(name);
		// How each went, told the server once per fingerprint and state.
		for (const entry of listed) {
			const status = statusOf(entry.name);
			const state = !entry.enabled ? 'off' : status.state;
			const key = `${entry.hash}:${state}:${status.error ?? ''}`;
			if (told.get(entry.name) === key) continue;
			told.set(entry.name, key);
			void reportMod({ name: entry.name, hash: entry.hash, state, error: status.error ?? null });
		}
		if (changed.length) {
			context.emit('retainnote/plugins-changed', changed.map((name) => `mod:${name}`));
			const after = parts();
			if (context === retainnotePlugins && (before.length !== after.length || before.some((part, index) => part !== after[index]))) context.emit('retainnote/editor-changed');
			if (problems.length) showToast(problems.join('；'), true);
		}
		for (const listener of listeners) listener();
	}).catch((error) => console.error('[mods] 没能载入改装', error)); // i18n-ignore: developer log
	return syncing;
}

/** How a mod is doing here: off, active, waiting, failed (and why: its compile, its load, an item that failed). */
export function statusOf(name: string): PluginStatus {
	const gone = broken.get(name);
	if (gone) return { state: 'failed', error: gone.error };
	return pluginStatus(loaded.get(name));
}

/** The mods as last listed (for 设置 › 插件), and following them. */
export const modsListed = (): readonly ModEntry[] => listed;
export function watchModsHere(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
/** Lists them again and puts them in as they are now (after a change from 设置). */
export const refreshMods = (): Promise<void> => sync();

/**
 * Once the plugins have started (their context has `ctx.ui`): the slots followed, the mods put in (not in 安全模式:
 * the slots only, the RetainNote's own in them), and again whenever they change. `into`: another context than the
 * plugins' (the AI's window of its own: the RetainNote's services there, without its editor).
 */
export function startMods({ safe, into = retainnotePlugins }: { safe: boolean; into?: Context }): void {
	if (started) return;
	started = true;
	context = into;
	const ui = into.get('ui') as Ui | undefined;
	if (ui) connectSlots(ui, { owner: ownerName, failure: failed });
	if (safe) return;
	void sync();
	watchMods(() => void sync());
}
