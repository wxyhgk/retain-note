import type { Node as ProseNode } from '@milkdown/prose/model';
import { Selection, SelectionRange, TextSelection, type EditorState } from '@milkdown/prose/state';
import type { Mappable } from '@milkdown/prose/transform';

import { containerBlock, isContainerTitle } from './containers.ts';
import { foldedSectionOver } from './heading-fold.ts';
import { endWithSections, isToggleHeading } from './heading-sections.ts';

function topBlock(doc: ProseNode, pos: number): { pos: number; node: ProseNode } | null {
	if (!doc.childCount) return null;
	const clamped = Math.max(0, Math.min(pos, doc.content.size));
	const inside = clamped === doc.content.size ? clamped - 1 : clamped;
	const $pos = doc.resolve(inside);
	if ($pos.depth < 1) {
		const after = doc.nodeAt(clamped);
		return after?.isBlock ? { pos: clamped, node: after } : null;
	}
	return { pos: $pos.before(1), node: $pos.node(1) };
}

const LIST = new Set(['bullet_list', 'ordered_list']);

/** Holds blocks across the page (columns): what is in it is one of its columns, not a block to be picked. */
const sideBySide = (node: ProseNode): boolean => containerBlock(node.type.name)?.holds === 'side-by-side';

export type BlockSpan = {
	from: number;
	to: number;
	anchor: number;
	head: number;
};

/**
 * The block a pointer is aiming at. List items and quotes stay whole; a
 * block at its own start (as a handle names it) is that block, in a quote
 * too. In a column, the block of it; between columns, the columns whole.
 * Anywhere else, the block is the top-level node.
 */
export function selectableBlock(doc: ProseNode, pos: number): { pos: number; node: ProseNode } | null {
	if (!doc.childCount) return null;
	const clamped = Math.max(0, Math.min(pos, doc.content.size));
	const $at = doc.resolve(clamped);
	const after = $at.nodeAfter;
	// A toggle's title is no block of its own: its toggle.
	if (isContainerTitle(after)) return { pos: $at.before($at.depth), node: $at.parent };
	if ($at.depth && sideBySide($at.parent)) return { pos: $at.before($at.depth), node: $at.parent };
	if (after && LIST.has(after.type.name) && after.firstChild) {
		return { pos: clamped + 1, node: after.firstChild };
	}
	if (after?.isBlock && !LIST.has(after.type.name)) {
		if ($at.parent.type.name === 'list_item') return { pos: $at.before($at.depth), node: $at.parent };
		// A block in a quote, named by its own place (its handle): that block, as in a callout. Aimed at
		// from inside its text (below), the quote whole.
		for (let depth = $at.depth; depth >= 1; depth -= 1) {
			const parent = $at.node(depth);
			if (parent.type.name === 'table') return { pos: $at.before(depth), node: parent };
		}
		return { pos: clamped, node: after };
	}
	const inside = clamped === doc.content.size ? clamped - 1 : clamped;
	const $pos = doc.resolve(Math.max(0, inside));
	if (isContainerTitle($pos.parent)) return { pos: $pos.before(-1), node: $pos.node(-1) };
	for (let depth = $pos.depth; depth >= 1; depth -= 1) {
		const node = $pos.node(depth);
		const name = node.type.name;
		if (name === 'list_item' || name === 'blockquote' || name === 'table') {
			return { pos: $pos.before(depth), node };
		}
		if (sideBySide(node) || (depth >= 2 && sideBySide($pos.node(depth - 2)))) return { pos: $pos.before(depth), node };
	}
	if ($pos.depth >= 1) return { pos: $pos.before(1), node: $pos.node(1) };
	return topBlock(doc, clamped);
}

/** The blocks holding `a` and `b` in the column both are in, if they are; else at the top of the page. */
function besideEachOther(doc: ProseNode, a: number, b: number): [ReturnType<typeof topBlock>, ReturnType<typeof topBlock>] {
	const $a = doc.resolve(a);
	const $b = doc.resolve(b);
	let depth = $a.sharedDepth(b);
	while (depth > 0 && !sideBySide($a.node(depth - 1))) depth -= 1;
	if (!depth) return [topBlock(doc, a), topBlock(doc, b)];
	const at = ($pos: typeof $a) => {
		const pos = $pos.depth > depth ? $pos.before(depth + 1) : $pos.pos;
		const node = doc.nodeAt(pos);
		return node && { pos, node };
	};
	return [at($a), at($b)];
}

