// From Ramet: packages/web/src/App.tsx (SIDEBAR_WIDTH_KEY, startSidebarResize, the hover peek over .sidebar-zone, Ctrl/Cmd+\)
// and styles/sidebar.css (AGPL), written anew for the RetainNote's grid of columns (page/retainnote-page.css).
import { forget, keep, kept, STORED } from '../common/kept';
import { columnsMotion } from '../panels/columns-motion';
import { shell as shellState } from './shell-state';
import { clampSidebarWidth } from './sidebar-sizes';

/** The width kept, or null: as the page has it (tokens.css, 220px on a narrower window). */
export function keptSidebarWidth(): number | null {
	const width = kept<unknown>(STORED.sidebarWidth, null);
	return typeof width === 'number' && Number.isFinite(width) ? clampSidebarWidth(width) : null;
}

/** Below this the column is a drawer over the page (page/retainnote-page.css): not dragged, not slid out. */
const NARROW = '(max-width: 720px)';
/** How long the column takes to slide away (as the CSS's sidebar-peek-out). */
const SLIDE_OUT_MS = 160;
/** How long the pointer rests on the bar's button before the folded column slides out: not on the way to a click. */
const REST_MS = 200;

/** Folded or unfolded, by the bar's button or ⌘\; the pointer must leave the edge before the column slides out again. */
let disarm: (() => void) | null = null;
export function toggleSidebar(): void {
	disarm?.();
	shellState.set({ sidebarCollapsed: !shellState.get().sidebarCollapsed });
}

/**
 * The left column's edge: dragged wider or narrower (kept in this browser, double-click back to as it was), and,
 * folded, slid out over the page while the pointer is at the window's left edge, on the bar's button (as Notion's) or
 * over it, gone again once it leaves.
 * The column is folded and unfolded by the bar's button or ⌘\ (`toggleSidebar`).
 */
