import { createElement, forwardRef, type ForwardRefExoticComponent, type RefAttributes, type SVGProps } from 'react';

/**
 * RetainNote's own icons, drawn here on a 24 grid as the logo's R is: a solid block with a hole cut in it, not an
 * outline. What is a thing (a page, a folder, a bubble) is a `block`; what is only a movement (an arrow, ＋, ×, lines of
 * text) is a thick `line` with flat ends and sharp corners. Straight edges and the logo's few angles (upright, level, its
 * 30° shoulder, 45° for what points); round only what is round (a clock, the globe, a head). Holes are real holes
 * (evenodd), so an icon sits on any ground. Every shape is our own.
 */
export type Shape = readonly [tag: 'path' | 'circle' | 'rect' | 'ellipse' | 'line' | 'polyline' | 'polygon', attrs: Record<string, string | number>];
export type Drawing = { name: string; shapes: readonly Shape[] };
export type Point = readonly [x: number, y: number];
/** A closed outline of straight edges. */
export type Outline = readonly Point[];

/* ---- The style of the whole set: change it here, and everything drawn from it changes ---- */

/** How thick things are, in units of the grid. */
export const WEIGHT = {
	/** A line by itself: an arrow, ＋, a frame's side (design.css's --retainnote-icon-stroke is the same number). */
	line: 2.5,
	/** A mark cut out of a block: ＋, →, ✓ in a page. */
	mark: 2.25,
	/** The finest there is: a line of text in a page, a small mark, the gap between two solids (at 14px over a pixel). */
	fine: 2,
	/** A letter's stem: B, H, U. */
	stem: 2.9,
	/** Half a dot's side (⋯, a list's). */
	dot: 1.5,
} as const;
/** How a line ends and turns. */
export const CORNER = { end: 'butt', join: 'miter' } as const;
/** The angles, in degrees: the logo's shoulder, and what points or is crossed. */
export const ANGLE = { shoulder: 30, point: 45 } as const;

const n = (value: number) => Math.round(value * 100) / 100;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** How far down the logo's shoulder comes over `across`. */
export const shoulder = (across: number) => across * Math.tan(radians(ANGLE.shoulder));
const FLAT = { fill: 'none', strokeLinecap: CORNER.end, strokeLinejoin: CORNER.join } as const;

/* ---- What a shape is painted as ---- */

const path = (outline: Outline | string) => (typeof outline === 'string' ? outline : `M${outline.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z`);
/** A line, by its path data: as thick as the icon's stroke, its ends flat. */
export const line = (d: string): Shape => ['path', { ...FLAT, d }];
export const circle = (cx: number, cy: number, r: number): Shape => ['circle', { ...FLAT, cx, cy, r }];
/** A solid of several outlines at once: one inside another is a hole in it, and one inside that solid again. */
export const block = (...outlines: (Outline | string)[]): Shape => ['path', { d: outlines.map(path).join(''), fill: 'currentColor', stroke: 'none', fillRule: 'evenodd' }];
/** What closes a block's hole once the icon is on (an svg given `fill: currentColor`: a page starred, a line bookmarked). */
export const plug = (outline: Outline | string): Shape => ['path', { d: path(outline), stroke: 'none' }];

/** The ⋯ and the six of a handle: small squares. */
export const dot = (cx: number, cy: number, r: number = WEIGHT.dot): Shape => block(rect(cx - r, cy - r, 2 * r, 2 * r));

/* ---- Outlines ---- */

export const rect = (x: number, y: number, width: number, height: number): Outline => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
/** A bar, `y` its middle; a post, `x` its middle. */
export const bar = (x: number, y: number, long: number, weight: number = WEIGHT.fine): Outline => rect(x, y - weight / 2, long, weight);
export const post = (x: number, y: number, tall: number, weight: number = WEIGHT.mark): Outline => rect(x - weight / 2, y, weight, tall);
const around = (cx: number, cy: number, r: number, degrees: number): Point => [cx + r * Math.cos((degrees * Math.PI) / 180), cy + r * Math.sin((degrees * Math.PI) / 180)];
/** The logo's hole: a hexagon standing on a point. */
export const hex = (cx: number, cy: number, r: number): Outline => [-90, -30, 30, 90, 150, 210].map((at) => around(cx, cy, r, at));
export const disc = (cx: number, cy: number, r: number, ry = r): Outline => Array.from({ length: 40 }, (_, at) => { const [x, y] = around(0, 0, 1, at * 9); return [cx + x * r, cy + y * ry] as const; });
/** A band of a circle, clockwise from one angle to another (0 is to the right, -90 up). */
export const arcBand = (cx: number, cy: number, r: number, from: number, to: number, width: number = WEIGHT.line): Outline => {
	const steps = Math.max(2, Math.ceil((to - from) / 9));
	const along = Array.from({ length: steps + 1 }, (_, at) => from + ((to - from) * at) / steps);
	return [...along.map((at) => around(cx, cy, r + width / 2, at)), ...along.reverse().map((at) => around(cx, cy, r - width / 2, at))];
};
/** A small square hole, by its middle: a picture's sun, a key, a day. */
export const pip = (cx: number, cy: number, side: number = WEIGHT.line): Outline => rect(cx - side / 2, cy - side / 2, side, side);
/** The outline of a thick line through `points`: flat ends, sharp corners. To cut a mark out of a block. */
export function strip(points: readonly Point[], width: number = WEIGHT.mark): Outline {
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
	const gap = WEIGHT.line / Math.SQRT2 + WEIGHT.fine * 1.15;
	const halves = [[1, -1], [-1, 1]].flatMap(([a, b]) => outlines.map((each) => clip(each, a!, b!, -gap))).filter((each) => each.length > 2);
	return block(...halves, strip([[2.5, 2.5], [21.5, 21.5]], WEIGHT.line));
};

