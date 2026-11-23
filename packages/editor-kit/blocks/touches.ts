import { Plugin, PluginKey } from '@milkdown/prose/state';
import { AttrStep } from '@milkdown/prose/transform';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

/**
 * Small touches of motion in the editor, after ArcMD (MIT, Copyright (c) 2026 ArcMD contributors;
 * `internal/editor/view.go`, `table.go`): its behaviour and numbers, written again for the DOM.
 *
 * - A task checked springs (200 ms, `1 + 0.14·sin(πu)·e^(−1.6u)`) and its tick is drawn in from the left (all of it by
 *   u ≈ 0.69, `min(1, 1.45u)`). The motion is CSS (blocks.css); this only says which item was just checked.
 * - A divider between two columns (a table's, a column layout's) dragged to within 6 px of where both would be as wide
 *   snaps there; each side keeps 48 px at least (`clampedResizeDelta`). A small pill over it says how the two share
 *   the width, `50% · 50%`.
 *
 * Nothing moves under `prefers-reduced-motion: reduce` (the CSS).
 */

/** How near (px) to equal widths a divider snaps to them. */
export const SNAP_PX = 6;
/** The narrowest a column is made by dragging a divider beside it. */
export const NARROWEST_COLUMN_PX = 48;

/**
 * A divider between columns `a` and `b` wide (px), dragged `delta` px: how far it goes, and whether it snapped to
 * where both are as wide. `moved` says the pointer has gone some way: two columns already equal do not snap at the
 * press itself (ArcMD's `movedFar`). Each keeps `least` px.
 */
export function snapSplit(a: number, b: number, delta: number, moved: boolean, least = NARROWEST_COLUMN_PX): { delta: number; snapped: boolean } {
	const lo = least - a;
	const hi = b - least;
	const equal = (b - a) / 2;
	if (equal >= lo && equal <= hi && Math.abs(delta - equal) <= SNAP_PX && (Math.abs(equal) > 1 || moved)) return { delta: equal, snapped: true };
	return { delta: Math.max(lo, Math.min(delta, hi)), snapped: false };
}

/**
 * A column `width` wide dragged alone (a table's: the others stay as they are) to near `other`'s width, the column
 * across the divider: `other` when within SNAP_PX of it.
 */
export function snapWidth(width: number, other: number, start: number, moved: boolean, least = NARROWEST_COLUMN_PX): { width: number; snapped: boolean } {
	const clamped = Math.max(least, width);
	if (other >= least && Math.abs(clamped - other) <= SNAP_PX && (start !== other || moved)) return { width: other, snapped: true };
	return { width: clamped, snapped: false };
}

/** What the pill says of two widths side by side: `50% · 50%`. */
export function splitLabel(left: number, right: number): string {
	const total = Math.max(1, left + right);
	const share = Math.round((left * 100) / total);
	return `${share}% · ${100 - share}%`;
}

let pill: HTMLElement | null = null;

/**
 * The pill over a divider being dragged, at its `x` and just above `top` (the block's top, in the window), saying
 * how the two columns share the width; marked when it snapped.
 */
export function showSplitPill(x: number, top: number, left: number, right: number, snapped: boolean): void {
	if (!pill) {
		pill = document.createElement('div');
		pill.className = 'split-pill';
		pill.setAttribute('aria-hidden', 'true');
	}
	if (!pill.isConnected) document.body.append(pill);
	pill.textContent = splitLabel(left, right);
	pill.toggleAttribute('data-snapped', snapped);
	pill.style.left = `${Math.round(x)}px`;
	pill.style.top = `${Math.round(Math.max(4, top - 30))}px`;
}

export function hideSplitPill(): void {
	pill?.remove();
}

const springKey = new PluginKey<number[]>('task-check-spring');

/** How long the spring lasts (ms), and a little more for the class to be taken off after it. */
const SPRING_MS = 200;

/**
 * A task item checked by a click on its box (an `AttrStep` setting `checked`), marked `is-checking` for as long as
 * its spring lasts (blocks.css draws it). Checked by any other way (typed `[x]`, the article opened) it does not move.
 */
