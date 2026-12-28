import { groupCallouts } from '@blog/markdown/callouts/callouts.mjs';
import { pageBlockOf } from '@blog/markdown/articles/page-blocks.mjs';
import { parseArticle } from '@blog/markdown/syntax.mjs';

import { groupColumns, groupToggles } from './html-blocks.ts';

/**
 * An article's body as the blocks the editor shows: a list and its items, a quote, a toggle and what is in it…, each
 * with where it is in the Markdown (its own start and end, not the blank lines after it), so that one can be changed
 * and the rest left byte for byte (block-edits.ts).
 */

export type BlockType =
	| 'paragraph' | 'heading' | 'list' | 'list_item' | 'quote' | 'callout' | 'toggle' | 'columns' | 'column'
	| 'table' | 'code' | 'math' | 'image' | 'file' | 'page_link' | 'divider' | 'toc' | 'database'
	| 'footnote_def' | 'link_def' | 'raw';

export type MdNode = {
	type: string;
	value?: string;
	children?: MdNode[];
	position?: { start: { offset?: number }; end: { offset?: number } };
	[key: string]: unknown;
};

export type BlockNode = {
	type: BlockType | 'root';
	/** Where it is in the body: from its first character to after its last. */
	from: number;
	to: number;
	parent: BlockNode | null;
	/** The blocks in it, of a block that holds blocks; null for any other. */
	children: BlockNode[] | null;
	/** What it says, where it is left out: a block that holds blocks, without them. Two that read the same have the same. */
	means: string;
	/** As it was read. */
	read: MdNode;
	/** The page a `page_link` goes to. */
	page?: string;
};

const HOLDS: Record<string, BlockType> = {
	list: 'list', listItem: 'list_item', blockquote: 'quote', callout: 'callout', toggle: 'toggle', columns: 'columns', column: 'column', footnoteDefinition: 'footnote_def',
};
const PLAIN: Record<string, BlockType> = {
	paragraph: 'paragraph', heading: 'heading', table: 'table', code: 'code', math: 'math', thematicBreak: 'divider', definition: 'link_def',
};
/** Where it is, how it is drawn, whether blank lines part it, a toggle's first lines letter for letter: none of them what a block says. */
const NOT_MEANING = new Set(['position', 'data', 'spread', 'gap', 'titleNodes', 'head']);

function meaning(node: MdNode, without?: 'children'): string {
	return JSON.stringify(node, function (key, value) {
		if (NOT_MEANING.has(key) || (without && key === 'children' && this === node)) return undefined;
		return typeof value === 'string' ? value.replace(/\r\n?/gu, '\n') : value;
	});
}

/** The words of a node, as they read. */
export function wordsOf(node: MdNode): string {
	if (node.type === 'break') return '\n';
	if (typeof node.value === 'string') return node.value;
	return (node.children ?? []).map(wordsOf).join('');
}

