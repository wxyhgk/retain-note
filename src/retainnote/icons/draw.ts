import { createLucideIcon, type LucideIcon } from 'lucide-react';

/**
 * RetainNote's own icons, drawn here on a 24 grid as the logo's R is: a solid block with a hole cut in it, not an
 * outline. What is a thing (a page, a folder, a bubble) is a `block`; what is only a movement (an arrow, ＋, ×, lines of
 * text) is a thick `line` with flat ends and sharp corners. Straight edges and the logo's few angles (upright, level, its
 * 30° shoulder, 45° for what points); round only what is round (a clock, the globe, a head). Holes are real holes
 * (evenodd), so an icon sits on any ground. Every shape is our own. An icon not drawn yet is lucide's, thickened by
 * design.css (`svg.lucide`).
 */
export type Shape = readonly [tag: 'path' | 'circle' | 'rect' | 'ellipse' | 'line' | 'polyline' | 'polygon', attrs: Record<string, string | number>];
export type Drawing = { name: string; shapes: readonly Shape[] };
export type Point = readonly [x: number, y: number];
/** A closed outline of straight edges. */
export type Outline = readonly Point[];

const n = (value: number) => Math.round(value * 100) / 100;
const FLAT = { fill: 'none', strokeLinecap: 'butt', strokeLinejoin: 'miter' } as const;

/* ---- What a shape is painted as ---- */

const path = (outline: Outline | string) => (typeof outline === 'string' ? outline : `M${outline.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z`);
/** A line, by its path data: as thick as the icon's stroke, its ends flat. */
export const line = (d: string): Shape => ['path', { ...FLAT, d }];
export const circle = (cx: number, cy: number, r: number): Shape => ['circle', { ...FLAT, cx, cy, r }];
/** A solid of several outlines at once: one inside another is a hole in it, and one inside that solid again. */
export const block = (...outlines: (Outline | string)[]): Shape => ['path', { d: outlines.map(path).join(''), fill: 'currentColor', stroke: 'none', fillRule: 'evenodd' }];
/** What closes a block's hole once the icon is on (an svg given `fill: currentColor`: a page starred, a line bookmarked). */
export const plug = (outline: Outline | string): Shape => ['path', { d: path(outline), stroke: 'none' }];

/* ---- Outlines ---- */

export const rect = (x: number, y: number, width: number, height: number): Outline => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
const around = (cx: number, cy: number, r: number, degrees: number): Point => [cx + r * Math.cos((degrees * Math.PI) / 180), cy + r * Math.sin((degrees * Math.PI) / 180)];
/** The logo's hole: a hexagon standing on a point. */
export const hex = (cx: number, cy: number, r: number): Outline => [-90, -30, 30, 90, 150, 210].map((at) => around(cx, cy, r, at));
export const disc = (cx: number, cy: number, r: number, ry = r): Outline => Array.from({ length: 40 }, (_, at) => { const [x, y] = around(0, 0, 1, at * 9); return [cx + x * r, cy + y * ry] as const; });
/** A band of a circle, clockwise from one angle to another (0 is to the right, -90 up). */
export const arcBand = (cx: number, cy: number, r: number, from: number, to: number, width = 2.5): Outline => {
	const steps = Math.max(2, Math.ceil((to - from) / 9));
	const along = Array.from({ length: steps + 1 }, (_, at) => from + ((to - from) * at) / steps);
	return [...along.map((at) => around(cx, cy, r + width / 2, at)), ...along.reverse().map((at) => around(cx, cy, r - width / 2, at))];
};
/** The outline of a thick line through `points`: flat ends, sharp corners. To cut a mark out of a block. */
export function strip(points: readonly Point[], width = 2.25): Outline {
	const normal = ([ax, ay]: Point, [bx, by]: Point): Point => { const length = Math.hypot(bx - ax, by - ay); return [-(by - ay) / length, (bx - ax) / length]; };
	const side = (sign: number) => points.map((each, at): Point => {
		const before = at ? normal(points[at - 1]!, each) : normal(each, points[at + 1]!);
		const after = at < points.length - 1 ? normal(each, points[at + 1]!) : before;
		const [mx, my] = [before[0] + after[0], before[1] + after[1]];
		const reach = (sign * width) / (1 + before[0] * after[0] + before[1] * after[1]);
		return [each[0] + (mx * reach) / 2, each[1] + (my * reach) / 2];
	});
	return [...side(1), ...side(-1).reverse()];
}
export const turn = (outline: Outline, degrees: number, cx = 12, cy = 12): Outline => {
	const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
	return outline.map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos] as const);
};
export const mirror = (outline: Outline): Outline => outline.map(([x, y]) => [24 - x, y] as const);
/** The part of an outline where a·x + b·y ≤ c. */
export function clip(outline: Outline, a: number, b: number, c: number): Outline {
	const past = ([x, y]: Point) => a * x + b * y - c;
	return outline.flatMap((to, at) => {
		const from = outline[(at + outline.length - 1) % outline.length]!;
		const [p, q] = [past(from), past(to)];
		const crossing: Point[] = p > 0 !== q > 0 ? [[from[0] + ((to[0] - from[0]) * p) / (p - q), from[1] + ((to[1] - from[1]) * p) / (p - q)]] : [];
		return q > 0 ? crossing : [...crossing, to];
	});
}
/** What is off or gone: cut through from corner to corner, a bar in the cut. */
export const struck = (...outlines: Outline[]): Shape => {
	const gap = 4;
	const halves = [[1, -1], [-1, 1]].flatMap(([a, b]) => outlines.map((each) => clip(each, a!, b!, -gap))).filter((each) => each.length > 2);
	return block(...halves, strip([[2.5, 2.5], [21.5, 21.5]], 2.5));
};

