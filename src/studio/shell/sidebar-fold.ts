import { keep, kept, STORED } from '../common/kept';
import { shell } from './shell-state';

/**
 * The left column folded away and slid out again, after ArcMD's (focus.go, view.go; MIT, Copyright (c) 2026 ArcMD
 * contributors; its numbers Cra's, MIT):
 * - ⌘\ folds it (its width going to nothing over 240 ms, what is in it cut off, not laid out again), or back; kept.
 * - A window narrower than 900px folds it by itself; it comes back only once wider than 1140px (so that showing it
 *   never leaves the page narrower than it was), unless shown meanwhile with ⌘\.
 * - Folded, the pointer at the window's left edge (x < 8) slides it out over the card; it goes again 160 ms after the
 *   pointer has left it (not while one of its menus is open, or a page is being dragged from it).
 */

const NARROW = 900;
const UNFOLD = 1140;
const EDGE = 8;
const GRACE = 160;

export function followSidebarFold(root: HTMLElement, sidebar: HTMLElement): { toggle(): void } {
	let hidden = kept<boolean>(STORED.sidebarHidden, false, (value) => typeof value === 'boolean');
	let narrow = window.innerWidth < NARROW;
	/** Shown with ⌘\ while the window is narrow (forgotten once it is no longer). */
	let narrowShown = false;
	let leaving = 0;

	const folded = () => hidden || (narrow && !narrowShown);

	function apply(): void {
		const now = folded();
		root.classList.toggle('sidebar-collapsed', now);
		sidebar.inert = now && !shell.get().sidebarPeek;
		if (!now) peek(false, false);
		if (shell.get().sidebarCollapsed !== now) shell.set({ sidebarCollapsed: now });
	}

	let slid = 0;
	/** Slid out, or back (150 ms; at once when the column is shown in its place). */
	function peek(on: boolean, slide = true): void {
		window.clearTimeout(leaving);
		pending = false;
		if (shell.get().sidebarPeek === on) return;
		window.clearTimeout(slid);
		root.classList.remove('sidebar-peek-leaving');
		root.classList.toggle('sidebar-peek', on);
		if (!on && slide) {
			root.classList.add('sidebar-peek-leaving');
			slid = window.setTimeout(() => root.classList.remove('sidebar-peek-leaving'), 160);
		}
		sidebar.inert = folded() && !on;
		shell.set({ sidebarPeek: on });
	}

	/** What keeps it out though the pointer has gone: a menu of it open, a page dragged from it, a field in it typed in. */
	function held(): boolean {
		return Boolean(
			document.querySelector('[data-slot="dropdown-menu-content"], .context-menu:not([hidden]), .block-menu:not([hidden])') ||
				sidebar.querySelector('.is-dragging-page') ||
				sidebar.contains(document.activeElement) && document.activeElement?.matches('input, textarea, [contenteditable="true"]'),
		);
	}

	/** Whether it is about to go (`leaveSoon`). */
	let pending = false;
	function leaveSoon(): void {
		window.clearTimeout(leaving);
		pending = true;
		leaving = window.setTimeout(function check() {
			if (held()) leaving = window.setTimeout(check, GRACE);
			else peek(false);
		}, GRACE);
	}

	window.addEventListener('resize', () => {
		const width = window.innerWidth;
		const was = narrow;
		if (!narrow && width < NARROW) narrow = true;
		else if (narrow && width >= UNFOLD) narrow = false;
		if (was !== narrow) narrowShown = false;
		apply();
	});

	// The edge, with a mouse (a finger has the bar's button): not in 专注模式, which keeps the card alone.
	document.addEventListener('pointermove', (event) => {
		if (event.pointerType !== 'mouse' || !folded() || shell.get().focus) return;
		if (shell.get().sidebarPeek) {
			// Over it, or still at the edge it came from: it stays; past it, it goes a moment later.
			if (sidebar.contains(event.target as Node) || event.clientX < EDGE) {
				window.clearTimeout(leaving);
				pending = false;
			}
			else if (event.clientX > sidebar.getBoundingClientRect().right && !pending) leaveSoon();
			return;
		}
		if (event.clientX < EDGE && event.buttons === 0) peek(true);
	});
	sidebar.addEventListener('pointerleave', (event) => {
		if (event.pointerType === 'mouse' && shell.get().sidebarPeek) leaveSoon();
	});
	sidebar.addEventListener('pointerenter', () => {
		window.clearTimeout(leaving);
		pending = false;
	});
	// A page chosen in it: the column goes, as it came, for the page to be read.
	sidebar.addEventListener('click', (event) => {
		if (shell.get().sidebarPeek && (event.target as Element).closest?.('.page-row, #favorites button, [data-sidebar-go]')) leaveSoon();
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && shell.get().sidebarPeek && !event.defaultPrevented) peek(false);
	});

	apply();
	return {
		toggle(): void {
			if (narrow) {
				if (folded()) {
					hidden = false;
					narrowShown = true;
				} else narrowShown = false;
			} else hidden = !hidden;
			keep(STORED.sidebarHidden, hidden);
			apply();
		},
	};
}
