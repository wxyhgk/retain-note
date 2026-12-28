import { Context, pluginStatus, syncPlugins, type LoadedPlugin, type PluginStatus } from '@blog/kernel/index.mjs';
import { provideRetainNote, retainnoteBlocks, retainnotePluginList, type RetainNoteHost } from '@blog/kernel/retainnote.ts';
import type { Commands, Panels, Recognizers } from '@blog/kernel/ui.ts';

import type { FileBlock } from './files/article-files.ts';
import { t } from '@blog/i18n/index.mjs';
import { pluginLoaders } from './plugin-modules.ts';

/**
 * The project's plugins in the RetainNote (plugins/*\/retainnote.ts, @blog/kernel):
 * their blocks in the editor and the slash menu, the molecule editor, the
 * look, the tabs they add, their panels and commands. `retainnotePlugins` is
 * their context, which the RetainNote tells what happens (files changed on
 * disk, the RetainNote settled).
 *
 * Hot: a plugin edited, added or removed (plugin-modules.ts) is taken out,
 * all it registered undone, and put in again; the others stay as they are.
 * The RetainNote is told (`retainnote/plugins-reloaded`), and if what the editor is
 * made with changed (its blocks, the slash menu's commands:
 * `retainnote/editor-changed`) it draws the article again.
 * A plugin turned off (插件, `setRetainNotePluginEnabled`) is taken out the same way.
 */
export const retainnotePlugins = new Context();

/** What is applied: each plugin's module and its fiber (null if it failed). */
const loaded = new Map<string, LoadedPlugin>();
/** How long a plugin's module is waited for: one that never finishes loading is left out, not waited for. */
const PATIENCE = 8000;
/** A module that could not be loaded: why. */
const FAILED = Symbol('failed to load');

/**
 * The plugins' modules, each loaded on its own: one that does not load (a mistake in it, an error as it loads, a load
 * that never ends) is that plugin failed, said why; the RetainNote and the others go on.
 */
async function loadAll(loaders: Record<string, () => Promise<unknown>>): Promise<Record<string, unknown>> {
	const entries = await Promise.all(Object.entries(loaders).map(async ([path, load]) => {
		let timer = 0;
		try {
			const late = new Promise<never>((_, reject) => {
				timer = window.setTimeout(() => reject(new Error(t('{seconds} 秒内没有载入完', { seconds: PATIENCE / 1000 }))), PATIENCE);
			});
			return [path, await Promise.race([load(), late])] as const;
		} catch (error) {
			return [path, { [FAILED]: error instanceof Error ? error.message : String(error) }] as const;
		} finally {
			window.clearTimeout(timer);
		}
	}));
	return Object.fromEntries(entries);
}

// Download editor extensions while the shell mounts. Do not apply any until
// the settings and the host are ready, and never load them in safe mode.
let firstLoad: ReturnType<typeof loadAll> | undefined;
export function preloadPlugins(): void {
	firstLoad ??= loadAll(pluginLoaders);
}

/** The plugins as last loaded (from the newest version of plugin-modules.ts), and those turned off. */
let modules: Record<string, unknown> = {};
const disabled = new Set<string>();
const applicable = () =>
	retainnotePluginList(modules)
		.map((plugin) => {
			const failed = (plugin.module as { [FAILED]?: string } | null)?.[FAILED];
			return failed === undefined ? plugin : { id: plugin.id, error: new Error(t('载入失败：{error}', { error: failed })) };
		})
		.filter((plugin) => !disabled.has(plugin.id));
let started: Promise<string[]> | null = null;
/** Started in 安全模式: no plugin loaded, none put in when they change. */
let safeMode = false;
/** Settled once they have started (the editor waits for it, even before they begin: which are off is asked first). */
let markStarted: () => void = () => {};
const ready = new Promise<void>((resolve) => {
	markStarted = resolve;
});
/** One reload at a time, in the order the edits came. */
let reloading: Promise<void> = Promise.resolve();

function warn(problems: string[]): void {
	for (const problem of problems) console.warn(`[plugins] ${problem}`);
}

/**
 * A plugin made while the page was loading, before it heard of updates, is
 * not in its list: when the server has one with a retainnote.ts that the list
 * lacks, the list is read anew.
 */
async function catchUp(present: string[]): Promise<void> {
	const known = new Set(retainnotePluginList(modules).map((plugin) => plugin.id));
	if (present.every((id) => known.has(id))) return;
	try {
		const next = (await import(/* @vite-ignore */ `./plugin-modules.ts?t=${Date.now()}`)) as { pluginLoaders: Record<string, () => Promise<unknown>> };
		modules = await loadAll(next.pluginLoaders);
	} catch (error) {
		console.warn('[plugins] 没能重新读取插件列表', error); // i18n-ignore: developer log
	}
}

