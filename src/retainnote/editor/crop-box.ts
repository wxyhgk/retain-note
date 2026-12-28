import type { CropBox } from '@blog/markdown/figures/figures.mjs';

/** The part of a picture kept as it is cropped, moved and pulled by its edges: in the picture's own pixels, always within it. */

export type Size = { width: number; height: number };
/** Which edges are pulled: one, or the two of a corner. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

const between = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

export const wholeOf = ({ width, height }: Size): CropBox => ({ x: 0, y: 0, width, height });

export const isWhole = (box: CropBox, size: Size): boolean => box.x === 0 && box.y === 0 && box.width === size.width && box.height === size.height;

export function movedBox(box: CropBox, dx: number, dy: number, size: Size): CropBox {
	return { ...box, x: between(box.x + dx, 0, size.width - box.width), y: between(box.y + dy, 0, size.height - box.height) };
}

/** `box` with these edges pulled so far, no smaller than `least` (or the picture, when that is smaller). */
export function pulledBox(box: CropBox, edges: readonly Edge[], dx: number, dy: number, size: Size, least: number): CropBox {
	let [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height];
	const [wide, tall] = [Math.min(least, box.width), Math.min(least, box.height)];
	if (edges.includes('left')) left = between(left + dx, 0, right - wide);
	if (edges.includes('right')) right = between(right + dx, left + wide, size.width);
	if (edges.includes('top')) top = between(top + dy, 0, bottom - tall);
	if (edges.includes('bottom')) bottom = between(bottom + dy, top + tall, size.height);
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** In whole pixels, one at least each way, within the picture. */
export function roundedBox(box: CropBox, size: Size): CropBox {
	const x = between(Math.round(box.x), 0, size.width - 1);
	const y = between(Math.round(box.y), 0, size.height - 1);
	return { x, y, width: between(Math.round(box.x + box.width) - x, 1, size.width - x), height: between(Math.round(box.y + box.height) - y, 1, size.height - y) };
}