/** Inclusive block span. A drag that crosses a list boundary selects the whole list; a toggle heading takes what it holds. */
export function blockSpan(doc: ProseNode, anchorPos: number, headPos: number): BlockSpan | null {
	let anchor = selectableBlock(doc, anchorPos);
	let head = selectableBlock(doc, headPos);
	if (!anchor || !head) return null;
	const $anchor = doc.resolve(anchor.pos);
	const $head = doc.resolve(head.pos);
	if ($anchor.depth !== $head.depth || $anchor.start($anchor.depth) !== $head.start($head.depth)) {
		[anchor, head] = besideEachOther(doc, anchor.pos, head.pos);
		if (!anchor || !head) return null;
	}
	const from = Math.min(anchor.pos, head.pos);
	const endPos = Math.max(anchor.pos, head.pos);
	const end = doc.nodeAt(endPos);
	if (!end) return null;
	return { from, to: endWithSections(doc, from, endPos + end.nodeSize), anchor: anchor.pos, head: head.pos };
}

/**
 * Where the blocks picked themselves end: a toggle heading picked last, at its own words' end, not at its section's (which
 * goes with it when it is moved, copied or deleted). What only the heading takes: its colour, its kind, words typed.
 */
export function pickedEnd(selection: Selection): number {
	const doc = selection.$from.doc;
	const last = Math.max(selection.anchor, selection.head);
	const node = selection instanceof BlockRangeSelection ? doc.nodeAt(last) : null;
	return isToggleHeading(node) ? last + node!.nodeSize : selection.to;
}

/** `from`–`to`, or the whole list when it is all of a list's items. */
export function coveredRange(doc: ProseNode, from: number, to: number): { from: number; to: number } {
	const $from = doc.resolve(from);
	const $to = doc.resolve(to);
	if ($from.depth < 1 || !$from.sameParent($to)) return { from, to };
	const parent = $from.parent;
	if (!LIST.has(parent.type.name)) return { from, to };
	if ($from.parentOffset !== 0 || $to.parentOffset !== parent.content.size) return { from, to };
	const pos = $from.before($from.depth);
	return { from: pos, to: pos + parent.nodeSize };
}

/**
 * Blocks selected from the margin or from blank space.
 * The browser text highlight stays hidden; decorations paint the blocks.
 */
export class BlockRangeSelection extends Selection {
	constructor(doc: ProseNode, anchor: number, head: number) {
		const span = blockSpan(doc, anchor, head);
		if (!span) throw new RangeError('invalid block range');
		super(doc.resolve(span.anchor), doc.resolve(span.head), [
			new SelectionRange(doc.resolve(span.from), doc.resolve(span.to)),
		]);
	}

	static tryCreate(doc: ProseNode, anchor: number, head: number): BlockRangeSelection | null {
		if (!blockSpan(doc, anchor, head)) return null;
		return new BlockRangeSelection(doc, anchor, head);
	}

	override eq(other: Selection): boolean {
		return other instanceof BlockRangeSelection && other.anchor === this.anchor && other.head === this.head;
	}

	override map(doc: ProseNode, mapping: Mappable): Selection {
		return (
			BlockRangeSelection.tryCreate(doc, mapping.map(this.anchor), mapping.map(this.head)) ??
			TextSelection.near(doc.resolve(Math.max(0, Math.min(mapping.map(this.anchor), doc.content.size))))
		);
	}

	override toJSON(): { type: string; anchor: number; head: number } {
		return { type: 'block-range', anchor: this.anchor, head: this.head };
	}

	static fromJSON(doc: ProseNode, json: { anchor: number; head: number }): BlockRangeSelection {
		const selection = BlockRangeSelection.tryCreate(doc, json.anchor, json.head);
		if (!selection) throw new RangeError('invalid block range');
		return selection;
	}

	override getBookmark(): BlockRangeBookmark {
		return new BlockRangeBookmark(this.anchor, this.head);
	}
}

BlockRangeSelection.prototype.visible = false;

try {
	Selection.jsonID('block-range', BlockRangeSelection);
} catch (error) {
	if (!(error instanceof RangeError)) throw error;
}

class BlockRangeBookmark {
	readonly anchor: number;
	readonly head: number;

	constructor(anchor: number, head: number) {
		this.anchor = anchor;
		this.head = head;
	}