/**
 * Starts them, once, with what the RetainNote gives them, but those turned off;
 * `present`: the plugins with a retainnote.ts the server has. Resolves with what went wrong. `safe` (安全模式): none are
 * loaded, so that whatever they are, the RetainNote opens.
 */
export function startRetainNotePlugins(host: RetainNoteHost, off: string[] = [], present: string[] = [], { safe = false }: { safe?: boolean } = {}): Promise<string[]> {
	started ??= (async () => {
		if (safe) {
			safeMode = true;
			await provideRetainNote(retainnotePlugins, host);
			return [];
		}
		modules = await (firstLoad ?? loadAll(pluginLoaders));
		firstLoad = undefined;
		await catchUp(present);
		for (const id of off) disabled.add(id);
		await provideRetainNote(retainnotePlugins, host);
		const { problems } = await syncPlugins(retainnotePlugins, loaded, applicable());
		warn(problems);
		return problems;
	})().finally(markStarted);
	return started;
}

/** What the editor is made with when it draws an article: the plugins' (and mods') blocks, the slash menu's commands. */
export function editorParts(): unknown[] {
	return [...retainnoteBlocks(retainnotePlugins), ...(pluginCommands()?.list('slash') ?? [])];
}

/** Brings what is applied in line with the plugins as they are now (new versions, some turned off); `announce`: tell the RetainNote. */
function reload({ announce }: { announce: boolean }): Promise<void> {
	reloading = reloading.then(async () => {
		if (!started) return;
		await started;
		const before = editorParts();
		const { changed, problems } = await syncPlugins(retainnotePlugins, loaded, applicable());
		if (!changed.length) return;
		warn(problems);
		const after = editorParts();
		retainnotePlugins.emit('retainnote/plugins-changed', changed);
		if (announce) retainnotePlugins.emit('retainnote/plugins-reloaded', changed, problems);
		if (before.length !== after.length || before.some((part, index) => part !== after[index])) retainnotePlugins.emit('retainnote/editor-changed');
	}).catch((error) => console.error('[plugins] 重新载入失败', error)); // i18n-ignore: developer log
	return reloading;
}

import.meta.hot?.accept('./plugin-modules.ts', (next) => {
	if (!next || safeMode) return;
	void loadAll(next.pluginLoaders as Record<string, () => Promise<unknown>>).then((loadedNow) => {
		modules = loadedNow;
		return reload({ announce: true });
	});
});

/** Turns a plugin on or off here (taken out, or put in, at once); its server side is the server's (setPluginEnabled). */
export function setRetainNotePluginEnabled(id: string, enabled: boolean): Promise<void> {
	if (enabled) disabled.delete(id);
	else disabled.add(id);
	return reload({ announce: false });
}

/** The plugin a fiber is of (what it registered: the UI map's `plugin:<id>`); null for none of them. */
export function pluginOfFiber(fiber: object): string | null {
	// A fiber kept is Cordis' wrapper of the one its services see: the same by what it applies.
	const callback = (fiber as { runtime?: { callback?: unknown } | null }).runtime?.callback;
	for (const [id, entry] of loaded) if (entry.fiber === fiber || (callback && (entry.fiber as { runtime?: { callback?: unknown } } | null)?.runtime?.callback === callback)) return id;
	return null;
}

/** How a plugin is doing in the RetainNote, and what it says it is (its retainnote.ts' `description`). */
export function retainnotePluginInfo(id: string): { status: PluginStatus; description: string | null } {
	const module = retainnotePluginList(modules).find((plugin) => plugin.id === id)?.module as { description?: unknown } | undefined;
	return { status: pluginStatus(loaded.get(id)), description: typeof module?.description === 'string' ? module.description : null };
}

/** Once they have started: the blocks they put in the editor. */
export async function pluginBlocks() {
	await ready;
	return retainnoteBlocks(retainnotePlugins);
}

/**
 * The plugins' blocks if they have started, without waiting (the AI panel's input: made at once, given them if they
 * are there; in a window of its own they never start); `blocksReady` settles once they have.
 */