/* ---- Marks: cut out of a block, or laid down beside one ---- */

export const mark = {
	plus: (x: number, y: number, r = 3.75, w: number = WEIGHT.mark): Outline => { const h = w / 2; return [[x - h, y - r], [x + h, y - r], [x + h, y - h], [x + r, y - h], [x + r, y + h], [x + h, y + h], [x + h, y + r], [x - h, y + r], [x - h, y + h], [x - r, y + h], [x - r, y - h], [x - h, y - h]]; },
	minus: (x: number, y: number, r = 3.75, w: number = WEIGHT.mark) => rect(x - r, y - w / 2, 2 * r, w),
	cross: (x: number, y: number, r = 4.25, w: number = WEIGHT.mark) => turn(mark.plus(x, y, r, w), ANGLE.point, x, y),
	check: (x: number, y: number, r = 4, w: number = WEIGHT.mark) => strip([[x - r, y + 0.1 * r], [x - 0.3 * r, y + 0.8 * r], [x + r, y - 0.65 * r]], w),
	/** An arrow; `degrees` clockwise from pointing right. */
	arrow: (x: number, y: number, degrees = 0, r = 4, w: number = WEIGHT.mark): Outline => {
		const [k, t, arm] = [w / Math.SQRT2, w / 2, r * 0.95];
		const upper: Point[] = [[x - r, y - t], [x + r - 2 * k - t, y - t], [x + r - arm - k, y - arm + k], [x + r - arm, y - arm]];
		return turn([...upper, [x + r, y], ...upper.map(([ux, uy]) => [ux, 2 * y - uy] as const).reverse()], degrees, x, y);
	},
	chevron: (x: number, y: number, degrees = 0, r = 3, w: number = WEIGHT.mark) => turn(strip([[x - r / 2, y - r], [x + r / 2, y], [x - r / 2, y + r]], w), degrees, x, y),
	/** A magnifier: its rim and handle, and the glass inside. */
	lens: (x: number, y: number, r = 3.6, w: number = WEIGHT.fine): Outline[] => {
		const [cx, cy, spread] = [x - 0.7, y - 0.7, (Math.asin(w / 2 / r) * 180) / Math.PI];
		const rim = Array.from({ length: 25 }, (_, at) => around(cx, cy, r, 45 + spread + ((360 - 2 * spread) * at) / 24));
		const [ex, ey] = around(cx, cy, r + 3, 45);
		const h = w / 2 / Math.SQRT2;
		return [[...rim, [ex + h, ey - h], [ex - h, ey + h]], disc(cx, cy, r - w * 0.9)];
	},
	ask: (x: number, y: number): Outline[] => [strip([[x - 2.6, y - 2.4], [x - 2.6, y - 4.4], [x + 2.6, y - 4.4], [x + 2.6, y - 0.6], [x, y - 0.6], [x, y + 2]], WEIGHT.fine), post(x, y + 3.4, WEIGHT.mark)],
	alert: (x: number, y: number): Outline[] => [post(x, y - 5.25, 6.5), post(x, y + 2.9, WEIGHT.mark)],
	/** A star of four points, its sides straight. */
	spark: (x: number, y: number, r: number): Outline => Array.from({ length: 8 }, (_, at) => around(x, y, at % 2 ? r * 0.42 : r, at * 45 - 90)),
};
/** An open head pointing `way`, its tip at (x, y): a chevron by itself, an arrow with a shaft. Path data, for `line`. */
export function head(way: 'up' | 'down' | 'left' | 'right', x: number, y: number, arm: number): string {
	const [dx, dy] = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const)[way];
	const back = arm / Math.tan(radians(ANGLE.point));
	const [backX, backY] = [n(x - dx * back), n(y - dy * back)];
	return `M${n(backX - dy * arm)} ${n(backY - dx * arm)} ${x} ${y} ${n(backX + dy * arm)} ${n(backY + dx * arm)}`;
}

/* ---- Bodies: the one solid each family is cut from ---- */

