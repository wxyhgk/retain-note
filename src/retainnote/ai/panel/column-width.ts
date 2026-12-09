/**
 * The width of the conversation's column in AI 问答 (whole, in the middle): as the author dragged its edges, kept in this
 * browser, or the reading width (null). ai-panel.css reads it as `--ai-column-set` on the pane.
 */
// From Kettu: src/renderer/src/stores/thread-width.ts (adapted: a RetainNote store, kept.ts for localStorage; one
// default width, not Kettu's presets).
import { createStore } from '../../common/create-store.ts';
import { SAVE_REST_MS, forget, keep, kept } from '../../common/kept.ts';

const KEY = 'retainnote.ai-column-width';

/** The reading width the column has unless dragged (ai-panel.css's fallback for --ai-column-set). */
export const DEFAULT_WIDTH = 820;
/** The least it is dragged to. */
export const MIN_WIDTH = 480;
/** A key press moves an edge this far, with Shift four times as far. */
export const WIDTH_STEP = 48;

/** A width wanted, within the room there is (a narrow window: all of it). */
export function clampWidth(wanted: number, room: number): number {
	if (!Number.isFinite(room) || room <= 0) return 0;
	return Math.round(Math.min(room, Math.max(Math.min(MIN_WIDTH, room), wanted)));
}

/** The width once an edge was dragged `dx` pixels: the column is in the middle, so the other edge goes as far the other way. */
export function draggedWidth(start: number, room: number, side: 'left' | 'right', dx: number): number {
	return clampWidth(start + 2 * (side === 'right' ? dx : -dx), room);
}

/** What a key on an edge does: Home back to the reading width (null), ← → a step out or in; undefined, not its key. */
export function steppedWidth(width: number, room: number, side: 'left' | 'right', key: string, shift = false): number | null | undefined {
	if (key === 'Home') return null;
	if (key !== 'ArrowLeft' && key !== 'ArrowRight') return undefined;
	const step = (shift ? 4 : 1) * WIDTH_STEP;
	const outward = key === (side === 'right' ? 'ArrowRight' : 'ArrowLeft');
	return clampWidth(width + (outward ? step : -step), room);
}

const valid = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= MIN_WIDTH;

export const columnWidth = createStore<{ width: number | null }>({ width: kept<number | null>(KEY, null, valid) });

let saving: ReturnType<typeof setTimeout> | undefined;
/** The column's width in pixels, or null for the reading width again; kept once the drag has rested a moment. */
export function setColumnWidth(width: number | null): void {
	const next = width !== null && valid(width) ? Math.round(width) : null;
	columnWidth.set({ width: next });
	clearTimeout(saving);
	saving = setTimeout(() => (next === null ? forget(KEY) : keep(KEY, next)), SAVE_REST_MS);
}

/** The width set on `pane` for its CSS to read (none: the reading width). */
export function applyColumnWidth(pane: HTMLElement, width: number | null): void {
	if (width === null) pane.style.removeProperty('--ai-column-set');
	else pane.style.setProperty('--ai-column-set', `${width}px`);
}