export const taskCheckSpring = $prose(
	() =>
		new Plugin<number[]>({
			key: springKey,
			state: {
				init: () => [],
				apply(tr) {
					const checked: number[] = [];
					tr.steps.forEach((step, index) => {
						if (step instanceof AttrStep && step.attr === 'checked' && step.value === true) checked.push(tr.mapping.slice(index + 1).map(step.pos));
					});
					return checked;
				},
			},
			view: () => ({
				update(view: EditorView, previous) {
					const checked = springKey.getState(view.state) ?? [];
					if (!checked.length || springKey.getState(previous) === checked) return;
					for (const pos of checked) {
						const dom = view.nodeDOM(pos);
						if (!(dom instanceof HTMLElement)) continue;
						dom.classList.remove('is-checking');
						// Read once, so that the class put back starts the animation again (a box clicked twice quickly).
						void dom.offsetWidth;
						dom.classList.add('is-checking');
						window.setTimeout(() => dom.classList.remove('is-checking'), SPRING_MS + 60);
					}
				},
			}),
		}),
);

/**
 * A table's column dragged at its edge (the Milkdown fork's `.column-width-handle`: that column made wider or
 * narrower, the others kept) snaps to the width of the column across the edge when within SNAP_PX of it, and shows
 * the pill. The fork's drag is left as it is: a move that snaps is given to it as a move to exactly there (the
 * pointer's own move stopped), so the width it keeps is the snapped one.
 */
export const tableColumnSnap = $prose(
	() =>
		new Plugin({
			view(view) {
				let drag: { handle: HTMLElement; table: HTMLElement; from: number; column: number; other: number; start: number[] } | null = null;
				let frame = 0;

				const onMove = (event: PointerEvent) => {
					if (!drag || !event.isTrusted) return;
					const { handle, table, from, column, other, start } = drag;
					const moved = Math.abs(event.clientX - from) > 4;
					const { width, snapped } = snapWidth(start[column]! + event.clientX - from, start[other]!, start[column]!, moved);
					if (snapped && width !== start[column]! + event.clientX - from) {
						event.stopImmediatePropagation();
						handle.dispatchEvent(new PointerEvent('pointermove', { clientX: from + width - start[column]!, clientY: event.clientY, pointerId: event.pointerId, bubbles: true }));
					}
					handle.toggleAttribute('data-snapped', snapped);
					cancelAnimationFrame(frame);
					frame = requestAnimationFrame(() => {
						if (!drag) return;
						const at = handle.getBoundingClientRect();
						const [left, right] = other > column ? [width, start[other]!] : [start[other]!, width];
						showSplitPill(at.left + at.width / 2, table.getBoundingClientRect().top, left, right, snapped);
					});
				};
				const onUp = () => {
					cancelAnimationFrame(frame);
					drag?.handle.removeAttribute('data-snapped');
					drag = null;
					hideSplitPill();
					window.removeEventListener('pointermove', onMove, true);
					window.removeEventListener('pointerup', onUp, true);
					window.removeEventListener('pointercancel', onUp, true);
				};
				const onDown = (event: PointerEvent) => {
					const handle = (event.target as Element | null)?.closest?.<HTMLElement>('.column-width-handle');
					if (!handle || event.button !== 0 || !view.editable || !view.dom.contains(handle)) return;
					// The table itself (its rows' body, the fork's contentDOM), not the copy it drags rows and columns with.
					const body = handle.closest('.milkdown-table-block')?.querySelector<HTMLElement>('[data-content-dom]');
					const table = body?.parentElement;
					const header = body?.firstElementChild;
					if (!table || !header) return;
					const cells = [...header.children].filter((cell): cell is HTMLElement => cell instanceof HTMLElement);
					if (cells.length < 2) return;
					// As the fork measures them, and its column: the one whose right edge the handle is at.
					const start = cells.map((cell) => Math.round(cell.getBoundingClientRect().width));
					const box = handle.getBoundingClientRect();
					const middle = box.left + box.width / 2;
					let column = 0;
					cells.forEach((cell, index) => {
						if (Math.abs(cell.getBoundingClientRect().right - middle) < Math.abs(cells[column]!.getBoundingClientRect().right - middle)) column = index;
					});
					const other = column + 1 < cells.length ? column + 1 : column - 1;
					drag = { handle, table, from: event.clientX, column, other, start };
					window.addEventListener('pointermove', onMove, true);
					window.addEventListener('pointerup', onUp, true);
					window.addEventListener('pointercancel', onUp, true);
				};
				// On the window, first: the editor's own (the margin's box-select) may keep a press from going further in.
				window.addEventListener('pointerdown', onDown, true);
				return {
					destroy() {
						onUp();
						window.removeEventListener('pointerdown', onDown, true);
					},
				};
			},
		}),
);

/** The touches of the editor (tasks springing, tables' columns snapping); columns-block.ts snaps its own. */
export function touchPlugins() {
	return [taskCheckSpring, tableColumnSnap];
}
