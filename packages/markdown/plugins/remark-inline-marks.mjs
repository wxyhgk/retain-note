import { colorIn, colorStyle, openingTag } from './note-colors.mjs';

/**
 * Highlight, underline, superscript, subscript and keys, written as the HTML that GitHub,
 * Typora and the blog all show (`<mark>`, `<u>`, `<sup>`, `<sub>`, `<kbd>`); and words in a
 * colour or on one (`<span data-color="red" style="…">`, `<mark data-color="blue" style="…">`:
 * note-colors.mjs).
 *
 * Read, a tag and its closing tag among the words of one paragraph (`H<sub>2</sub>O`) become
 * one `inlineMark` node around what is between them (its `color`, if it has one), so the
 * editor can show and edit it as marked words; written, the node is the two tags around its
 * words again. A tag left open, or closed in another paragraph, stays HTML as it was; so does a
 * `<span>` without a colour this knows. `data.hName` makes the node the same element in HTML,
 * should a page be drawn from it. Obsidian's `==highlight==` is read as `<mark>` too (`marker: '=='`), and written as it
 * was read.
 */

export const INLINE_MARK_TAGS = ['mark', 'u', 'sup', 'sub', 'kbd'];

const BARE = new RegExp(`^<(${INLINE_MARK_TAGS.join('|')})>$`, 'iu');
const WITH_ATTRIBUTES = /^<(mark|span)(\s[^>]*)>$/iu;
const close = (tag) => new RegExp(`^</${tag}\\s*>$`, 'iu');
const anyOpening = (tag) => new RegExp(`^<${tag}(?:\\s[^>]*)?>$`, 'iu');

/** The mark an opening tag stands for (`<sub>`, `<mark data-color="blue">`, `<span data-color="red">`), or null. */
export function readOpening(html) {
	const value = String(html ?? '').trim();
	const bare = BARE.exec(value);
	if (bare) return { tag: bare[1].toLowerCase(), color: '' };
	const tagged = WITH_ATTRIBUTES.exec(value);
	if (!tagged) return null;
	const tag = tagged[1].toLowerCase();
	const color = colorIn(tagged[2]);
	// Someone else's span (a hand-drawn mark's, any other) is not a colour.
	if (tag === 'span' && !color) return null;
	return { tag, color };
}

/** The inline marks in one list of words, and in the words inside them. */
function marked(children) {
	const out = [];
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		const open = child.type === 'html' ? readOpening(child.value) : null;
		if (!open) {
			out.push(child);
			continue;
		}
		const { tag, color } = open;
		const opening = anyOpening(tag);
		const closing = close(tag);
		let depth = 0;
		let end = -1;
		for (let next = index + 1; next < children.length; next++) {
			const node = children[next];
			if (node.type !== 'html') continue;
			const value = node.value.trim();
			if (opening.test(value)) depth++;
			else if (closing.test(value)) {
				if (depth === 0) {
					end = next;
					break;
				}
				depth--;
			}
		}
		if (end < 0) {
			out.push(child);
			continue;
		}
		const properties = color ? { dataColor: color, style: colorStyle(tag, color) } : {};
		out.push({ type: 'inlineMark', tag, ...(color ? { color } : {}), data: { hName: tag, hProperties: properties }, children: marked(children.slice(index + 1, end)) });
		index = end;
	}
	return out;
}

// From Ramet: packages/shared/src/md-dialect/inline.ts (`pairEqualsHighlight`)
/**
 * Obsidian's `==highlight==`: two `==` among the words of one paragraph, the opening one not before a space, the closing
 * one not after one (`a == b` is no highlight), as `<mark>`. One left alone stays as it was.
 */
function splitEquals(children) {
	const out = [];
	children.forEach((node, index) => {
		if (node.type !== 'text' || !node.value.includes('==')) {
			out.push(node);
			return;
		}
		const parts = node.value.split('==');
		parts.forEach((part, at) => {
			if (at > 0) {
				const before = parts[at - 1];
				const hasBefore = before !== '' || at > 1 || index > 0;
				const hasAfter = part !== '' || at < parts.length - 1 || index < children.length - 1;
				out.push({ type: '==', canOpen: hasAfter && !/^\s/u.test(part), canClose: hasBefore && !/\s$/u.test(before) });
			}
			if (part) out.push({ type: 'text', value: part });
		});
	});
	return out;
}

function mergeText(nodes) {
	const out = [];
	for (const node of nodes) {
		const last = out[out.length - 1];
		if (node.type === 'text' && last?.type === 'text') out[out.length - 1] = { type: 'text', value: last.value + node.value };
		else out.push(node);
	}
	return out;
}

function pairEquals(children) {
	if (!children.some((child) => child.type === 'text' && child.value.includes('=='))) return children;
	const tokens = splitEquals(children);
	const out = [];
	for (let index = 0; index < tokens.length; index++) {
		const token = tokens[index];
		if (token.type !== '==') {
			out.push(token);
			continue;
		}
		const end = token.canOpen ? tokens.findIndex((other, at) => at > index && other.type === '==' && other.canClose) : -1;
		if (end > index + 1) {
			const inside = tokens.slice(index + 1, end).map((other) => (other.type === '==' ? { type: 'text', value: '==' } : other));
			out.push({ type: 'inlineMark', tag: 'mark', marker: '==', data: { hName: 'mark', hProperties: {} }, children: mergeText(inside) });
			index = end;
			continue;
		}
		out.push({ type: 'text', value: '==' });
	}
	return mergeText(out);
}

function readMarks(node) {
	if (!Array.isArray(node.children)) return;
	if (node.children.some((child) => child.type === 'html')) node.children = marked(node.children);
	if (node.type !== 'inlineCode') node.children = pairEquals(node.children);
	for (const child of node.children) readMarks(child);
}

function writeMark(node, _parent, state, info) {
	const tracker = state.createTracker(info);
	const exit = state.enter('phrasing');
	// Read (or typed) as `==…==`: written so again, as `**…**` stays `**…**`.
	const equals = node.tag === 'mark' && node.marker && !node.color;
	let value = tracker.move(equals ? '==' : openingTag(node.tag, node.color));
	value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: equals ? '=' : '<' }));
	value += tracker.move(equals ? '==' : `</${node.tag}>`);
	exit();
	return value;
}

export default function remarkInlineMarks() {
	const data = this.data();
	// A transform of the reading, not a plugin after it: the editor's own clean-ups run first otherwise and take HTML apart.
	(data.fromMarkdownExtensions ??= []).push({ transforms: [readMarks] });
	(data.toMarkdownExtensions ??= []).push({ handlers: { inlineMark: writeMark } });
}