export function sidebarEdge(root: HTMLElement): void {
	const sidebar = root.querySelector<HTMLElement>('.article-sidebar');
	const resizer = root.querySelector<HTMLElement>('.sidebar-resizer');
	const zone = root.querySelector<HTMLElement>('.sidebar-zone');
	if (!sidebar || !resizer || !zone) return;
	const narrow = window.matchMedia(NARROW);

	/** The width given (null: back to the page's), kept. */
	function place(width: number | null): void {
		if (width === null) {
			root.style.removeProperty('--retainnote-sidebar-width');
			root.classList.remove('sidebar-sized');
		} else {
			root.style.setProperty('--retainnote-sidebar-width', `${width}px`);
			root.classList.add('sidebar-sized');
		}
	}
	function choose(width: number | null): void {
		columnsMotion(root).change(() => place(width));
		if (width === null) forget(STORED.sidebarWidth);
		else keep(STORED.sidebarWidth, width);
	}
	place(keptSidebarWidth());

	resizer.addEventListener('pointerdown', (event) => {
		if (event.button !== 0 || narrow.matches || shellState.get().sidebarCollapsed) return;
		event.preventDefault();
		try {
			resizer.setPointerCapture(event.pointerId);
		} catch {
			// A pointer made up (by a test) cannot be captured: the moves still come to the resizer while over it.
		}
		const startX = event.clientX;
		const startWidth = sidebar.getBoundingClientRect().width;
		const three = getComputedStyle(root).gridTemplateColumns.split(' ').length === 3;
		root.classList.add('is-resizing', 'is-resizing-sidebar');
		// While dragged, what is in the middle keeps its width (shown more or less of, not laid out again: an article's
		// formulas laid out again at each step take half a second each), as the right column's (panels/side-panel.ts).
		const held = [...root.querySelectorAll<HTMLElement>('.editor-scroll, .chat-view')].filter((element) => element.offsetWidth > 0);
		for (const element of held) {
			const width = `${element.offsetWidth}px`;
			const height = `${element.offsetHeight}px`;
			Object.assign(element.style, { width, minWidth: width, maxWidth: width, height, minHeight: height, maxHeight: height, contain: 'strict' });
		}
		let wanted = clampSidebarWidth(startWidth);
		let frame = 0;
		const move = (moveEvent: PointerEvent) => {
			wanted = clampSidebarWidth(startWidth + moveEvent.clientX - startX);
			// The columns themselves, not --retainnote-sidebar-width: a custom property is inherited, and changing it has
			// the style of every element of the page worked out again.
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				root.style.gridTemplateColumns = three ? `${wanted}px minmax(0, 1fr) min(var(--panel), 100vw - ${wanted}px - var(--workspace-min))` : `${wanted}px minmax(0, 1fr)`;
				resizer.style.left = `${wanted - 3}px`;
			});
		};
		const end = () => {
			resizer.removeEventListener('pointermove', move);
			resizer.removeEventListener('pointerup', end);
			resizer.removeEventListener('pointercancel', end);
			cancelAnimationFrame(frame);
			for (const element of held) Object.assign(element.style, { width: '', minWidth: '', maxWidth: '', height: '', minHeight: '', maxHeight: '', contain: '' });
			root.style.gridTemplateColumns = '';
			resizer.style.left = '';
			place(wanted);
			keep(STORED.sidebarWidth, wanted);
			root.classList.remove('is-resizing', 'is-resizing-sidebar');
		};
		resizer.addEventListener('pointermove', move);
		resizer.addEventListener('pointerup', end);
		resizer.addEventListener('pointercancel', end);
	});
	resizer.addEventListener('dblclick', () => choose(null));
	resizer.addEventListener('keydown', (event) => {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		choose(clampSidebarWidth(sidebar.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? -24 : 24)));
	});

	// Folded: slid out over the page while the pointer is at the left edge (.sidebar-zone) or over the column. Asked at
	// each move, not of mouseenter/leave: the column sliding in or away under a pointer that stays still changes what it
	// is over, which enter and leave are not told of (Ramet's reason too). Over the column is where it lies once in, not
	// where it is drawn as it slides (a pointer quicker than the slide would be off it, and it would go away again).
	let peek: 'off' | 'on' | 'out' = 'off';
	let armed = true;
	let timer = 0;
	// Opacity and pointer-events alone leave an invisible chain of tab stops.
	const syncFocus = () => {
		const inert = shellState.get().sidebarCollapsed && peek !== 'on';
		if (sidebar.inert === inert) return;
		if (inert && sidebar.contains(document.activeElement)) root.querySelector<HTMLElement>('#toggle-sidebar')?.focus({ preventScroll: true });
		sidebar.inert = inert;
	};
	syncFocus();
	const show = (next: 'off' | 'on' | 'out') => {
		peek = next;
		// What the fold's fade left on it (columns-motion.ts): the slide's own now.
		if (next === 'on') sidebar.style.opacity = '';
		root.classList.toggle('sidebar-peek', next !== 'off');
		root.classList.toggle('sidebar-peek-out', next === 'out');
		syncFocus();
	};
	const slideOut = () => {
		if (peek !== 'on') return;
		show('out');
		window.clearTimeout(timer);
		timer = window.setTimeout(() => show('off'), SLIDE_OUT_MS);
	};
	let resting = 0;
	disarm = () => {
		armed = false;
		window.clearTimeout(timer);
		window.clearTimeout(resting);
		// About to be unfolded where it is: put away by the change itself (below), so that it is not seen to go and come back.
		if (!(peek === 'on' && shellState.get().sidebarCollapsed)) show('off');
	};
	/** What keeps it out though the pointer has left it: a menu it opened, a name being typed in it. */
	const held = () => {
		const typing = document.activeElement;
		return Boolean(document.querySelector('[data-radix-popper-content-wrapper] [role="menu"]')) || (typing instanceof HTMLElement && sidebar.contains(typing) && typing.matches('input, textarea'));
	};
	/** Whether a point is where the column lies when out (its box, not moved by the slide's transform). */
	const onColumn = (x: number, y: number) => x >= sidebar.offsetLeft && x < sidebar.offsetLeft + sidebar.offsetWidth && y >= sidebar.offsetTop && y < sidebar.offsetTop + sidebar.offsetHeight;
	/** Between the bar's button and the column under it, on the way from one to the other. */
	const onTheWay = (x: number, y: number) => y < sidebar.offsetTop && x < sidebar.offsetLeft + sidebar.offsetWidth;
	window.addEventListener('mousemove', (event) => {
		if (!shellState.get().sidebarCollapsed || narrow.matches) return;
		const onButton = root.querySelector('#toggle-sidebar:hover') !== null;
		if (!onButton) window.clearTimeout(resting);
		const over = onButton || zone.matches(':hover') || (peek === 'on' && (onColumn(event.clientX, event.clientY) || onTheWay(event.clientX, event.clientY)));
		if (!over) {
			armed = true;
			if (!held()) slideOut();
			return;
		}
		if (!armed || peek === 'on') return;
		const out = () => {
			window.clearTimeout(timer);
			if (armed && peek !== 'on' && shellState.get().sidebarCollapsed) show('on');
		};
		window.clearTimeout(resting);
		if (onButton) resting = window.setTimeout(out, REST_MS);
		else out();
	});
	// Out of the window: away.
	document.documentElement.addEventListener('mouseleave', () => {
		window.clearTimeout(resting);
		if (!held()) slideOut();
	});
	// Unfolded (or folded) another way: not out over the page.
	shellState.subscribe(() => {
		if (!shellState.get().sidebarCollapsed && peek !== 'off') {
			window.clearTimeout(timer);
			show('off');
		}
		syncFocus();
	});
}
