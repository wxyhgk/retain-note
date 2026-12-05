import { isSwipeLeft } from '../common/touch-gestures';
import { shell as shellState } from './shell-state';

/**
 * The left column on a narrow window (a phone; page/retainnote-page.css makes it a drawer over the page below 720px):
 * put away again by a tap on the page beside it (a shade over the page), by a swipe to the left on it, and once a page
 * of it is opened (the page is what was wanted).
 */

/** Below this the column is a drawer (as retainnote-page.css and sidebar-edge.ts have it). */
const NARROW = '(max-width: 720px)';

export function narrowDrawer(root: HTMLElement): void {
	const sidebar = root.querySelector<HTMLElement>('.article-sidebar');
	if (!sidebar) return;
	const narrow = window.matchMedia(NARROW);
	const open = () => narrow.matches && !shellState.get().sidebarCollapsed;
	const putAway = () => {
		if (open()) shellState.set({ sidebarCollapsed: true });
	};

	// The shade over the page while it is out (shown by the CSS only on a narrow window).
	const shade = document.createElement('div');
	shade.className = 'sidebar-shade';
	shade.setAttribute('aria-hidden', 'true');
	shade.addEventListener('click', putAway);
	root.append(shade);

	let swipe: { id: number; x: number; y: number } | null = null;
	sidebar.addEventListener('pointerdown', (event) => {
		swipe = open() && event.pointerType !== 'mouse' ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
	});
	const end = (event: PointerEvent) => {
		const from = swipe;
		swipe = null;
		if (from && from.id === event.pointerId && isSwipeLeft(from, { x: event.clientX, y: event.clientY })) putAway();
	};
	sidebar.addEventListener('pointerup', end);
	sidebar.addEventListener('pointercancel', () => (swipe = null));

	// A page of the tree opened (its row, not its buttons): the drawer goes.
	sidebar.addEventListener('click', (event) => {
		const target = event.target instanceof Element ? event.target : null;
		if (!target || !open()) return;
		// Its row (.page-row), not ＋, ⋯ or the triangle; not ⌘/⇧-clicked (chosen, not opened).
		const row = target.closest('.page-item > .page-row');
		if (row && !(event instanceof MouseEvent && (event.metaKey || event.ctrlKey || event.shiftKey))) window.setTimeout(putAway, 0);
	});
}
