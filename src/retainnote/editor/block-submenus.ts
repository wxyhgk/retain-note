import type { MilkdownPlugin } from '@milkdown/ctx';
import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import type { Ctx } from '@milkdown/kit/ctx';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

/**
 * The block menu's 转换成 › and 颜色 ›, as Notion's: a list beside the item, opened as it is pointed at (or tapped, or
 * with → or ↩), the menu staying where it is. The menu is the Milkdown fork's, one flat list that has the keys while it
 * is open; the lists are put in its box from here, and their keys and presses heard before the menu's own.
 */
export type SubmenuEntry = {
	key: string;
	label: string;
	/** Markup (an icon's), before its words. */
	icon?: string;
	current?: boolean;
	danger?: boolean;
	hint?: string;
	run(view: EditorView): void;
};
export type SubmenuGroup = { label: string; entries: SubmenuEntry[] };

/** How long the pointer may be off both the item and its list (going from one to the other, across the corner). */
const GRACE = 220;

export type BlockSubmenus = {
	/** The lists of the menu being built, by the key of the item each is beside. */
	set(lists: Record<string, SubmenuGroup[]>): void;
	plugin: MilkdownPlugin;
};

/** An editor's lists: `set` as its block menu is built, `plugin` among its plugins. */
export function blockSubmenus(): BlockSubmenus {
	let lists: Record<string, SubmenuGroup[]> = {};
	let marked = () => {};
	return {
		set(next) {
			lists = next;
			// Once the fork has drawn the menu.
			requestAnimationFrame(() => marked());
		},
		plugin: $prose(
			(ctx) =>
				new Plugin({
					key: new PluginKey('retainnote-block-submenus'),
					view: (view) => {
						const side = new Submenu(ctx, view, () => lists);
						marked = side.mark;
						return { destroy: side.destroy };
					},
				}),
		),
	};
}

class Submenu {
	readonly #ctx: Ctx;
	readonly #view: EditorView;
	readonly #lists: () => Record<string, SubmenuGroup[]>;
	readonly #root: HTMLElement | null;
	/** The list open, beside which item, and whether the keys are in it (opened with them), at which entry. */
	#open: { box: HTMLElement; owner: HTMLElement; entries: SubmenuEntry[]; items: HTMLElement[]; at: number } | null = null;
	#closing = 0;
	readonly #watch: MutationObserver;