/* ---- Marks: cut out of a block, or laid down beside one ---- */

export const mark = {
	plus: (x: number, y: number, r = 3.75, w = 2.25): Outline => { const h = w / 2; return [[x - h, y - r], [x + h, y - r], [x + h, y - h], [x + r, y - h], [x + r, y + h], [x + h, y + h], [x + h, y + r], [x - h, y + r], [x - h, y + h], [x - r, y + h], [x - r, y - h], [x - h, y - h]]; },
	minus: (x: number, y: number, r = 3.75, w = 2.25) => rect(x - r, y - w / 2, 2 * r, w),
	cross: (x: number, y: number, r = 4.25, w = 2.25) => turn(mark.plus(x, y, r, w), 45, x, y),
	check: (x: number, y: number, r = 4, w = 2.4) => strip([[x - r, y + 0.1 * r], [x - 0.3 * r, y + 0.8 * r], [x + r, y - 0.65 * r]], w),
	/** An arrow; `degrees` clockwise from pointing right. */
	arrow: (x: number, y: number, degrees = 0, r = 4, w = 2.25): Outline => {
		const [k, t, arm] = [w / Math.SQRT2, w / 2, r * 0.95];
		const upper: Point[] = [[x - r, y - t], [x + r - 2 * k - t, y - t], [x + r - arm - k, y - arm + k], [x + r - arm, y - arm]];
		return turn([...upper, [x + r, y], ...upper.map(([ux, uy]) => [ux, 2 * y - uy] as const).reverse()], degrees, x, y);
	},
	chevron: (x: number, y: number, degrees = 0, r = 3, w = 2.25) => turn(strip([[x - r / 2, y - r], [x + r / 2, y], [x - r / 2, y + r]], w), degrees, x, y),
	/** A magnifier: its rim and handle, and the glass inside. */
	lens: (x: number, y: number, r = 3.6, w = 2): Outline[] => {
		const [cx, cy, spread] = [x - 0.7, y - 0.7, (Math.asin(w / 2 / r) * 180) / Math.PI];
		const rim = Array.from({ length: 25 }, (_, at) => around(cx, cy, r, 45 + spread + ((360 - 2 * spread) * at) / 24));
		const [ex, ey] = around(cx, cy, r + 3, 45);
		const h = w / 2 / Math.SQRT2;
		return [[...rim, [ex + h, ey - h], [ex - h, ey + h]], disc(cx, cy, r - w * 0.9)];
	},
	ask: (x: number, y: number): Outline[] => [strip([[x - 2.6, y - 2.4], [x - 2.6, y - 4.4], [x + 2.6, y - 4.4], [x + 2.6, y - 0.6], [x, y - 0.6], [x, y + 2]], 2.1), rect(x - 1.15, y + 3.4, 2.3, 2.3)],
	alert: (x: number, y: number): Outline[] => [rect(x - 1.2, y - 5.25, 2.4, 6.5), rect(x - 1.2, y + 2.9, 2.4, 2.4)],
	/** Lines of text. */
	text: (x: number, y: number, ...widths: number[]): Outline[] => widths.map((width, at) => rect(x, y + at * 4.4, width, 2.1)),
	/** A star of four points, its sides straight. */
	spark: (x: number, y: number, r: number): Outline => Array.from({ length: 8 }, (_, at) => around(x, y, at % 2 ? r * 0.42 : r, at * 45 - 90)),
};
/** The ⋯ and the six of a handle: small squares. */
export const dot = (cx: number, cy: number, r = 1.4): Shape => block(rect(cx - r, cy - r, 2 * r, 2 * r));

/** `name`: lucide's for the icon it stands in for (`file-text`), so its classes (`lucide lucide-file-text`) stay as they were. */
export const drawing = (name: string, ...shapes: Shape[]): Drawing => ({ name, shapes });

/** As a React icon, taking what lucide's take (size, strokeWidth, className…); strokeWidth is its lines', not its blocks'. */
export const component = ({ name, shapes }: Drawing): LucideIcon => createLucideIcon(name, shapes.map(([tag, attrs], at) => [tag, { ...attrs, key: String(at) }]) as Parameters<typeof createLucideIcon>[1]);

const attribute = (key: string) => (/^(?:stroke|fill)[A-Z]/u.test(key) ? key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`) : key);

/** As markup, for what is not drawn by React (the editor's menus and toolbar). */
export function markup({ name, shapes }: Drawing, { size = 24, strokeWidth = 2.5, attrs = '' }: { size?: number; strokeWidth?: number; attrs?: string } = {}): string {
	const body = shapes.map(([tag, each]) => `<${tag} ${Object.entries(each).map(([key, value]) => `${attribute(key)}="${value}"`).join(' ')}/>`).join('');
	return `<svg ${attrs ? `${attrs} ` : ''}xmlns="http://www.w3.org/2000/svg" class="lucide lucide-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" aria-hidden="true">${body}</svg>`;
}
