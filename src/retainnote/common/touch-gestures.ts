/**
 * What a finger's moves on a touch screen are taken for (editor/touch-handles.ts, shell/narrow-drawer.ts).
 *
 * From Ramet: packages/web/src/editor/block-touch.ts (LONG_PRESS_MS, MOVE_CANCEL_PX).
 */

type Point = { x: number; y: number };

/** How long a finger is held on a block's handle before the block is picked up. */
export const LONG_PRESS_MS = 450;
/** Moved further than this before then: scrolling, or a slip, not a press. */
export const MOVE_CANCEL_PX = 12;
/** A swipe: this far to the side, and more to the side than up or down. */
export const SWIPE_PX = 48;

/** Whether a press held at `from` and now at `to` has moved too far to be a press. */
export function movedTooFar(from: Point, to: Point): boolean {
	return Math.hypot(to.x - from.x, to.y - from.y) > MOVE_CANCEL_PX;
}

/** Whether a finger's move from `from` to `to` is a swipe to the left. */
export function isSwipeLeft(from: Point, to: Point): boolean {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	return dx <= -SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5;
}
