/**
 * Highlight, underline, superscript, subscript and keys, written as the HTML that GitHub,
 * Typora and the blog all show (`<mark>`, `<u>`, `<sup>`, `<sub>`, `<kbd>`).
 *
 * Read, a tag and its closing tag among the words of one paragraph (`H<sub>2</sub>O`) become
 * one `inlineMark` node around what is between them, so the editor can show and edit it as
 * marked words; written, the node is the two tags around its words again. A tag left open,
 * or closed in another paragraph, stays HTML as it was. `data.hName` makes the node the same
 * element in HTML, should a page be drawn from it.
 */

export const INLINE_MARK_TAGS = ['mark', 'u', 'sup', 'sub', 'kbd'];

const OPEN = new RegExp(`^<(${INLINE_MARK_TAGS.join('|')})>$`, 'iu');
const close = (tag) => new RegExp(`^</${tag}\\s*>$`, 'iu');

/** The inline marks in one list of words, and in the words inside them. */
function marked(children) {
	const out = [];
	for (let index = 0; index < children.length; index++) {
		const child = children[index];
		const open = child.type === 'html' ? OPEN.exec(child.value.trim()) : null;
		if (!open) {
			out.push(child);
			continue;
		}
		const tag = open[1].toLowerCase();
		const closing = close(tag);
		let depth = 0;
		let end = -1;
		for (let next = index + 1; next < children.length; next++) {
			const node = children[next];
			if (node.type !== 'html') continue;
			const value = node.value.trim();
			if (OPEN.exec(value)?.[1].toLowerCase() === tag) depth++;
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
		out.push({ type: 'inlineMark', tag, data: { hName: tag }, children: marked(children.slice(index + 1, end)) });
		index = end;
	}
	return out;
}

function readMarks(node) {
	if (!Array.isArray(node.children)) return;
	if (node.children.some((child) => child.type === 'html')) node.children = marked(node.children);
	for (const child of node.children) readMarks(child);
}

function writeMark(node, _parent, state, info) {
	const tracker = state.createTracker(info);
	const exit = state.enter('phrasing');
	let value = tracker.move(`<${node.tag}>`);
	value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: '<' }));
	value += tracker.move(`</${node.tag}>`);
	exit();
	return value;
}

export default function remarkInlineMarks() {
	const data = this.data();
	// A transform of the reading, not a plugin after it: the editor's own clean-ups run first otherwise and take HTML apart.
	(data.fromMarkdownExtensions ??= []).push({ transforms: [readMarks] });
	(data.toMarkdownExtensions ??= []).push({ handlers: { inlineMark: writeMark } });
}
