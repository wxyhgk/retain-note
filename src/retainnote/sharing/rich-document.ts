import { Schema, type Mark, type MarkSpec, type Node } from '@milkdown/prose/model';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { t } from '@blog/i18n/index.mjs';

/** Shared pages keep exact Markdown offsets. Never mount a workspace node view, load a URL
 * from the source, or interpret an HTML block in the same process as an invitation. */
function mark(tag: string, delimiter: string): MarkSpec {
	return {
		attrs: { open: { default: delimiter }, close: { default: delimiter } },
		toDOM: () => [tag, 0],
	};
}
export const schema = new Schema({
	nodes: {
		doc: { content: 'line+' },
		line: {
			content: 'text*', group: 'block', whitespace: 'pre',
			attrs: { prefix: { default: '' }, literal: { default: false } },
			toDOM(node) {
				const prefix = String(node.attrs.prefix);
				if (node.attrs.literal) return ['p', { class: 'rn-literal' }, 0];
				if (prefix.startsWith('#')) return ['h' + prefix.trim().length, 0];
				if (prefix.startsWith('>')) return ['blockquote', 0];
				if (prefix.includes('[')) {
					const done = /\[[Xx]\]/.test(prefix);
					return ['p', { class: 'rn-task' },
						['button', { type: 'button', role: 'checkbox', contenteditable: 'false', 'aria-checked': String(done), 'aria-label': t('切换待办') }, done ? '✓' : ''],
						['span', 0]];
				}
				if (prefix) return ['p', { class: 'rn-list', 'data-label': /^\d/.test(prefix) ? prefix.trim() : '•' }, 0];
				return ['p', node.content.size ? {} : { class: 'rn-blank' }, 0];
			},
		},
		text: { group: 'inline' },
	},
	marks: {
		strong: mark('strong', '**'), em: mark('em', '*'), code: mark('code', '\x60'),
		strike: mark('del', '~~'), link: mark('u', '['),
	},
});

type Part = { from: number; to: number; mark: Mark };
const names: Record<string, string> = {
	StrongEmphasis: 'strong', Emphasis: 'em', InlineCode: 'code', Strikethrough: 'strike', Link: 'link',
};
const blockPrefix = /^(?:#{1,6}|>|[-*+](?:[ \t]\[[xX ]\])?|\d{1,9}[.)])[ \t]/u;

/** Only transform complete, single-line tokens. Complex markdown (including nested
 * markup, fenced contents and embeds) stays verbatim so a neighbouring edit is lossless. */
export function richDoc(source: string): Node {
	const parts: Part[] = [];
	const literal: Array<{ from: number; to: number }> = [];
	markdownLanguage.parser.parse(source).iterate({ enter(ref) {
		const { from, to, name } = ref;
		if (['FencedCode', 'CodeBlock', 'HTMLBlock', 'Table'].includes(name)) {
			literal.push({ from, to });
			return false;
		}
		if (['Image', 'HTMLTag', 'Autolink'].includes(name)) return false;
		const kind = names[name];
		if (!kind || !schema.marks[kind]) return;
		const raw = source.slice(from, to);
		if (raw.includes('\n')) return false;
		const match = kind === 'link' ? raw.match(/^(\[)[^\]]+(\]\(.*\))$/u) : null;
		if (kind === 'link' && !match) return false;
		const size = kind === 'code' ? raw.match(/^\x60+/u)?.[0].length : kind === 'em' ? 1 : 2;
		const open = match ? match[1]! : raw.slice(0, size);
		const close = match ? match[2]! : open;
		if (raw.endsWith(close) && raw.length > open.length + close.length) {
			parts.push({ from, to, mark: schema.marks[kind].create({ open, close }) });
		}
		return false;
	} });
	let start = 0, part = 0, block = 0;
	const lines = source.split('\n').map(line => {
		const end = start + line.length;
		while (literal[block] && literal[block]!.to <= start) block++;
		const verbatim = !!literal[block] && literal[block]!.from <= end;
		const prefix = verbatim ? '' : line.match(blockPrefix)?.[0] ?? '';
		const content: Node[] = [];
		let at = start + prefix.length;
		while (parts[part] && parts[part]!.from < end) {
			const { from, to, mark } = parts[part++]!;
			if (from < at || to > end) continue;
			if (at < from) content.push(schema.text(source.slice(at, from)));
			content.push(schema.text(source.slice(from + mark.attrs.open.length, to - mark.attrs.close.length), [mark]));
			at = to;
		}
		if (at < end) content.push(schema.text(source.slice(at, end)));
		start = end + 1;
		return schema.nodes.line!.create({ prefix, literal: verbatim }, content);
	});
	const doc = schema.nodes.doc!.create(null, lines);
	if (project(doc).source === source) return doc;
	// Adjacent identical marks can be fused by the schema. Keep the original characters.
	return schema.nodes.doc!.create(null, source.split('\n').map(line =>
		schema.nodes.line!.create(null, line ? schema.text(line) : undefined)));
}

type Span = { pm: number; md: number; length: number };

function locate(spans: Span[], key: 'md' | 'pm', position: number, left = false) {
	const other = key === 'md' ? 'pm' : 'md';
	let lower = 0, upper = spans.length;
	while (lower < upper) {
		const middle = (lower + upper) >>> 1;
		const offset = spans[middle]![key];
		if (offset < position || (!left && offset === position)) lower = middle + 1;
		else upper = middle;
	}
	const span = spans[Math.max(0, lower - 1)]!;
	if (position > span[key] + span.length && spans[lower] && !left) return spans[lower]![other];
	return span[other] + Math.min(span.length, Math.max(0, position - span[key]));
}

export function project(doc: Node) {
	const spans: Span[] = [];
	let source = '';
	doc.forEach((line, offset, index) => {
		if (index) source += '\n';
		source += line.attrs.prefix;
		if (!line.content.size) spans.push({ pm: offset + 1, md: source.length, length: 0 });
		line.forEach((text, at) => {
			for (const mark of text.marks) source += mark.attrs.open;
			spans.push({ pm: offset + 1 + at, md: source.length, length: text.nodeSize });
			source += text.text;
			for (const mark of [...text.marks].reverse()) source += mark.attrs.close;
		});
	});
	return {
		source,
		pm: (position: number, left?: boolean) => locate(spans, 'md', position, left),
		md: (position: number, left?: boolean) => locate(spans, 'pm', position, left),
	};
}