	map(mapping: Mappable): BlockRangeBookmark {
		return new BlockRangeBookmark(mapping.map(this.anchor), mapping.map(this.head));
	}

	resolve(doc: ProseNode): Selection {
		return (
			BlockRangeSelection.tryCreate(doc, this.anchor, this.head) ??
			TextSelection.near(doc.resolve(Math.max(0, Math.min(this.anchor, doc.content.size))))
		);
	}
}

/**
 * ⌘A once more in columns, a step out at a time: the blocks of the column `from`–`to` is in; when those are what is
 * selected, the columns whole. Null in no column: everything is next.
 */
export function widerInColumns(doc: ProseNode, from: number, to: number): BlockRangeSelection | null {
	const $from = doc.resolve(from);
	for (let depth = $from.depth; depth >= 2; depth -= 1) {
		if (!sideBySide($from.node(depth - 1)) || to > $from.end(depth)) continue;
		if (from <= $from.start(depth) && to >= $from.end(depth)) {
			const columns = $from.before(depth - 1);
			return BlockRangeSelection.tryCreate(doc, columns, columns);
		}
		const last = $from.node(depth).lastChild!;
		const lastPos = $from.end(depth) - last.nodeSize;
		// The only block a list: its items, first to last.
		return BlockRangeSelection.tryCreate(doc, $from.start(depth), LIST.has(last.type.name) ? $from.end(depth) - 1 - last.lastChild!.nodeSize : lastPos);
	}
	return null;
}

/** The block after (or before) the one at `pos`; over what a folded toggle heading hides, not into it. */
function stepBlock(state: EditorState, pos: number, direction: -1 | 1): number | null {
	const next = besideBlock(state.doc, pos, direction);
	const folded = next === null ? null : foldedSectionOver(state, next);
	if (!folded) return next;
	if (direction < 0) return folded.pos;
	return folded.end >= state.doc.resolve(folded.pos).end() ? null : (selectableBlock(state.doc, folded.end)?.pos ?? null);
}

function besideBlock(doc: ProseNode, pos: number, direction: -1 | 1): number | null {
	const block = selectableBlock(doc, pos);
	if (!block) return null;
	if (direction < 0) {
		if (block.pos === 0) return null;
		const previous = selectableBlock(doc, block.pos - 1);
		if (!previous || previous.pos === block.pos) return null;
		return previous.pos;
	}
	const after = block.pos + block.node.nodeSize;
	if (after >= doc.content.size) return null;
	const next = selectableBlock(doc, after);
	if (!next || next.pos === block.pos) return null;
	return next.pos;
}

function placeCaret(state: EditorState, pos: number, direction: -1 | 1, dispatch?: (tr: EditorState['tr']) => void): boolean {
	const selection = TextSelection.near(state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size))), direction);
	dispatch?.(state.tr.setSelection(selection).scrollIntoView());
	return true;
}

function replaceBlocks(state: EditorState, text: string, dispatch?: (tr: EditorState['tr']) => void): boolean {
	const selection = state.selection;
	if (!(selection instanceof BlockRangeSelection)) return false;
	const paragraphType = state.schema.nodes.paragraph;
	if (!paragraphType) return false;
	if (!dispatch) return true;
	const range = coveredRange(state.doc, selection.from, selection.to);
	const paragraph = paragraphType.create(null, text ? state.schema.text(text) : null);
	let tr = state.tr.replaceWith(range.from, range.to, paragraph);
	const cursor = Math.min(range.from + 1 + text.length, tr.doc.content.size);
	tr = tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView();
	dispatch(tr);
	return true;
}

/**
 * A character typed while blocks are selected: the blocks are let go of and it
 * is written at the end of the last of them (as SiYuan has it), not put in
 * their place: one key pressed by mistake loses nothing.
 */
function typeAtEnd(state: EditorState, text: string, dispatch?: (tr: EditorState['tr']) => void): boolean {
	const selection = state.selection;
	if (!(selection instanceof BlockRangeSelection)) return false;
	if (!dispatch) return true;
	const range = coveredRange(state.doc, selection.from, pickedEnd(selection));
	const end = TextSelection.near(state.doc.resolve(range.to), -1);
	let tr = state.tr;
	if (end instanceof TextSelection && end.$head.parent.inlineContent && end.head > range.from) {
		tr = tr.setSelection(end).insertText(text);
	} else {
		// The last of them holds no text (a figure): a new line after it.
		const paragraph = state.schema.nodes.paragraph?.create(null, state.schema.text(text));
		if (!paragraph) return false;
		tr = tr.insert(range.to, paragraph);
		tr = tr.setSelection(TextSelection.create(tr.doc, range.to + 1 + text.length));
	}
	dispatch(tr.scrollIntoView());
	return true;
}

