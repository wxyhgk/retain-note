import { t } from '@blog/i18n/index.mjs';

/**
 * 手绘标注: what each mark looks like, and how it is drawn over a line of text. Ported from ArcMD
 * (internal/editor/annotate.go `annotationLooks`, `annotationBox`, `paintAnnotation`, `roughOffset`, `flattenSVG`;
 * MIT, Copyright (c) 2026 ArcMD contributors), which follows Opensource UI's AnnotatedText
 * (https://github.com/bidyut10/opensourceui, MIT, Copyright (c) 2026 Bidyut Kundu): its SVG paths are kept as they
 * are, stretched over the text as preserveAspectRatio="none" stretches them, and its turbulence filter is ArcMD's
 * smooth seeded displacement of the flattened strokes, so a mark looks drawn by hand yet stays the same from frame to
 * frame (and costs no SVG filter pass in WebKit). In the RetainNote's black, white and gray: a few tones of ink, not
 * colors.
 */

export type Stroke = { d: string; width: number; alpha: number; rough?: boolean };

/**
 * One look: where its box sits round the text (`pad` the room it opens each side, in ems; `left`, `right` grow the
 * box by fractions of the width plus `leftEm`, `rightEm`; `top`, `bottom` are ems from the text's middle, up being
 * negative), and its strokes in a `view`-sized box. `under`: under the text (a highlighter); `dots`, `bar`: drawn
 * as dots, a plain bar.
 */
export type Look = {
	name: string;
	pad: number;
	left: number;
	right: number;
	leftEm: number;
	rightEm: number;
	top: number;
	bottom: number;
	view: [number, number];
	strokes: Stroke[];
	under?: boolean;
	dots?: boolean;
	bar?: boolean;
};

const look = (name: string, fields: Partial<Look> & Pick<Look, 'top' | 'bottom'>): Look => ({ name, pad: 0, left: 0, right: 0, leftEm: 0, rightEm: 0, view: [140, 10], strokes: [], ...fields });

/** The twelve looks, in AnnotatedText's order. */
export const LOOKS: readonly Look[] = [
	look('wavy', { left: 0.02, right: 0.02, top: 0.3, bottom: 1, view: [140, 14], strokes: [{ d: 'M2,6 Q5.5,3 9,6 T17,6 T25,6 T33,6 T41,6 T49,6 T57,6 T65,6 T73,6 T81,6 T89,6 T97,6 T105,6 T113,6 T121,6 T129,6 T137,6', width: 2.2, alpha: 1 }] }),
	look('circle', {
		pad: 0.25,
		leftEm: 0.55,
		rightEm: 0.55,
		top: -1.2,
		bottom: 1.2,
		view: [220, 64],
		strokes: [
			{ d: 'M40,40 C20,23 53,7 102,5 C153,3 207,11 211,29 C215,47 167,60 109,60 C59,60 15,53 19,35 C21,27 27,22 37,20', width: 3, alpha: 1, rough: true },
			{ d: 'M43,37 C28,25 58,9 105,7 C151,6 199,14 206,29 C212,45 167,57 110,58', width: 1.5, alpha: 0.55 },
		],
	}),
	look('highlight', { left: 0.04, right: 0.04, top: -0.47, bottom: 0.68, under: true, view: [170, 26], strokes: [{ d: 'M4,17 C2,11 5,7 12,6 C45,2 95,2 138,4 C152,5 164,7 166,13 C167,18 163,21 155,22 C112,24 60,24 16,22 C8,21.5 4,20 4,17 Z', width: 0, alpha: 1 }] }),
	look('underline', { left: 0.01, right: 0.01, top: 0.42, bottom: 0.92, view: [140, 10], strokes: [{ d: 'M3,6 C40,3 100,3 137,5', width: 2.4, alpha: 1 }] }),
	look('line', { left: 0.01, right: 0.01, top: 0.66, bottom: 0.78, bar: true }),
	look('dotted', { left: 0.01, right: 0.01, top: 0.4, bottom: 0.95, dots: true }),
	look('double', {
		left: 0.01,
		right: 0.01,
		top: 0.4,
		bottom: 1.1,
		view: [140, 16],
		strokes: [
			{ d: 'M3,5 C40,2 100,2 137,4', width: 2.2, alpha: 1 },
			{ d: 'M5,12 C42,9 98,10 135,11', width: 1.8, alpha: 0.75 },
		],
	}),
	look('strike', { left: 0.01, right: 0.01, top: -0.25, bottom: 0.25, view: [140, 10], strokes: [{ d: 'M3,5 C40,7 100,3 137,5', width: 2.4, alpha: 1 }] }),
	look('cross', {
		left: 0.02,
		right: 0.02,
		top: -0.7,
		bottom: 0.7,
		view: [140, 40],
		strokes: [
			{ d: 'M4,32 C40,10 96,30 136,8', width: 2.4, alpha: 1, rough: true },
			{ d: 'M6,10 C44,30 92,12 134,30', width: 2, alpha: 0.7 },
		],
	}),
	look('arrow', {
		left: 0.01,
		right: 0.05,
		top: 0.25,
		bottom: 1.05,
		view: [150, 18],
		strokes: [
			{ d: 'M3,7 C45,3 105,4 140,8', width: 2.4, alpha: 1 },
			{ d: 'M132,3 L142,8 L131,13', width: 2.4, alpha: 1 },
		],
	}),
	look('bracket', {
		pad: 0.35,
		leftEm: 0.15,
		rightEm: 0.15,
		top: -0.85,
		bottom: 0.85,
		view: [160, 60],
		strokes: [
			{ d: 'M18,6 C9,7 6,12 6,30 C6,48 9,53 18,54', width: 2.6, alpha: 1, rough: true },
			{ d: 'M142,6 C151,7 154,12 154,30 C154,48 151,53 142,54', width: 2.6, alpha: 1, rough: true },
		],
	}),
	look('box', { pad: 0.4, leftEm: 0.4, rightEm: 0.4, top: -1, bottom: 1, view: [200, 64], strokes: [{ d: 'M12,10 C60,6 140,6 188,10 C193,26 193,40 188,54 C140,58 60,58 12,54 C7,40 7,26 12,10 Z', width: 2.6, alpha: 1, rough: true }] }),
];

