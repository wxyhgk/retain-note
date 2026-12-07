/**
 * An ```svg block of an AI's answer as a picture (SvgBlock in Drawings.tsx): its first `<svg>` as a `data:` address
 * for an `<img>`, so none of its scripts run and nothing it names loads; and whether, drawn in dark ink on nothing,
 * it needs a light sheet under it in the dark.
 */

// From Kettu: src/renderer/src/features/session/markdown/svg-block.tsx (its picture helpers: colorLuminance,
// styleProp, needsDarkPaper, pictureOf, sizeOf, downloadName).

export type SvgPicture = {
	/** The picture as it is. */
	url: string;
	/** On a light sheet (the dark's, `needsPaper`): what the large view shows too. */
	paperUrl: string;
	title: string | null;
	needsPaper: boolean;
};

/** The light sheet under a dark drawing in the dark: the light theme's page. */
export const PAPER = '#ffffff';

/** How light a colour is, 0 (black) to 1 (white); null for none, a gradient or one not read here. */
export function colorLuminance(raw: string | null): number | null {
	if (!raw) return null;
	const value = raw.trim().toLowerCase();
	if (!value || value === 'none' || value === 'transparent' || value.startsWith('url(')) return null;
	if (value === 'black') return 0;
	if (value === 'white') return 1;
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/u.exec(value);
	if (hex) {
		const digits = hex[1]!;
		const [r = 0, g = 0, b = 0] = digits.length === 3 ? [...digits].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16));
		return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
	}
	const rgb = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/u.exec(value);
	if (rgb) return (0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3])) / 255;
	return null;
}

/** A property's value in an inline `style`. */
export function styleProp(style: string | null, prop: string): string | null {
	if (!style) return null;
	const match = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'iu').exec(style);
	return match?.[1]?.trim() ?? null;
}

/** An `<svg>`'s view box's width and height (0 for none). */
export function viewBoxSize(viewBox: string | null): { width: number; height: number } {
	const [, , width = 0, height = 0] = (viewBox ?? '').trim().split(/[\s,]+/u).map(Number);
	return { width: Number.isFinite(width) ? width : 0, height: Number.isFinite(height) ? height : 0 };
}

/**
 * Whether the drawing is in dark ink with no ground of its own (a background, a first rectangle over all of it) and
 * nothing light: on the dark panel it would hardly show, so a light sheet goes under it there.
 */
export function needsDarkPaper(svg: SVGSVGElement | Element): boolean {
	const ground = styleProp(svg.getAttribute('style'), 'background-color') ?? styleProp(svg.getAttribute('style'), 'background');
	if (ground && !/^(?:none|transparent)$/iu.test(ground)) return false;
	const box = viewBoxSize(svg.getAttribute('viewBox'));
	const first = svg.querySelector(':scope > rect');
	if (first) {
		const width = first.getAttribute('width') ?? '';
		const height = first.getAttribute('height') ?? '';
		const fill = first.getAttribute('fill') ?? styleProp(first.getAttribute('style'), 'fill');
		const covers = (width === '100%' && height === '100%') || (box.width > 0 && box.height > 0 && parseFloat(width) >= box.width * 0.9 && parseFloat(height) >= box.height * 0.9);
		if (covers && fill && !/^(?:none|transparent)$/iu.test(fill.trim())) return false;
	}
	let dark = false;
	let light = false;
	for (const node of svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon, text')) {
		const style = node.getAttribute('style');
		const fill = node.getAttribute('fill') ?? styleProp(style, 'fill');
		const stroke = node.getAttribute('stroke') ?? styleProp(style, 'stroke');
		for (const colour of [fill, stroke]) {
			const luminance = colorLuminance(colour);
			if (luminance === null) continue;
			if (luminance < 0.34) dark = true;
			else if (luminance > 0.72) light = true;
		}
		// A shape given no colour is filled black.
		if (!fill && !stroke && /^(?:path|text|polygon|circle|ellipse)$/iu.test(node.tagName)) dark = true;
	}
	return dark && !light;
}

/** Whether an attribute gives a picture a size of its own: a length, not a percentage. */
export const isLength = (value: string | null): boolean => value !== null && /^\s*(\d+\.?\d*|\.\d+)\s*[a-z]*\s*$/iu.test(value) && parseFloat(value) > 0;

/**
 * An `<svg>` with neither width nor height given its view box's (or a browser's 300 × 150 without one): as a picture
 * it would otherwise have no size, and shrink to nothing.
 */
function sizeOf(svg: Element): void {
	if (isLength(svg.getAttribute('width')) || isLength(svg.getAttribute('height'))) return;
	const { width, height } = viewBoxSize(svg.getAttribute('viewBox'));
	const boxed = width > 0 && height > 0;
	svg.setAttribute('width', String(boxed ? width : 300));
	svg.setAttribute('height', String(boxed ? height : 150));
}

const dataUrl = (xml: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;

/**
 * The block's first `<svg>` as a picture; null when it has none. Read as HTML, written back as XML: the HTML parser
 * takes what an AI writes for a web page (no `xmlns`, `&nbsp;`, a stray `&`), which a picture's strict XML refuses.
 */
export function pictureOf(code: string): SvgPicture | null {
	const svg = new DOMParser().parseFromString(code, 'text/html').querySelector('svg');
	if (!svg) return null;
	sizeOf(svg);
	const needsPaper = needsDarkPaper(svg);
	const url = dataUrl(new XMLSerializer().serializeToString(svg));
	const own = svg.getAttribute('style');
	svg.setAttribute('style', `${own ? `${own.replace(/;?\s*$/u, '')}; ` : ''}background-color: ${PAPER}`);
	return { url, paperUrl: dataUrl(new XMLSerializer().serializeToString(svg)), title: svg.querySelector('title')?.textContent?.trim() || null, needsPaper };
}
