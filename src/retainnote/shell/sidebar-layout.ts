import { t } from '@blog/i18n/index.mjs';
import { createStore } from '../common/store';
import { onPref, prefValue, setPref } from '../common/shared-prefs';

/**
 * Which of the functions the author pinned as rows under the two tabs of the left column (全部页面, 资料库, 小程序,
 * 待看, the plugins' commands), and in what order: their choice, following them from device to device
 * (common/shared-prefs.ts; kept in this browser too, `retainnote.sidebar.layout`). Nothing is pinned at first, as
 * Notion's column is; what is not pinned is in the ⊞ menu at the foot, and in ⌘K.
 */

/** The RetainNote's own functions, in the order the menu lists them. */
export const FUNCTIONS = ['table', 'drive', 'apps', 'review'] as const;
export type FunctionKey = (typeof FUNCTIONS)[number];

/** What each is called (the plugins' commands: their own labels, `sidebarPlugins`). */
export const FUNCTION_NAMES: Record<FunctionKey, () => string> = {
	table: () => t('全部页面'),
	drive: () => t('资料库'),
	apps: () => t('小程序'),
	review: () => t('待看'),
};

export type SidebarLayout = { pinned: string[] };

/** A layout as kept, or none (what an older RetainNote kept, or the author changed by hand, read as far as it goes). */
function layoutOf(stored: unknown): SidebarLayout {
	const value = typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
	const pinned = Array.isArray(value.pinned) ? value.pinned.filter((entry): entry is string => typeof entry === 'string') : [];
	return { pinned: [...new Set(pinned)] };
}

export const sidebarLayout = createStore<SidebarLayout>(layoutOf(prefValue<unknown>('sidebarLayout', {})));
// Changed on another device of the author's.
onPref('sidebarLayout', (value) => sidebarLayout.set(layoutOf(value)));

/** A plugin's command shown in the left column (`places: ['sidebar']`): plugin-ui.ts tells, with how to run it. */
export type SidebarPlugin = { key: string; label: string; icon?: string; run(): void };

/** The plugins' commands in the left column now, by the key they take here. */
export const sidebarPlugins = createStore<{ list: SidebarPlugin[] }>({ list: [] });

export const pluginKey = (id: string): string => `plugin:${id}`;

/** Every function there is now, the RetainNote's then the plugins'. */
export function allKeys(plugins: string[] = sidebarPlugins.get().list.map((entry) => entry.key)): string[] {
	return [...FUNCTIONS, ...plugins];
}

/** The ones pinned and still there, in the author's order. */
export function pinnedKeys(layout: SidebarLayout = sidebarLayout.get(), plugins?: string[]): string[] {
	const all = allKeys(plugins);
	return layout.pinned.filter((key) => all.includes(key));
}

export function isPinned(key: string, layout: SidebarLayout = sidebarLayout.get()): boolean {
	return layout.pinned.includes(key);
}

function change(next: SidebarLayout): void {
	sidebarLayout.set(next);
	setPref('sidebarLayout', next);
}

/** Pinned (at the end), or taken off the column. */
export function setPinned(key: string, pinned: boolean): void {
	const rest = sidebarLayout.get().pinned.filter((entry) => entry !== key);
	change({ pinned: pinned ? [...rest, key] : rest });
}

/** A pinned `key` moved up (−1) or down (+1) one place among the pinned. */
export function moveFunction(key: string, step: -1 | 1): void {
	const keys = [...sidebarLayout.get().pinned];
	const from = keys.indexOf(key);
	const to = from + step;
	if (from < 0 || to < 0 || to >= keys.length) return;
	[keys[from], keys[to]] = [keys[to]!, keys[from]!];
	change({ pinned: keys });
}

/** 恢复默认: nothing pinned. */
export function resetLayout(): void {
	change({ pinned: [] });
}

/**
 * Whether 自定义侧栏 is open (shell/dialogs/SidebarCustomDialog.tsx): a store of its own, not one of the dialogs
 * asked for by `openDialog`, which the left column, drawn by the server too, cannot load.
 */
export const customizing = createStore<{ open: boolean }>({ open: false });

export const openCustom = (): void => customizing.set({ open: true });