export const LOOK_NAMES = LOOKS.map((entry) => entry.name);

/** What each look is called, as ArcMD calls them. */
export function lookLabel(name: string): string {
	const labels: Record<string, string> = {
		wavy: t('波浪线'),
		circle: t('圈出'),
		highlight: t('荧光笔'),
		underline: t('手绘下划线'),
		line: t('直线'),
		dotted: t('点状下划线'),
		double: t('双下划线'),
		strike: t('手绘删除线'),
		cross: t('打叉'),
		arrow: t('箭头'),
		bracket: t('括号'),
		box: t('方框'),
	};
	return labels[name] ?? name;
}

export const lookOf = (name: string): Look | undefined => LOOKS.find((entry) => entry.name === name);

/** The tones a mark is drawn in: ink, gray, light gray. Their hex is what other readers of the Markdown draw. */
export const TONES = [
	{ name: 'black', hex: '#37352F' },
	{ name: 'gray', hex: '#8F959E' },
	{ name: 'silver', hex: '#C4C7CC' },
] as const;
export type Tone = (typeof TONES)[number]['name'];
export const TONE_NAMES: readonly string[] = TONES.map((tone) => tone.name);
export const DEFAULT_TONE: Tone = 'gray';

export function toneLabel(name: string): string {
	return ({ black: t('墨色'), gray: t('灰色'), silver: t('浅灰') } as Record<string, string>)[name] ?? name;
}

export const toneHex = (name: string): string => TONES.find((tone) => tone.name === name)?.hex ?? TONES[1].hex;

/**
 * The inline CSS that stands for a mark where nothing draws it (GitHub, the blog, another editor), after ArcMD's
 * `spanTagAndAttrs`: the closest text decoration in the mark's tone.
 */
