import { colorIn, colorStyle, openingTag } from '@blog/markdown/plugins/note-colors.mjs';

/**
 * A toggle's title (`<summary>…</summary>`) as words with their formats, and written again. A renderer reads no Markdown
 * in a `<summary>` line (it is HTML), so its formats are HTML too: `<strong>`, `<em>`, `<del>`, `<code>`, `<a href>`,
 * `<br>`, and what the text around writes as tags already (`<mark>`, `<u>`, `<sup>`, `<sub>`, `<kbd>`, a colour's:
 * note-colors.mjs). A formula has no HTML of its own: it is code, of the classes KaTeX plugins look for
 * (`<code class="language-math math-inline">x^2</code>`), which the blog draws as a formula and any other reader shows
 * as its TeX. No DOM here: the server and the tests read it as the editor does.
 */

/** The words of a title, as mdast has them. */
export type TitleNode = {
	type: string;
	value?: string;
	url?: string;
	title?: string | null;
	tag?: string;
	color?: string;
	children?: TitleNode[];
};

const NAMED: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', deg: '°', micro: 'µ', middot: '·', plusmn: '±',
	times: '×', divide: '÷', frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³', sect: '§', para: '¶', laquo: '«', raquo: '»',
	ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', hellip: '…', prime: '′', Prime: '″', permil: '‰', euro: '€', pound: '£', yen: '¥', cent: '¢',
	larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', lArr: '⇐', rArr: '⇒', hArr: '⇔', minus: '−', radic: '√', infin: '∞', asymp: '≈', ne: '≠', equiv: '≡', le: '≤', ge: '≥', sum: '∑', prod: '∏', int: '∫', part: '∂',
	alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
	Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

/** Characters written by name or number, as they are; null when one is not known here (it would be written back wrong). */
function decode(text: string): string | null {
	let known = true;
	const out = text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]*));/giu, (whole, decimal?: string, hex?: string, name?: string) => {
		const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null;
		if (code !== null && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) && code !== 13) return String.fromCodePoint(code);
		if (name && Object.hasOwn(NAMED, name)) return NAMED[name]!;
		known = false;
		return whole;
	});
	return known ? out : null;
}

