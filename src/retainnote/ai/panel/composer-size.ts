/**
 * The input's height: as it was dragged by the grip on the box's top edge (kept in this browser, every conversation the
 * same), or automatic (null: two lines, growing with the text up to a cap); and 展开 (most of the panel, for a long
 * piece), which goes over a dragged height while it is on and leaves it as it was when it is off again.
 */
// From Kettu: src/renderer/src/stores/composer-height.ts and features/session/composer/box-height.ts (adapted: a
// RetainNote store, kept.ts for localStorage; the expand toggle added).
import { createStore } from '../../common/create-store.ts';
import { SAVE_REST_MS, forget, keep, kept } from '../../common/kept.ts';

const KEY = 'retainnote.ai-composer-height';

/** The most a dragged input takes of the window's height. */
export const MAX_HEIGHT_SHARE = 0.7;
/** A key press moves the edge this far, with Shift four times as far. */
export const HEIGHT_STEP = 24;
// A press on the grip moves the pointer a pixel or two; a drag starts past this.
const DRAG_SLOP = 3;

export type HeightBounds = {
	/** The input's automatic height at rest (empty). */
	least: number;
	most: number;
};

/**
 * The height for a wanted one: null (automatic) at or under the resting height, as an input fixed there would look
 * automatic but never grow with the text; else the wanted one, no more than `most`.
 */
export function fixedHeight(wanted: number, { least, most }: HeightBounds): number | null {
	return wanted <= least ? null : Math.round(Math.min(most, wanted));
}

/** The height once the pointer has moved `up` pixels from where it pressed; undefined, only a press so far. */
export function draggedHeight(start: HeightBounds & { height: number }, up: number): number | null | undefined {
	return Math.abs(up) < DRAG_SLOP ? undefined : fixedHeight(start.height + up, start);
}

/** What a key on the grip does: Home back to automatic (null), ↑ ↓ a step; undefined, not its key. */
export function steppedHeight(from: HeightBounds & { height: number }, key: string, shift = false): number | null | undefined {
	if (key === 'Home') return null;
	if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
	const step = (shift ? 4 : 1) * HEIGHT_STEP;
	return fixedHeight(from.height + (key === 'ArrowUp' ? step : -step), from);
}

const valid = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;

export const composerSize = createStore<{ height: number | null; expanded: boolean }>({ height: kept<number | null>(KEY, null, valid), expanded: false });

let saving: ReturnType<typeof setTimeout> | undefined;
/** The input's height in pixels, or null for automatic again; kept once the drag has rested a moment. */
export function setComposerHeight(height: number | null): void {
	const next = height !== null && valid(height) ? Math.round(height) : null;
	composerSize.set({ height: next });
	clearTimeout(saving);
	saving = setTimeout(() => (next === null ? forget(KEY) : keep(KEY, next)), SAVE_REST_MS);
}

export function setComposerExpanded(expanded: boolean): void {
	composerSize.set({ expanded });
}