export function fallbackStyle(name: string, tone: string): string {
	const hex = toneHex(tone);
	switch (name) {
		case 'wavy':
			return `text-decoration:underline wavy ${hex}`;
		case 'underline':
		case 'line':
		case 'arrow':
			return `text-decoration:underline ${hex}`;
		case 'dotted':
			return `text-decoration:underline dotted ${hex}`;
		case 'double':
			return `text-decoration:underline double ${hex}`;
		case 'strike':
		case 'cross':
			return `text-decoration:line-through ${hex}`;
		case 'highlight':
			return `background-color:${hex}33`;
		default:
			return `border-bottom:1.5px solid ${hex}`;
	}
}

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Where a look's decoration goes round one line of the marked text (`line`: the text's box on that line, with the
 * room its pad opens already in it, as the CSS opens it), `size` the font's.
 */
export function annotationBox(entry: Look, line: Rect, size: number): Rect {
	const mid = line.y + line.h / 2;
	const left = entry.left * line.w + entry.leftEm * size;
	const right = entry.right * line.w + entry.rightEm * size;
	return { x: line.x - left, y: mid + entry.top * size, w: line.w + left + right, h: (entry.bottom - entry.top) * size };
}

/**
 * The boxes of one mark's text, a line at a time: the boxes of the pieces it is drawn in (its words in bold and not,
 * a formula in it) on the same line made one, so a circle goes round all of it.
 */
export function lineBoxes(rects: readonly Rect[]): Rect[] {
	const lines: Rect[] = [];
	for (const rect of [...rects].filter((rect) => rect.w > 0.5 && rect.h > 0.5).sort((a, b) => a.y - b.y || a.x - b.x)) {
		const same = lines.find((line) => Math.abs(line.y + line.h / 2 - (rect.y + rect.h / 2)) < Math.min(line.h, rect.h) / 2 && rect.x <= line.x + line.w + 2 && rect.x + rect.w >= line.x - 2);
		if (!same) {
			lines.push({ ...rect });
			continue;
		}
		const right = Math.max(same.x + same.w, rect.x + rect.w);
		const bottom = Math.max(same.y + same.h, rect.y + rect.h);
		same.x = Math.min(same.x, rect.x);
		same.y = Math.min(same.y, rect.y);
		same.w = right - same.x;
		same.h = bottom - same.y;
	}
	return lines;
}

/** The absolute M, L, C, Q, T and Z commands the looks use, made polylines (one per subpath). */
export function flattenPath(d: string): Array<Array<[number, number]>> {
	const tokens = d.match(/[MLCQTZmlcqtz]|-?\d*\.?\d+(?:e-?\d+)?/gu) ?? [];
	const out: Array<Array<[number, number]>> = [];
	let current: Array<[number, number]> = [];
	let at: [number, number] = [0, 0];
	let start: [number, number] = [0, 0];
	let control: [number, number] = [0, 0];
	let command = '';
	let index = 0;
	const number = () => Number(tokens[index++]);
	const STEPS = 16;
	while (index < tokens.length) {
		if (/[A-Za-z]/u.test(tokens[index]!)) {
			command = tokens[index++]!.toUpperCase();
			if (command === 'Z') {
				current.push(start);
				at = start;
				continue;
			}
		}
		if (index >= tokens.length) break;
		if (command === 'M') {
			if (current.length > 1) out.push(current);
			at = [number(), number()];
			start = at;
			control = at;
			current = [at];
			command = 'L';
		} else if (command === 'L') {
			at = [number(), number()];
			control = at;
			current.push(at);
		} else if (command === 'C') {
			const one: [number, number] = [number(), number()];
			const two: [number, number] = [number(), number()];
			const end: [number, number] = [number(), number()];
			for (let step = 1; step <= STEPS; step++) {
				const s = step / STEPS;
				const u = 1 - s;
				current.push([u * u * u * at[0] + 3 * u * u * s * one[0] + 3 * u * s * s * two[0] + s * s * s * end[0], u * u * u * at[1] + 3 * u * u * s * one[1] + 3 * u * s * s * two[1] + s * s * s * end[1]]);
			}
			at = end;
			control = two;
		} else if (command === 'Q' || command === 'T') {
			// T reflects the last control point about the current one.
			const middle: [number, number] = command === 'Q' ? [number(), number()] : [2 * at[0] - control[0], 2 * at[1] - control[1]];
			const end: [number, number] = [number(), number()];
			for (let step = 1; step <= STEPS / 2; step++) {
				const s = step / (STEPS / 2);
				const u = 1 - s;
				current.push([u * u * at[0] + 2 * u * s * middle[0] + s * s * end[0], u * u * at[1] + 2 * u * s * middle[1] + s * s * end[1]]);
			}
			at = end;
			control = middle;
		} else {
			index++;
		}
	}
	if (current.length > 1) out.push(current);
	return out;
}