const encode = (text: string): string => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/\u00a0/gu, '&nbsp;');
const encodeAttribute = (text: string): string => encode(text).replace(/"/gu, '&quot;');
/** A title is one line: a line's end in it is a space, as HTML shows it (a blank line would end the HTML). */
const oneLine = (text: string): string => text.replace(/[ \t]*[\r\n]+[ \t]*/gu, ' ');

/** The tags read, by the mdast each is. */
const FORMATS: Record<string, string> = { strong: 'strong', b: 'strong', em: 'emphasis', i: 'emphasis', del: 'delete', s: 'delete', strike: 'delete' };
const MARKS = new Set(['mark', 'u', 'sup', 'sub', 'kbd']);
const WRITTEN: Record<string, string> = { strong: 'strong', emphasis: 'em', delete: 'del' };
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z][\w:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/iuy;

/** A tag's attributes by name; null when one is there twice, or its value cannot be read. */
function attributesOf(text: string): Map<string, string> | null {
	const all = new Map<string, string>();
	for (const [, name, double, single, bare] of text.matchAll(/([a-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/giu)) {
		const value = decode(double ?? single ?? bare ?? '');
		if (value === null || all.has(name!.toLowerCase())) return null;
		all.set(name!.toLowerCase(), value);
	}
	return all;
}

const only = (attributes: Map<string, string>, ...names: string[]): boolean => [...attributes.keys()].every((name) => names.includes(name));

/** What an opening tag starts, with nothing in it yet; null for one a title is not edited with. */
function startOf(tag: string, attributes: Map<string, string>): TitleNode | null {
	if (FORMATS[tag]) return attributes.size ? null : { type: FORMATS[tag]!, children: [] };
	if (tag === 'code') {
		if (!attributes.size) return { type: 'inlineCode', value: '' };
		const classes = (attributes.get('class') ?? '').split(/\s+/u).filter(Boolean);
		const formula = only(attributes, 'class') && classes.length > 0 && classes.every((name) => name === 'language-math' || name === 'math-inline');
		return formula ? { type: 'inlineMath', value: '' } : null;
	}
	if (tag === 'a') {
		const url = attributes.get('href');
		if (!url || !only(attributes, 'href', 'title') || /^[\s\u0000-\u0020]*(?:javascript|vbscript|data):/iu.test(url)) return null;
		return { type: 'link', url, title: attributes.get('title') ?? null, children: [] };
	}
	if (tag === 'span' || (tag === 'mark' && attributes.size)) {
		const color = colorIn(`data-color="${attributes.get('data-color') ?? ''}"`);
		// Anyone else's style on it would be lost.
		const plain = (css: string) => css.toLowerCase().replace(/[\s;]/gu, '');
		const style = attributes.get('style');
		if (!color || !only(attributes, 'data-color', 'style') || (style !== undefined && plain(style) !== plain(colorStyle(tag, color)))) return null;
		return { type: 'inlineMark', tag, color, children: [] };
	}
	return MARKS.has(tag) && !attributes.size ? { type: 'inlineMark', tag, children: [] } : null;
}

/**
 * The words in a `<summary>`, from its HTML; null when anything in it is more than a title is edited with (another tag or
 * attribute, a comment, tags that do not close as they opened): that HTML is then left as it is.
 */
export function readTitle(html: string): TitleNode[] | null {
	const source = html.trim();
	const root: TitleNode[] = [];
	const open: Array<{ tag: string; node: TitleNode }> = [];
	let at = 0;
	while (at < source.length) {
		const top = open.at(-1)?.node;
		if (source[at] !== '<') {
			const end = source.indexOf('<', at);
			const text = decode(oneLine(source.slice(at, end < 0 ? undefined : end)));
			if (text === null) return null;
			at = end < 0 ? source.length : end;
			if (top && !top.children) top.value += text;
			else (top?.children ?? root).push({ type: 'text', value: text });
			continue;
		}
		TAG.lastIndex = at;
		const found = TAG.exec(source);
		if (!found) return null;
		at = TAG.lastIndex;
		const [, closing, name, written, slash] = found;
		const tag = name!.toLowerCase();
		if (closing) {
			if (written || slash || open.at(-1)?.tag !== tag) return null;
			// Code with nothing in it cannot be shown to be edited.
			if (!top!.children && !top!.value) return null;
			open.pop();
			continue;
		}
		if (top && !top.children) return null;
		const attributes = attributesOf(written!);
		if (!attributes) return null;
		const into = top?.children ?? root;
		if (tag === 'br' && !attributes.size) {
			into.push({ type: 'break' });
			continue;
		}
		const node = slash ? null : startOf(tag, attributes);
		if (!node || (node.type === 'link' && open.some((each) => each.node.type === 'link'))) return null;
		into.push(node);
		open.push({ tag, node });
	}
	return open.length ? null : root;
}

/** One of a title's nodes as HTML; what it has none for, as its words. */
function htmlOf(node: TitleNode): string {
	const inner = () => (node.children ?? []).map(htmlOf).join('');
	if (node.type === 'text') return encode(oneLine(node.value ?? ''));
	if (node.type === 'break') return '<br>';
	if (node.type === 'inlineCode') return node.value ? `<code>${encode(oneLine(node.value))}</code>` : '';
	if (node.type === 'inlineMath') return node.value?.trim() ? `<code class="language-math math-inline">${encode(oneLine(node.value.trim()))}</code>` : '';
	const words = inner();
	if (!words) return node.children ? '' : encode(oneLine(node.value ?? ''));
	if (WRITTEN[node.type]) return `<${WRITTEN[node.type]}>${words}</${WRITTEN[node.type]}>`;
	if (node.type === 'link' && node.url) return `<a href="${encodeAttribute(node.url)}"${node.title ? ` title="${encodeAttribute(node.title)}"` : ''}>${words}</a>`;
	if (node.type === 'inlineMark' && node.tag) return `${openingTag(node.tag, node.color ?? '')}${words}</${node.tag}>`;
	return words;
}

/** A title's words as the HTML between `<summary>` and `</summary>`. */
export function writeTitle(nodes: readonly TitleNode[]): string {
	return nodes.map(htmlOf).join('').trim();
}

/** A title's words alone. */
export function titleWords(nodes: readonly TitleNode[]): string {
	return nodes.map((node) => (node.type === 'break' ? ' ' : node.children ? titleWords(node.children) : node.value ?? '')).join('');
}

/** Whether a title is words only, with no format in it. */
export function isPlainTitle(nodes: readonly TitleNode[]): boolean {
	return nodes.every((node) => node.type === 'text');
}

/** A toggle's first lines, `<details open>` and its `<summary>`, read. `nodes` null: there is no title. */
export type ToggleHead = { open: boolean; nodes: TitleNode[] | null };

const DETAILS = /^\s*<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/iu;

/** Reads a toggle's first lines; null for what is not that, or has a title more than one here can hold. */
export function readToggleHead(html: string): ToggleHead | null {
	const found = DETAILS.exec(html);
	if (!found) return null;
	const nodes = found[2] === undefined ? null : readTitle(found[2]);
	return found[2] !== undefined && !nodes ? null : { open: Boolean(found[1]), nodes };
}

/**
 * A toggle's first lines as written: as they stood in the file (`before`) while they still say the same (`<b>` stays
 * `<b>`, spaces and lines as they were), else anew.
 */
export function writeToggleHead(head: ToggleHead, before = ''): string {
	const title = head.nodes && writeTitle(head.nodes);
	const stood = before ? readToggleHead(before) : null;
	if (stood && stood.open === head.open && (stood.nodes && writeTitle(stood.nodes)) === title) return before.trim();
	return `<details${head.open ? ' open' : ''}>${title === null ? '' : `\n<summary>${title}</summary>`}`;
}