/** Keyboard while whole blocks are selected. Returns false when the key belongs to text editing. */
export function blockRangeKey(
	state: EditorState,
	key: { key: string; text?: string; shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
	dispatch?: (tr: EditorState['tr']) => void,
): boolean {
	const selection = state.selection;
	if (!(selection instanceof BlockRangeSelection)) return false;
	if (key.metaKey || key.ctrlKey || key.altKey) {
		if ((key.metaKey || key.ctrlKey) && key.key.toLowerCase() === 'a' && state.doc.lastChild) {
			const range = coveredRange(state.doc, selection.from, selection.to);
			const next = widerInColumns(state.doc, range.from, range.to) ?? BlockRangeSelection.tryCreate(state.doc, 0, state.doc.content.size - state.doc.lastChild.nodeSize);
			if (!next) return false;
			dispatch?.(state.tr.setSelection(next).scrollIntoView());
			return true;
		}
		return false;
	}
	if (key.key === 'Backspace' || key.key === 'Delete') {
		if (!dispatch) return true;
		const range = coveredRange(state.doc, selection.from, selection.to);
		const deletingAll = range.from === 0 && range.to === state.doc.content.size;
		if (deletingAll) return replaceBlocks(state, '', dispatch);
		const holder = containerBlock(state.doc.resolve(range.from).parent.type.name);
		const tr = holder?.takeOut ? holder.takeOut(state.tr, range.from, range.to) : state.tr.delete(range.from, range.to);
		const caret = Math.min(tr.mapping.map(range.from, -1), tr.doc.content.size);
		dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(caret))).scrollIntoView());
		return true;
	}
	// Back to writing, as in Notion: Esc at the first block's start, ↩ at the last one's end.
	if (key.key === 'Escape') return placeCaret(state, selection.from, 1, dispatch);
	if (key.key === 'Enter') return placeCaret(state, pickedEnd(selection), -1, dispatch);
	if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
		const direction = key.key === 'ArrowUp' ? -1 : 1;
		// ⇧ grows or shrinks the selection at its head; without it, the next block on from its far edge in
		// that direction (↑ after selecting downwards goes above the first block, not into the selection).
		const from = key.shiftKey ? selection.head : direction < 0 ? Math.min(selection.anchor, selection.head) : Math.max(selection.anchor, selection.head);
		let nextHead = stepBlock(state, from, direction);
		// On past what is selected already with a toggle heading: each press grows or shrinks what is selected.
		while (key.shiftKey && nextHead !== null) {
			const span = blockSpan(state.doc, selection.anchor, nextHead);
			if (!span || span.from !== selection.from || span.to !== selection.to) break;
			nextHead = stepBlock(state, nextHead, direction);
		}
		if (nextHead == null) {
			const edge = direction < 0 ? selection.from : selection.to;
			return placeCaret(state, edge, direction, dispatch);
		}
		const anchor = key.shiftKey ? selection.anchor : nextHead;
		const next = BlockRangeSelection.tryCreate(state.doc, anchor, nextHead);
		if (!next) return false;
		dispatch?.(state.tr.setSelection(next).scrollIntoView());
		return true;
	}
	if (key.text != null) return typeAtEnd(state, key.text, dispatch);
	if (key.key.length === 1) return typeAtEnd(state, key.key, dispatch);
	return false;
}

/**
 * What a block's handle selects (pressed, or its menu opened): the block, as
 * Esc and the margin select blocks. In blocks selected already, those: the
 * menu and the drag then take them all, as in Notion.
 */
export function selectBlockForHandle(state: EditorState, pos: number): Selection | null {
	const { selection } = state;
	const node = state.doc.nodeAt(pos);
	if (!node) return null;
	// One only held by the toggle heading selected over it is taken itself.
	if (selection instanceof BlockRangeSelection && selection.from <= pos && pos + node.nodeSize <= pickedEnd(selection)) return selection;
	return BlockRangeSelection.tryCreate(state.doc, pos, pos);
}