export function blocksNow() {
	if (!started || !retainnotePlugins.get('blocks')) return [];
	return retainnoteBlocks(retainnotePlugins);
}
// A split chat borrows the editor's preview renderers. It neither starts plugins twice nor
// imports the parent's editor extensions into its own composer.
export type ChatPreviews = {
	ready: Promise<void>;
	draw: typeof codeBlockPreview;
	supports: typeof drawsLanguage;
	observe: typeof observePluginBlocks;
};
let borrowed: ChatPreviews | undefined;
export function useChatPreviews(previews: ChatPreviews): void {
	borrowed = previews;
}
export const blocksReady = (): Promise<void> => borrowed?.ready ?? ready;

/**
 * A code block in `language` drawn as the plugin that knows it draws it in the editor (an energy diagram, a molecule,
 * a widget's frame), for an AI's answer; null when none does, or before they have started, or when it leaves the
 * answers alone (`codeBlock.answers`).
 */
export function codeBlockPreview(language: string, content: string, meta = ''): HTMLElement | null {
	if (borrowed) return borrowed.draw(language, content, meta);
	if (!started || !retainnotePlugins.get('blocks')) return null;
	for (const block of retainnoteBlocks(retainnotePlugins)) {
		if (block.codeBlock?.answers === false) continue;
		const shown = block.codeBlock?.preview?.(language, content, meta);
		if (shown) return shown;
	}
	return null;
}

/** Whether a plugin draws code blocks in `language` (its fence: ```widget, ```energy); false before they have started. */
export function drawsLanguage(language: string): boolean {
	if (borrowed) return borrowed.supports(language);
	if (!started || !retainnotePlugins.get('blocks')) return false;
	const wanted = language.toLowerCase();
	return retainnoteBlocks(retainnotePlugins).some((block) => Boolean(block.codeBlock?.preview) && block.codeBlock?.answers !== false && [block.fence].flat().some((fence) => String(fence).toLowerCase() === wanted));
}

/**
 * The plugins' blocks watching `root` (an AI's answers) as they watch the editor's page, to draw what their previews
 * left there (a molecule's 3D view, a widget's frame); once they have started. Returns what stops them.
 */
export async function observePluginBlocks(root: HTMLElement): Promise<() => void> {
	if (borrowed) return borrowed.observe(root);
	const stops = (await pluginBlocks()).flatMap((block) => (block.observe ? [block.observe(root)] : []));
	return () => {
		for (const stop of stops) stop();
	};
}

/** The plugin blocks that show files of the article with this extension (their `files`); none before they have started. */
function blocksForFile(extension: string) {
	const blocks = started ? (retainnotePlugins.get('blocks') as typeof retainnotePlugins.blocks | undefined) : undefined;
	const wanted = extension.toLowerCase();
	return blocks ? retainnoteBlocks(retainnotePlugins).filter((candidate) => candidate.files?.extensions.includes(wanted)) : [];
}

/**
 * The plugin block that shows files of the article with this extension (its `files`), and the
 * fence it writes for one (when the extension is one of its fences); null when none does, or
 * before they have started. One that tells its files by what they say (`sniff`) takes the file
 * only when its start (`head`) is given and is its own.
 */
export function blockForFile(extension: string, head?: string): FileBlock | null {
	const wanted = extension.toLowerCase();
	const block = blocksForFile(wanted).find((candidate) => !candidate.files!.sniff || (head !== undefined && candidate.files!.sniff(head)));
	if (!block?.files) return null;
	return { fence: [block.fence].flat().includes(wanted) ? wanted : null, icon: block.files.icon, markdown: block.files.markdown };
}

/** Whether a plugin block would read the start of a file with this extension to tell whether it is its own. */
export function fileHeadWanted(extension: string): boolean {
	return blocksForFile(extension).some((candidate) => candidate.files!.sniff);
}

/** The plugins' commands (`ctx.commands`); null before they have started. */
export function pluginCommands(): Commands | null {
	return started ? ((retainnotePlugins.get('commands') as Commands | undefined) ?? null) : null;
}

/** What the plugins read pictures as (`ctx.recognizers`, 识别); null before they have started. */
export function pluginRecognizers(): Recognizers | null {
	return started ? ((retainnotePlugins.get('recognizers') as Recognizers | undefined) ?? null) : null;
}

/** The plugins' tabs of the right column (`ctx.panels`); null before they have started. */
export function pluginPanels(): Panels | null {
	return started ? ((retainnotePlugins.get('panels') as Panels | undefined) ?? null) : null;
}

/** Once they have started: the commands they put in the slash menu. */
export async function pluginSlashCommands() {
	await ready;
	return pluginCommands()?.list('slash') ?? [];
}
