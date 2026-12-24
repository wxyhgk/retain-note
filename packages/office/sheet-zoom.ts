// Spreadsheet zoom behaviour inspired by Kettu src/shared/sheet-zoom.ts.
// Work in grid coordinates so hidden columns and rounding don't accumulate errors far down a sheet.
import { indexAt, sizeOf, startOf, type Axis } from './sheet-layout.ts';

export const MIN_ZOOM = 0.7;
export const MAX_ZOOM = 1.6;
export type SheetLayout = { rows: Axis; cols: Axis; headHeight: number; headWidth: number };
export type ZoomAnchor = { x: number; y: number };

const clamp = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export function stepZoom(zoom: number, step: -1 | 0 | 1): number {
	if (!step) return 1;
	const percent = Math.round(zoom * 100);
	return clamp((step > 0 ? Math.floor(percent / 10) + 1 : Math.ceil(percent / 10) - 1) / 10);
}

export function wheelZoom(zoom: number, delta: number, mode: number): number {
	const pixels = delta * (mode === 0 ? 1 : mode === 1 ? 16 : 100);
	return clamp(zoom * Math.exp(-Math.max(-40, Math.min(40, pixels)) / 420));
}

export function zoomShortcut(event: KeyboardEvent): -1 | 0 | 1 | null {
	if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing || event.keyCode === 229) return null;
	if (event.key === '+' || event.key === '=') return 1;
	if (event.key === '-' || event.key === '_') return -1;
	if (event.key === '0' && !event.shiftKey) return 0;
	return null;
}

/** Keep a point in the same cell, preserving its relative position inside that cell.
 * With no pointer, keep the top left visible portion instead. */
export function zoomScroll(before: SheetLayout, after: SheetLayout, scroll: { left: number; top: number }, point?: ZoomAnchor) {
	function project(from: Axis, to: Axis, offset: number, oldHead: number, newHead: number, pixel = 0) {
		const at = offset + Math.max(0, pixel - oldHead);
		const index = indexAt(from, at);
		const fraction = (at - startOf(from, index)) / (sizeOf(from, index) || from.fallback);
		const target = startOf(to, index) + fraction * sizeOf(to, index);
		return Math.max(0, target - Math.max(0, pixel - newHead));
	}
	return {
		left: project(before.cols, after.cols, scroll.left, before.headWidth, after.headWidth, point?.x),
		top: project(before.rows, after.rows, scroll.top, before.headHeight, after.headHeight, point?.y),
	};
}
