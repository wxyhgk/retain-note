import type { MilkdownPlugin } from '@milkdown/ctx';
import { setClipboardPlace } from '@milkdown/kit/plugin/clipboard';
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@milkdown/prose/model';
import { Plugin, TextSelection, type Transaction } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { isFormulaBlock } from '../math/formula-block.ts';

/**
 * What is pasted, fitted to where it goes (the author's rules, docs/features/editor.md 复制和粘贴):
 * - in a table's cell, blocks are one line of words in the cell (a molecule its source as code, a formula block a
 *   formula in the line, paragraphs one under another by line breaks): the table is not split round them;
 * - in a heading, words go in the heading; blocks go under it, the heading kept whole;
 * - pasted into a line (not on one of its own), only a paragraph runs into it: a heading, a code block, a formula or a
 *   block drawn whole at either end of what is pasted stays a block (the line is split round it), not words of the
 *   line, and the rest of the line does not run into it.
 * In code and in a formula's source what is pasted is its plain text (the editor's own handling: not here).
 */

/** A block's line of words, for a table's cell or a heading; null: as the default does it (blockLine). */
export type BlockLine = (node: ProseMirrorNode) => string | null;

let blockLine: BlockLine = () => null;

/** How the plugins' blocks are put in a line (a molecule's source, a chart's title): `RetainNoteBlock.clipboard.text`. */
export function setBlockLine(line: BlockLine): void {
	blockLine = line;
}

/** The table's cell, or the heading, the caret is in, if it is. */
function placeOf($from: ResolvedPos): { kind: 'cell' | 'heading'; depth: number } | null {
	for (let depth = $from.depth; depth > 0; depth--) {
		const role = $from.node(depth).type.spec.tableRole;
		if (role === 'cell' || role === 'header_cell') return { kind: 'cell', depth };
	}
	if ($from.parent.type.name === 'heading') return { kind: 'heading', depth: $from.depth };
	return null;
}

/** The slice's one block of text, when that is all it is (words, or one paragraph or heading): its inline content. */
function wordsOf(slice: Slice): Fragment | null {
	const { content } = slice;
	if (content.childCount !== 1) return content.childCount && content.firstChild!.isInline ? content : null;
	const only = content.firstChild!;
	if (only.isInline) return content;
	return only.isTextblock && !only.type.spec.code ? only.content : null;
}

/** The text of a code block as one line (its lines between spaces). */
const oneLine = (text: string) => text.replace(/\s*\n\s*/gu, ' ').trim();

/** Blocks as one line of words: each block's own, one under another (line breaks between). */
export function blocksAsLine(content: Fragment, schema: Schema): Fragment {
	const pieces: ProseMirrorNode[][] = [];
	const add = (nodes: ProseMirrorNode[]) => {
		if (nodes.length) pieces.push(nodes);
	};
	const code = schema.marks.inlineCode;
	const asCode = (text: string): ProseMirrorNode[] => (text ? [schema.text(text, code ? [code.create()] : [])] : []);
	const walk = (node: ProseMirrorNode) => {
		if (node.isInline) {
			add([node]);
			return;
		}
		const line = blockLine(node);
		if (line !== null) {
			add(asCode(line));
			return;
		}
		if (node.type.spec.code) {
			if (isFormulaBlock(node)) {
				const math = schema.nodes.math_inline;
				add(math ? [math.create({ value: oneLine(node.textContent) })] : [schema.text(`$${oneLine(node.textContent)}$`)]);
			} else add(asCode(oneLine(node.textContent)));
			return;
		}
		if (node.isTextblock) {
			const inline: ProseMirrorNode[] = [];
			node.content.forEach((child) => inline.push(child));
			add(inline);
			return;
		}
		if (node.type.spec.tableRole === 'row') {
			const cells: string[] = [];
			node.forEach((cell) => cells.push(oneLine(cell.textContent)));
			add(cells.join(' | ') ? [schema.text(cells.join(' | '))] : []);
			return;
		}
		if (node.type.name === 'figure_image' && schema.nodes.image) {
			add([schema.nodes.image.create({ src: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title ?? '' })]);
			return;
		}
		if (node.isLeaf) {
			add(node.textContent ? asCode(oneLine(node.textContent)) : []);
			return;
		}
		node.forEach(walk);
	};
	content.forEach(walk);
	const lineBreak = schema.nodes.hardbreak;
	const nodes: ProseMirrorNode[] = [];
	pieces.forEach((piece, index) => {
		if (index) nodes.push(lineBreak ? lineBreak.create() : schema.text(' '));
		nodes.push(...piece);
	});
	return Fragment.from(nodes);
}