/** What a paragraph that is one thing alone is. */
function paragraphType(node: MdNode, definitions: ReadonlyMap<string, string>): { type: BlockType; page?: string } {
	const page = pageBlockOf(node, definitions);
	if (page) return { type: 'page_link', page };
	const parts = (node.children ?? []).filter((child) => !(child.type === 'text' && !child.value?.trim()));
	if (parts.length && parts.every((child) => child.type === 'text') && /^\s*\[toc\]\s*$/iu.test(wordsOf(node))) return { type: 'toc' };
	const only = parts.length === 1 ? parts[0]! : null;
	if (only?.type === 'image' || only?.type === 'imageReference') return { type: 'image' };
	if (only?.type === 'link' && /^(?:\.\/)?(?:assets|img|files)\//u.test(String(only.url ?? ''))) return { type: 'file' };
	return { type: 'paragraph' };
}

/** Where the first paragraph of a callout starts once its marker's line is taken out. */
function afterMarkerLine(body: string, at: number): number {
	const line = /^[^\r\n]*(?:\r\n|\r|\n)[ \t>]*/u.exec(body.slice(at));
	return at + (line?.[0].length ?? 0);
}

/** The body read as its blocks. */
export function readBlockTree(body: string): BlockNode {
	const tree = parseArticle(body) as unknown as MdNode;
	groupToggles(tree);
	groupColumns(tree);
	// The first paragraph of a callout holds its marker's line until the callout is one.
	const whole = new Map<MdNode, number>();
	const mark = (node: MdNode): void => {
		const first = node.type === 'blockquote' ? node.children?.[0] : undefined;
		if (first?.type === 'paragraph') whole.set(first, first.position!.start.offset!);
		node.children?.forEach(mark);
	};
	mark(tree);
	groupCallouts(tree as Parameters<typeof groupCallouts>[0], body);
	const definitions = new Map<string, string>();
	const define = (node: MdNode): void => {
		if (node.type === 'definition' && !definitions.has(String(node.identifier))) definitions.set(String(node.identifier), String(node.url ?? ''));
		node.children?.forEach(define);
	};
	define(tree);

	const take = (node: MdNode, parent: BlockNode | null): BlockNode => {
		const holds = node === tree ? 'root' : HOLDS[node.type];
		const from = node.position?.start.offset ?? 0;
		const to = node.position?.end.offset ?? 0;
		if (!holds) {
			const special = node.type === 'paragraph' ? paragraphType(node, definitions) : node.type === 'code' && /^database$/iu.test(String(node.lang ?? '')) ? { type: 'database' as const } : null;
			return { type: PLAIN[node.type] ?? 'raw', ...special, from, to, parent, children: null, means: meaning(node), read: node };
		}
		const block: BlockNode = { type: holds, from, to, parent, children: [], means: meaning(node, 'children'), read: node };
		// One put in for a block with nothing in it (an empty toggle) is nowhere in the file.
		block.children = (node.children ?? []).filter((child) => child.position).map((child) => take(child, block));
		const first = block.children[0];
		if (holds === 'callout' && first && whole.has(first.read)) first.from = afterMarkerLine(body, whole.get(first.read)!);
		// In a quote, the parser has a list end after the blank lines that follow it.
		if (first && (holds === 'list' || holds === 'list_item' || holds === 'footnote_def')) block.to = block.children.at(-1)!.to;
		if (holds === 'column' && first) {
			block.from = first.from;
			block.to = block.children.at(-1)!.to;
		}
		return block;
	};
	const root = take(tree, null);
	root.from = 0;
	root.to = body.length;
	return root;
}

/** Every block under `node`, each before those in it. */
export function* blocksIn(node: BlockNode): Generator<BlockNode> {
	for (const child of node.children ?? []) {
		yield child;
		yield* blocksIn(child);
	}
}

/** A block of one paragraph and nothing else (`- 甲`, `> 引用`): told and changed as one, the paragraph not by itself. */
export function isSimple(node: BlockNode): boolean {
	return ['list_item', 'quote', 'callout', 'footnote_def'].includes(node.type) && node.children!.length <= 1 && (node.children![0]?.children ?? null) === null
		&& (!node.children!.length || node.children![0]!.read.type === 'paragraph');
}

/**
 * What comes before a block's lines after its first, in the file: the `>` of the quotes it is in and the spaces under
 * the marks of the lists; empty at the top level.
 */
export function linePrefix(body: string, at: number): string {
	const line = Math.max(body.lastIndexOf('\n', at - 1), body.lastIndexOf('\r', at - 1)) + 1;
	return at === 0 ? '' : body.slice(line, at)
		.replace(/((?:[-*+]|\d+[.)])[ \t]+)\[[ xX]\][ \t]+$/u, '$1')
		.replace(/\[\^[^\]]+\]:[ \t]*/u, '    ')
		.replace(/[^>\s]/gu, ' ');
}

/** A block's Markdown by itself: without what the quotes and lists around it put before its lines, `\n` for every line end. `at[i]`: where its character i is in the body. */
export function ownText(body: string, node: { from: number; to: number }): { text: string; at: number[] } {
	const prefix = linePrefix(body, node.from);
	const at: number[] = [];
	let text = '';
	let cursor = node.from;
	while (cursor < node.to) {
		const char = body[cursor]!;
		at.push(cursor);
		if (char !== '\n' && char !== '\r') {
			text += char;
			cursor += 1;
			continue;
		}
		text += '\n';
		cursor += char === '\r' && body[cursor + 1] === '\n' ? 2 : 1;
		for (const sign of prefix) {
			if (sign === '>') {
				const quoted = /^ {0,3}>/u.exec(body.slice(cursor, cursor + 4));
				if (!quoted) break;
				cursor += quoted[0].length;
			} else if (body[cursor] === ' ' || body[cursor] === '\t') cursor += 1;
			// A quote's `>` may have no space after it.
			else if (body[cursor] === '>' ) continue;
			else break;
			if (cursor >= node.to) break;
		}
	}
	at.push(node.to);
	return { text, at };
}