function hashNoise(x: number, y: number, seed: number): number {
	let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed >>> 0, 2246822519)) >>> 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
	h = (h ^ (h >>> 16)) >>> 0;
	return (h & 0xffffff) / 0xffffff;
}

function valueNoise(x: number, y: number, seed: number): number {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	let fx = x - x0;
	let fy = y - y0;
	fx = fx * fx * (3 - 2 * fx);
	fy = fy * fy * (3 - 2 * fy);
	const a = hashNoise(x0, y0, seed);
	const b = hashNoise(x0 + 1, y0, seed);
	const c = hashNoise(x0, y0 + 1, seed);
	const d = hashNoise(x0 + 1, y0 + 1, seed);
	const top = a + (b - a) * fx;
	return top + (c + (d - c) * fx - top) * fy;
}

const fractal = (x: number, y: number, seed: number) => (valueNoise(x, y, seed) * 2 + valueNoise(x * 2, y * 2, seed + 1)) / 3;

/** The original filter's displacement at x, y: two octaves of smooth value noise for each axis, from -0.5 to 0.5. */
export function roughOffset(x: number, y: number, frequency: number, seed: number): [number, number] {
	return [fractal(x * frequency, y * frequency, seed) - 0.5, fractal(x * frequency, y * frequency, (seed ^ 0x9e3779b9) >>> 0) - 0.5];
}

/** A number for a string, to seed a mark's roughness by (its words and look): the same mark, the same wobble. */
export function seedOf(text: string): number {
	let h = 2166136261;
	for (let index = 0; index < text.length; index++) h = Math.imul(h ^ text.charCodeAt(index), 16777619);
	return h >>> 0;
}

/** What to draw for one look over one line: SVG paths in the box's own pixels, from its top left. */
export type Drawn =
	| { kind: 'stroke'; d: string; width: number; alpha: number }
	| { kind: 'fill'; d: string; alpha: number }
	| { kind: 'bar'; x: number; y: number; w: number; h: number }
	| { kind: 'dots'; cx: number[]; cy: number; r: number };

const fixed = (value: number) => Math.round(value * 10) / 10;

/** A look drawn in a `box` (its size: drawn from 0, 0), `size` the font's, rough as `seed` says. */
export function drawLook(entry: Look, box: Pick<Rect, 'w' | 'h'>, size: number, seed: number): Drawn[] {
	if (entry.bar) return [{ kind: 'bar', x: 0, y: fixed(box.h / 2 - 1), w: fixed(box.w), h: 2 }];
	if (entry.dots) {
		const step = size / 2;
		const cx: number[] = [];
		for (let x = step / 2; x <= box.w; x += step) cx.push(fixed(x));
		return [{ kind: 'dots', cx, cy: fixed(box.h / 2), r: 1.5 }];
	}
	const sx = box.w / entry.view[0];
	const sy = box.h / entry.view[1];
	return entry.strokes.map((stroke) => {
		const [scale, frequency] = stroke.rough ? [2.6, 0.045] : [1.5, 0.035];
		const d = flattenPath(stroke.d)
			.map((points) =>
				points
					.map(([px, py], index) => {
						const x = px * sx;
						const y = py * sy;
						const [dx, dy] = roughOffset(x, y, frequency, seed);
						return `${index ? 'L' : 'M'}${fixed(x + dx * scale)} ${fixed(y + dy * scale)}`;
					})
					.join(''),
			)
			.join('');
		// preserveAspectRatio="none" stretches strokes too: they follow the box's height, which tracks the font.
		if (!stroke.width) return { kind: 'fill', d: `${d}Z`, alpha: stroke.alpha };
		return { kind: 'stroke', d, width: fixed(Math.min(3.4, Math.max(1.2, stroke.width * sy * 1.1))), alpha: stroke.alpha };
	});
}