/** A window, a panel, a picture. */
const WINDOW = rect(2, 3.75, 20, 16.5);
export const body = {
	/** A sheet with the logo's shoulder. */
	page: [[4, 1.75], [12.5, 1.75], [20, 1.75 + shoulder(7.5)], [20, 22.25], [4, 22.25]],
	folder: [[2, 3.5], [9, 3.5], [11.5, 6.75], [22, 6.75], [22, 20.75], [2, 20.75]],
	/** What is said: square, and round (its corners the logo's shoulders). */
	bubble: [[2, 3], [22, 3], [22, 17.25], [13, 17.25], [6.5, 22.5], [6.5, 17.25], [2, 17.25]],
	talk: [[7.5, 2], [16.5, 2], [22.25, 2 + shoulder(5.75)], [22.25, 13.9], [16.5, 17.25], [11.5, 17.25], [5, 22.75], [5, 15.75], [1.75, 13.9], [1.75, 2 + shoulder(5.75)]],
	/** A state: done, failed, to be known. */
	hexagon: hex(12, 12, 10.75),
	shield: [[12, 1.25], [21, 4.5], [21, 12.5], [18, 18], [12, 22.75], [6, 18], [3, 12.5], [3, 4.5]],
	round: disc(12, 12, 10.25),
	window: WINDOW,
	/** A web page: its bar, and what is in it. */
	bar: rect(2, 3, 20, 4.5),
	pane: rect(2, 3 + 4.5 + WEIGHT.fine, 20, 11.5),
	ribbon: [[4.5, 1.75], [19.5, 1.75], [19.5, 22.25], [12, 17.25], [4.5, 22.25]],
	bell: [[10.75, 1.25], [13.25, 1.25], [18.75, 4.75], [18.75, 12], [21.75, 17.5], [2.25, 17.5], [5.25, 12], [5.25, 4.75]],
	clapper: [[8.5, 19.25], [15.5, 19.25], [13.5, 22.5], [10.5, 22.5]],
	flask: [[7, 1.75], [17, 1.75], [17, 4.25], [15.5, 4.25], [15.5, 8.75], [21.75, 19], [20, 22.25], [4, 22.25], [2.25, 19], [8.5, 8.75], [8.5, 4.25], [7, 4.25]],
	/** The sheet in front of another, and what shows of the one behind. */
	front: rect(8.75, 8.75, 13.25, 13.25),
	behind: [[2, 2], [15.25, 2], [15.25, 6.5], [6.5, 6.5], [6.5, 15.25], [2, 15.25]],
	/** One of four tiles. */
	tile: (x: number, y: number) => rect(x, y, 8.25, 8.25),
} as const satisfies Record<string, Outline | ((x: number, y: number) => Outline)>;

/** `name`: Lucide's where it has the thing (`file-text`). Its classes too (`lucide lucide-file-text`): styles and tests go by them. */
export const drawing = (name: string, ...shapes: Shape[]): Drawing => ({ name, shapes });

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string };
export type IconType = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>;

/** As a React icon: any attribute of an svg, and `size`. `strokeWidth` is its lines', not its blocks'. Hidden from a screen reader unless it is given a name. */
export function component({ name, shapes }: Drawing): IconType {
	const Drawn = forwardRef<SVGSVGElement, IconProps>(({ size = 24, className, children, ...rest }, ref) => createElement('svg', {
		ref,
		xmlns: 'http://www.w3.org/2000/svg',
		width: size,
		height: size,
		viewBox: '0 0 24 24',
		fill: 'none',
		stroke: 'currentColor',
		strokeWidth: WEIGHT.line,
		'aria-hidden': children || rest.role || rest['aria-label'] || rest['aria-labelledby'] ? undefined : true,
		...rest,
		className: ['lucide', `lucide-${name}`, className].filter(Boolean).join(' '),
	}, ...shapes.map(([tag, attrs], at) => createElement(tag, { ...attrs, key: at })), children));
	Drawn.displayName = name;
	return Drawn;
}

const attribute = (key: string) => (/^(?:stroke|fill)[A-Z]/u.test(key) ? key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`) : key);

/** As markup, for what is not drawn by React (the editor's menus and toolbar). Hidden from a screen reader unless `attrs` names it. */
export function markup({ name, shapes }: Drawing, { size = 24, strokeWidth = WEIGHT.line, attrs = '' }: { size?: number; strokeWidth?: number; attrs?: string } = {}): string {
	const body = shapes.map(([tag, each]) => `<${tag} ${Object.entries(each).map(([key, value]) => `${attribute(key)}="${value}"`).join(' ')}/>`).join('');
	return `<svg ${attrs ? `${attrs} ` : ''}xmlns="http://www.w3.org/2000/svg" class="lucide lucide-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"${attrs.includes('aria-label') ? '' : ' aria-hidden="true"'}>${body}</svg>`;
}