/** Words put where the selection is, the caret after them. */
function insertWords(view: EditorView, words: Fragment): Transaction {
	const { tr } = view.state;
	tr.replaceSelection(new Slice(words, 0, 0));
	return tr.scrollIntoView();
}

/**
 * `slice` put in as the rules above say, when the caret is in a table's cell or a heading; false for anywhere else
 * (the clipboard's own handling then).
 */
export function placePasted(view: EditorView, slice: Slice): boolean {
	const { $from } = view.state.selection;
	if ($from.parent.type.spec.code) return false;
	const place = placeOf($from);
	if (!place) return false;
	const words = wordsOf(slice);
	if (words) {
		// Words in a heading or a cell: as they would go anyway, but one heading pasted in a heading is its words.
		if (slice.content.childCount === 1 && !slice.content.firstChild!.isInline) {
			view.dispatch(insertWords(view, words));
			return true;
		}
		return false;
	}
	const { schema } = view.state;
	if (place.kind === 'cell') {
		view.dispatch(insertWords(view, blocksAsLine(slice.content, schema)));
		return true;
	}
	// Under the heading, whole: what was selected in it taken out first.
	const content = closed(slice).content;
	let tr = view.state.tr;
	if (!view.state.selection.empty) tr = tr.deleteSelection();
	const after = tr.mapping.map($from.after(place.depth));
	tr = tr.insert(after, content);
	tr = tr.setSelection(TextSelection.near(tr.doc.resolve(after + content.size), -1));
	view.dispatch(tr.scrollIntoView());
	return true;
}

/** The slice with nothing left open at its ends (its blocks whole). */
function closed(slice: Slice): Slice {
	if (!slice.openStart && !slice.openEnd) return slice;
	return new Slice(slice.content, 0, 0);
}

/** Whether a node, open at an end of what is pasted, would run into the line there: only a paragraph should. */
const staysWhole = (node: ProseMirrorNode) => (node.isTextblock && node.type.name !== 'paragraph') || Boolean(node.type.spec.code) || node.isAtom;

/**
 * Blocks pasted, from a page or an AI's answer: a heading, code, a formula or a block drawn whole at either end is
 * closed there (pasted as a block, the line split round it), not run into the line it is pasted into. One block alone
 * is left open (words from inside a heading or code are words).
 */
export function closeWholeEnds(slice: Slice): Slice {
	if (slice.content.childCount < 2) return slice;
	let { openStart, openEnd } = slice;
	let node: ProseMirrorNode | null = slice.content.firstChild;
	for (let depth = 1; depth <= openStart && node; depth++) {
		if (staysWhole(node)) {
			openStart = depth - 1;
			break;
		}
		node = node.firstChild;
	}
	node = slice.content.lastChild;
	for (let depth = 1; depth <= openEnd && node; depth++) {
		if (staysWhole(node)) {
			openEnd = depth - 1;
			break;
		}
		node = node.lastChild;
	}
	return openStart === slice.openStart && openEnd === slice.openEnd ? slice : new Slice(slice.content, openStart, openEnd);
}

/**
 * Columns of which only some is pasted (a block of one column, copied with what holds it): its blocks, not columns of
 * one column, which are none (two at least: ProseMirror failed on them, and nothing was pasted).
 */
export function unwrapLoneColumn(slice: Slice): Slice {
	const lone = (node: ProseMirrorNode | null | undefined) => node?.type.name === 'columns' && node.childCount < 2;
	const { content } = slice;
	if (!content.childCount || (!lone(content.firstChild) && !lone(content.lastChild))) return slice;
	const nodes: ProseMirrorNode[] = [];
	let { openStart, openEnd } = slice;
	content.forEach((node, _offset, index) => {
		if (!lone(node)) {
			nodes.push(node);
			return;
		}
		node.forEach((column) => column.forEach((block) => nodes.push(block)));
		if (index === 0) openStart = Math.max(0, openStart - 2);
		if (index === content.childCount - 1) openEnd = Math.max(0, openEnd - 2);
	});
	return new Slice(Fragment.from(nodes), openStart, openEnd);
}

/** The editor's pastes fitted to where they go: the clipboard's placing (cells, headings) and its slices' ends. */
export const pasteFitPlugins: MilkdownPlugin[] = [
	$prose((ctx) => {
		setClipboardPlace(ctx, placePasted);
		return new Plugin({ props: { transformPasted: (slice) => closeWholeEnds(unwrapLoneColumn(slice)) } });
	}),
];