	constructor(ctx: Ctx, view: EditorView, lists: () => Record<string, SubmenuGroup[]>) {
		this.#ctx = ctx;
		this.#view = view;
		this.#lists = lists;
		this.#root = view.dom.parentElement;
		this.#watch = new MutationObserver(() => {
			if (!this.#menu()) this.close();
		});
		this.#root?.addEventListener('pointerover', this.#over);
		window.addEventListener('keydown', this.#key, true);
		window.addEventListener('pointerup', this.#up, true);
	}

	destroy = (): void => {
		this.close();
		this.#root?.removeEventListener('pointerover', this.#over);
		window.removeEventListener('keydown', this.#key, true);
		window.removeEventListener('pointerup', this.#up, true);
	};

	/** The block menu, while it is shown. */
	#menu(): HTMLElement | null {
		return this.#root?.querySelector<HTMLElement>(':scope > .milkdown-block-menu[data-show="true"]') ?? null;
	}

	/** The menu's item `target` is in, when a list opens beside it. */
	#owner(target: EventTarget | null): HTMLElement | null {
		const item = target instanceof Element ? target.closest<HTMLElement>('.menu-groups li[data-key]') : null;
		return item && this.#menu()?.contains(item) && this.#lists()[item.dataset.key!]?.length ? item : null;
	}

	/** Its items that open a list say so. */
	mark = (): void => {
		for (const item of this.#menu()?.querySelectorAll<HTMLElement>('.menu-groups li[data-key]') ?? []) {
			if (this.#lists()[item.dataset.key!]?.length) {
				item.setAttribute('aria-haspopup', 'menu');
				item.setAttribute('aria-expanded', String(this.#open?.owner === item));
			} else {
				item.removeAttribute('aria-haspopup');
				item.removeAttribute('aria-expanded');
			}
		}
	};

	#show(owner: HTMLElement, keys: boolean): void {
		window.clearTimeout(this.#closing);
		this.#closing = 0;
		if (this.#open?.owner !== owner) {
			this.close();
			const menu = this.#menu();
			if (!menu) return;
			const box = document.createElement('div');
			box.className = 'block-submenu';
			box.setAttribute('role', 'menu');
			box.setAttribute('aria-label', owner.querySelector('span:not(.milkdown-icon)')?.textContent ?? '');
			const entries: SubmenuEntry[] = [];
			const items: HTMLElement[] = [];
			for (const group of this.#lists()[owner.dataset.key!]!) {
				const part = document.createElement('div');
				part.className = 'block-submenu-group';
				part.setAttribute('role', 'group');
				if (group.label) {
					part.setAttribute('aria-label', group.label);
					part.append(Object.assign(document.createElement('h6'), { textContent: group.label }));
				}
				for (const entry of group.entries) {
					const at = entries.push(entry) - 1;
					const item = itemOf(entry, at);
					item.addEventListener('pointerenter', () => this.#point(at));
					// The left button's (or a finger's) let go on it, as the menu's own items are taken.
					item.addEventListener('pointerup', (event) => {
						if (event.button === 0) this.#run(at);
					});
					items.push(item);
					part.append(item);
				}
				box.append(part);
			}
			box.addEventListener('pointerdown', (event) => event.preventDefault());
			menu.append(box);
			this.#open = { box, owner, entries, items, at: -1 };
			this.#watch.observe(menu, { attributes: true, attributeFilter: ['data-show'] });
			menu.classList.add('has-submenu');
			this.mark();
			place(box, owner);
		}
		if (keys) this.#point(Math.max(0, this.#open!.entries.findIndex((entry) => entry.current)));
	}

	close = (): void => {
		window.clearTimeout(this.#closing);
		this.#closing = 0;
		const open = this.#open;
		if (!open) return;
		this.#open = null;
		this.#watch.disconnect();
		open.box.parentElement?.classList.remove('has-submenu');
		open.box.parentElement?.removeAttribute('aria-activedescendant');
		open.box.remove();
		open.owner.setAttribute('aria-expanded', 'false');
	};

	#point(at: number): void {
		const open = this.#open;
		if (!open) return;
		open.items[open.at]?.classList.remove('hover');
		open.at = at;
		const item = open.items[at];
		if (!item) return;
		item.classList.add('hover');
		// Only the list scrolled, not the page (which would close the menu).
		const box = open.box.getBoundingClientRect();
		const row = item.getBoundingClientRect();
		if (at === 0) open.box.scrollTop = 0;
		else if (row.top < box.top + 4) open.box.scrollTop -= box.top + 4 - row.top;
		else if (row.bottom > box.bottom - 4) open.box.scrollTop += row.bottom - box.bottom + 4;
		open.box.parentElement?.setAttribute('aria-activedescendant', item.id);
	}

	#run(at: number): void {
		const entry = this.#open?.entries[at];
		if (!entry) return;
		this.close();
		this.#ctx.get(blockMenuAPI.key).hide();
		entry.run(this.#view);
	}

	#over = (event: PointerEvent): void => {
		// A finger goes over nothing: it taps (#up).
		if (event.pointerType === 'touch' || !this.#menu()) return;
		const owner = this.#owner(event.target);
		if (owner) return this.#show(owner, false);
		if (!this.#open) return;
		if (event.target instanceof Node && this.#open.box.contains(event.target)) {
			window.clearTimeout(this.#closing);
			this.#closing = 0;
		} else if (!this.#closing) this.#closing = window.setTimeout(this.close, GRACE);
	};

	#up = (event: PointerEvent): void => {
		const menu = this.#menu();
		if (!menu || !(event.target instanceof Node) || !menu.contains(event.target)) return;
		const owner = this.#owner(event.target);
		// The right button let go as the menu opens under it takes nothing; an item with a list opens it, no more.
		if (event.button === 0 && !owner) return;
		event.stopPropagation();
		if (event.button === 0 && owner) this.#show(owner, false);
	};

	#key = (event: KeyboardEvent): void => {
		const menu = this.#menu();
		if (!menu || event.isComposing) return;
		const open = this.#open;
		const inside = open !== null && open.at >= 0;
		const take = () => {
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		if (!inside) {
			const owner = this.#owner(menu.querySelector('.menu-groups li.hover'));
			if (owner && (event.key === 'ArrowRight' || event.key === 'Enter')) {
				take();
				this.#show(owner, true);
			} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') this.close();
			return;
		}
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		take();
		const last = open.entries.length - 1;
		if (event.key === 'ArrowDown') this.#point(Math.min(last, open.at + 1));
		else if (event.key === 'ArrowUp') this.#point(Math.max(0, open.at - 1));
		else if (event.key === 'Home') this.#point(0);
		else if (event.key === 'End') this.#point(last);
		else if (event.key === 'Enter') this.#run(open.at);
		else if (event.key === 'ArrowLeft' || event.key === 'Escape') this.close();
	};
}

function itemOf(entry: SubmenuEntry, at: number): HTMLElement {
	const item = document.createElement('div');
	item.className = `block-submenu-item${entry.current ? ' current' : ''}${entry.danger ? ' danger' : ''}`;
	item.id = `block-submenu-${at}`;
	item.dataset.key = entry.key;
	item.setAttribute('role', entry.current === undefined ? 'menuitem' : 'menuitemradio');
	if (entry.current !== undefined) item.setAttribute('aria-checked', String(entry.current));
	const icon = document.createElement('span');
	icon.className = 'block-submenu-icon';
	icon.innerHTML = entry.icon ?? '';
	const label = Object.assign(document.createElement('span'), { className: 'block-submenu-label', textContent: entry.label });
	item.append(icon, label);
	if (entry.hint) item.append(Object.assign(document.createElement('kbd'), { className: 'hint', textContent: entry.hint }));
	return item;
}

/** What is seen of the editor round `element`: the window, less the boxes that scroll or clip it. */
function seen(element: HTMLElement): { top: number; left: number; right: number; bottom: number } {
	const bounds = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
	for (let box = element.parentElement; box; box = box.parentElement) {
		const style = getComputedStyle(box);
		if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
		const rect = box.getBoundingClientRect();
		bounds.top = Math.max(bounds.top, rect.top);
		bounds.left = Math.max(bounds.left, rect.left);
		bounds.right = Math.min(bounds.right, rect.right);
		bounds.bottom = Math.min(bounds.bottom, rect.bottom);
	}
	return bounds;
}

/** Beside the menu, level with its item: to the right, else to the left, else (a phone) over the menu's far end. */
function place(box: HTMLElement, owner: HTMLElement): void {
	const menu = box.parentElement!;
	const bounds = seen(menu);
	const edge = menu.getBoundingClientRect();
	const row = owner.getBoundingClientRect();
	box.style.maxHeight = `${Math.max(120, bounds.bottom - bounds.top - 16)}px`;
	Object.assign(box.style, { left: '0px', top: '0px' });
	const origin = box.getBoundingClientRect();
	let left = edge.right - 2;
	if (left + origin.width > bounds.right - 8) left = edge.left - origin.width + 2 >= bounds.left + 8 ? edge.left - origin.width + 2 : bounds.right - origin.width - 8;
	const top = Math.max(bounds.top + 8, Math.min(row.top - 4, bounds.bottom - origin.height - 8));
	box.style.left = `${left - origin.left}px`;
	box.style.top = `${top - origin.top}px`;
}
