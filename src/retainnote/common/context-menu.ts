import type { LucideIcon } from '../icons/index.ts';

import { createStore } from './store.ts';

/** An item's mark before it, as Notion's menus have: a lucide icon, or a plugin's SVG or character. */
export type MenuIcon = LucideIcon | string;

/** What an item shows: its name, its mark, and at its end its key or what it is set to now (`hint`). */
type MenuLook = { label: string; hint?: string; icon?: MenuIcon; disabled?: boolean };

/**
 * Something done. `checked`: one of a choice, ticked at its end when it is the one. `on`: a switch at its end; taking
 * it leaves the menu open, and `on` is asked again after (once the promise `action` gives is over, too). `danger`: red
 * once it is the chosen one.
 */
export type MenuAction = MenuLook & { action: () => unknown; danger?: boolean; checked?: boolean; on?: () => boolean };

/**
 * A menu of its own beside it (a moment's hover, a click, →; ← goes back). Given as a function, its items are made as it
 * opens; those of a list are found by the search field too.
 */
export type MenuBranch = MenuLook & { items: readonly MenuItem[] | (() => readonly MenuItem[]) };

export type MenuItem =
	| MenuAction
	| MenuBranch
	/** A small gray title over the items after it. */
	| { heading: string }
	/** Gray words at the menu's foot (when the page was last edited); not an item. Each entry of a list is a line. */
	| { note: string | readonly string[] }
	| 'separator';

export type MenuOptions = {
	/** A field over it to find an item by name (a long menu has one anyway); false: never. */
	search?: boolean;
};

export const isAction = (item: MenuItem): item is MenuAction => typeof item === 'object' && 'action' in item;
export const isBranch = (item: MenuItem): item is MenuBranch => typeof item === 'object' && 'items' in item;

/** What can be taken in a menu, those of its branches among them (each with its branch's name at its end, having no hint). */
export function menuActions(items: readonly MenuItem[], branch = ''): MenuAction[] {
	return items.flatMap((item) => {
		if (isAction(item)) return item.disabled ? [] : [branch && !item.hint ? { ...item, hint: branch } : item];
		return isBranch(item) && !item.disabled && typeof item.items !== 'function' ? menuActions(item.items, item.label) : [];
	});
}

/** Groups of items with a line between each two; those empty (nothing in them applies here) left out. */
export function menuGroups(...groups: ReadonlyArray<ReadonlyArray<MenuItem | false | null | undefined>>): MenuItem[] {
	const filled = groups.map((group) => group.filter((item): item is MenuItem => Boolean(item))).filter((group) => group.length);
	return filled.flatMap((group, at) => (at ? ['separator' as const, ...group] : group));
}

/** The menu open (shell/ContextMenu.tsx draws it): its items, where, and what had the keys before it. */
export type MenuAsk = { round: number; items: readonly MenuItem[]; at: { x: number; y: number }; anchor: HTMLElement | null; returnFocus: HTMLElement | null; options: MenuOptions };

export const contextMenu = createStore<{ ask: MenuAsk | null }>({ ask: null });
let round = 0;

/**
 * A menu at the pointer (or under an element, from the keyboard). It takes focus, moves with the arrow keys, and closes
 * on Escape (giving the keys back to where they were), a click elsewhere, a scroll or a blur; one at a time.
 */
export function showContextMenu(items: readonly MenuItem[], at: { x: number; y: number } | HTMLElement, options: MenuOptions = {}): void {
	const point = at instanceof HTMLElement ? (() => {
		const rect = at.getBoundingClientRect();
		return { x: rect.left + 24, y: rect.bottom };
	})() : at;
	const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	contextMenu.set({ ask: { round: ++round, items, at: point, anchor: at instanceof HTMLElement ? at : null, returnFocus, options } });
}
