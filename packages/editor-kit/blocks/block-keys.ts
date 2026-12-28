import { liftListItem } from '@milkdown/prose/schema-list';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Fragment, type Node as ProseNode } from '@milkdown/prose/model';

import { BlockRangeSelection, coveredRange, selectableBlock, widerInColumns } from './block-range.ts';
import { containerBlock, isContainerTitle } from './containers.ts';
import { besideSection, endWithSections, isToggleHeading } from './heading-sections.ts';

/**
 * Notion's keys for whole blocks:
 * - Esc selects the block being written in (then ↑↓, ⇧↑↓, ⌫ as with blocks
 *   picked from the margin; Esc or ↩ goes back to writing);
 * - ⌘⇧↑ / ⌘⇧↓ move the block (or the selected blocks) past their neighbour, and at the edge of a list, a toggle or a
 *   callout out of it;
 * - ⌘D puts a copy of it under it;
 * - `[] ` at the start of a paragraph makes it a to-do;
 * - ⌫ at the start of a list item makes it a line again;
 * - ⌘A selects the text of the block being written in, and pressed again everything (in columns first the column's
 *   blocks, then the columns);
 * - `[text](url)` typed makes a link.
 * The keys are bound in the RetainNote (src/retainnote/editor/block-key-plugins.ts). A block is what the margin and the block menu take as one: a list item,
 * a quote or a table whole, otherwise the block at the top of the page.
 */

export type Dispatch = (tr: Transaction) => void;

/** The blocks in hand, a toggle heading with what it holds: moved, copied together. */
function blocksInHand(state: EditorState): { from: number; to: number } | null {
	const range = blocksAtHand(state);
	return range && { from: range.from, to: endWithSections(state.doc, range.from, range.to) };
}

/** The blocks at hand: those selected, or the one the caret (or text selection) is in. */
function blocksAtHand(state: EditorState): { from: number; to: number } | null {
	const { selection, doc } = state;
	if (selection instanceof BlockRangeSelection) return coveredRange(doc, selection.from, selection.to);
	const first = selectableBlock(doc, selection.from);
	if (!first) return null;
	const last = selection.empty ? first : selectableBlock(doc, Math.max(selection.from, selection.to - 1));
	if (!last || last.pos === first.pos) return { from: first.pos, to: first.pos + first.node.nodeSize };
	// Text across blocks: the blocks it starts and ends in, if they are side by side in one parent.
	const $first = doc.resolve(first.pos);
	const $last = doc.resolve(last.pos);
	if (!$first.sameParent($last)) return { from: first.pos, to: first.pos + first.node.nodeSize };
	return { from: first.pos, to: last.pos + last.node.nodeSize };
}

/** The selection as it was, `shift` further on (the blocks it is in moved or were copied there). */
function shifted(selection: Selection, doc: ProseNode, shift: number): Selection {
	if (selection instanceof BlockRangeSelection) {
		return BlockRangeSelection.tryCreate(doc, selection.anchor + shift, selection.head + shift) ?? TextSelection.near(doc.resolve(selection.from + shift));
	}
	if (selection instanceof NodeSelection) return NodeSelection.create(doc, selection.from + shift);
	return TextSelection.create(doc, selection.anchor + shift, selection.head + shift);
}

const LISTS = new Set(['bullet_list', 'ordered_list']);

/**
 * Where blocks at the edge of what holds them go, moved on: out of it, past it (Notion's). An item at the end of its list
 * goes past the block next to the list, in a list of its own; one of a list under an item goes out beside that item, in
 * its list; a block at the edge of a toggle or a callout goes out beside it. Null at the page's own edge, in a column, a
 * table's cell: nowhere to go.
 */
function pastTheEdge(state: EditorState, range: { from: number; to: number }, direction: -1 | 1): { at: number; content: Fragment; inside: number } | null {
	const { doc } = state;
	const $from = doc.resolve(range.from);
	const content = doc.slice(range.from, range.to).content;
	const holder = $from.parent;
	const depth = $from.depth;
	if (!depth) return null;
	const edge = direction < 0 ? $from.before(depth) : $from.after(depth);
	if (LISTS.has(holder.type.name)) {
		const outer = $from.node(depth - 1);
		if (outer.type.name === 'list_item') return { at: direction < 0 ? $from.before(depth - 1) : $from.after(depth - 1), content, inside: 0 };
		const $edge = doc.resolve(edge);
		const next = direction < 0 ? $edge.nodeBefore : $edge.nodeAfter;
		const list = holder.type.create(holder.type.name === 'ordered_list' ? { ...holder.attrs, order: 1 } : holder.attrs, content);
		if (direction > 0 && isLastLine(doc, next)) return null;
		if (next) return { at: edge + direction * next.nodeSize, content: Fragment.from(list), inside: 1 };
		// The list itself is at the edge of what holds it: out of that, with a list of its own.
		if (depth < 2 || !leavesAtEdge(outer)) return null;
		return { at: direction < 0 ? $from.before(depth - 1) : $from.after(depth - 1), content: Fragment.from(list), inside: 1 };
	}
	return leavesAtEdge(holder) ? { at: edge, content, inside: 0 } : null;
}

/** What a block moved on at its edge goes out of: a toggle, a callout (what stacks blocks), not a column. */
const leavesAtEdge = (holder: ProseNode): boolean => containerBlock(holder.type.name)?.holds === 'stack' && holder.type.name !== 'column';

/** The empty line kept at the page's end to write on (after a list, a quote, a table): nothing is moved past it, or it would be a line of the text (`<br />`) and another put after. */
const isLastLine = (doc: ProseNode, node: ProseNode | null): boolean => node !== null && node === doc.lastChild && node.type.name === 'paragraph' && !node.childCount;

/** Moves the blocks in hand past the block before (-1) or after (1) them, keeping what is selected; at the edge of what holds them, out of it. */
export function moveBlocks(state: EditorState, direction: -1 | 1, dispatch?: Dispatch): boolean {
	const inHand = blocksInHand(state);
	if (!inHand) return false;
	// All of a list's items are the list: past what is next to it. Under an item they are items still (its line is before them).
	const covered = coveredRange(state.doc, inHand.from, inHand.to);
	const list = state.doc.nodeAt(covered.from);
	const under = state.doc.resolve(covered.from).parent.type.name === 'list_item' && list && LISTS.has(list.type.name) && covered.to === covered.from + list.nodeSize;
	const range = under ? { from: covered.from + 1, to: covered.to - 1 } : covered;
	const $from = state.doc.resolve(range.from);
	const parent = $from.parent;
	const index = $from.index();
	const end = state.doc.resolve(range.to).index($from.depth);
	// A toggle's title stays first: a block under it goes out over the toggle.
	// A toggle heading and its section, past the whole section beside it.
	if (isToggleHeading(state.doc.nodeAt(range.from)) && range.to === endWithSections(state.doc, range.from, range.from + 1) && (direction < 0 ? index > 0 : end < parent.childCount)) {
		const at = besideSection(state.doc, range.from, range.to, direction);
		if (at === null || !dispatch) return true;
		const tr = state.tr.insert(at, state.doc.slice(range.from, range.to).content);
		tr.delete(tr.mapping.map(range.from, 1), tr.mapping.map(range.to, -1));
		const landed = direction < 0 ? at : at - (range.to - range.from);
		dispatch(tr.setSelection(shifted(state.selection, tr.doc, landed - range.from)).scrollIntoView());
		return true;
	}
	const neighbour = direction < 0 ? (index > 0 && !isContainerTitle(parent.child(index - 1)) ? parent.child(index - 1) : null) : end < parent.childCount ? parent.child(end) : null;
	if (neighbour) {
		// At the page's end: nowhere to go, and the key is still taken.
		if (!dispatch || (direction > 0 && isLastLine(state.doc, neighbour))) return true;
		const blocks = state.doc.slice(range.from, range.to).content;
		const shift = direction * neighbour.nodeSize;
		const tr = state.tr.delete(range.from, range.to).insert(range.from + shift, blocks);
		dispatch(tr.setSelection(shifted(state.selection, tr.doc, shift)).scrollIntoView());
		return true;
	}
	const out = pastTheEdge(state, range, direction);
	// At the page's edge: nowhere to go, and the key is still taken.
	if (!out || !dispatch) return true;
	const { tr } = state;
	// Put in first where it goes, then taken out from where it was: what held it may go with it (a list left empty).
	tr.insert(out.at, out.content);
	const landed = out.at + out.inside;
	const from = tr.mapping.map(range.from, 1);
	const to = tr.mapping.map(range.to, -1);
	const $was = tr.doc.resolve(from);
	const steps = tr.steps.length;
	if (from === $was.start() && to === $was.end()) {
		// All it held: an empty list goes; a toggle or a callout is left with a line to write on.
		if (LISTS.has($was.parent.type.name)) tr.delete($was.before(), $was.after());
		else tr.replaceWith(from, to, state.schema.nodes.paragraph!.create());
	} else tr.delete(from, to);
	const at = tr.mapping.slice(steps).map(landed, -1);
	dispatch(tr.setSelection(shifted(state.selection, tr.doc, at - range.from)).scrollIntoView());
	return true;
}

/** Puts a copy of the blocks in hand under them; what was selected is then selected in the copy. */
export function duplicateBlocks(state: EditorState, dispatch?: Dispatch): boolean {
	const range = blocksInHand(state);
	if (!range) return false;
	if (!dispatch) return true;
	const tr = state.tr.insert(range.to, state.doc.slice(range.from, range.to).content);
	dispatch(tr.setSelection(shifted(state.selection, tr.doc, range.to - range.from)).scrollIntoView());
	return true;
}

/**
 * ⇧↑ (or ⇧↓) with the selection's head on the first (or last) line of its
 * block, as SiYuan has it: the head to the block's start (end); pressed
 * there, the blocks the selection is in, selected as blocks, which the next
 * ⇧↑ grows block by block. Without this the selection went on line by line
 * into the blocks above, as text.
 */
export function growIntoBlocks(state: EditorState, direction: -1 | 1, atEdgeLine: boolean, dispatch?: Dispatch): boolean {
	const { selection, doc } = state;
	if (!(selection instanceof TextSelection) || !atEdgeLine) return false;
	const { $head } = selection;
	if (!$head.parent.isTextblock || $head.parent.type.spec.code) return false;
	const edge = direction < 0 ? $head.start() : $head.end();
	if ($head.pos !== edge) {
		dispatch?.(state.tr.setSelection(TextSelection.create(doc, selection.anchor, edge)).scrollIntoView());
		return true;
	}
	const anchor = selectableBlock(doc, selection.anchor);
	const head = selectableBlock(doc, $head.pos);
	const blocks = anchor && head ? BlockRangeSelection.tryCreate(doc, anchor.pos, head.pos) : null;
	if (!blocks) return false;
	dispatch?.(state.tr.setSelection(blocks).scrollIntoView());
	return true;
}

/** Selects the block being written in, as a click in its margin does. */
export function selectBlockInHand(state: EditorState, dispatch?: Dispatch): boolean {
	if (state.selection instanceof BlockRangeSelection) return false;
	const range = blocksAtHand(state);
	if (!range) return false;
	const last = selectableBlock(state.doc, range.to - 1);
	const selection = BlockRangeSelection.tryCreate(state.doc, range.from, last && last.pos >= range.from ? last.pos : range.from);
	if (!selection) return false;
	dispatch?.(state.tr.setSelection(selection).scrollIntoView());
	return true;
}

/** `[] `, `[ ] ` or `[x] ` at the start of a paragraph: a to-do (in a list item, that item becomes one). */
export function todoInputRule(state: EditorState, match: RegExpMatchArray, start: number, end: number): Transaction | null {
	const $start = state.doc.resolve(start);
	if ($start.parent.type.name !== 'paragraph' || $start.parentOffset !== 0) return null;
	const checked = /x/iu.test(match[1] ?? '');
	const item = state.schema.nodes.list_item;
	const list = state.schema.nodes.bullet_list;
	if (!item || !list) return null;
	const tr = state.tr.delete(start, end);
	const holder = $start.node($start.depth - 1);
	if (holder.type === item) {
		if (holder.attrs.checked != null) return null;
		return tr.setNodeMarkup($start.before($start.depth - 1), undefined, { ...holder.attrs, checked });
	}
	const $paragraph = tr.doc.resolve(start);
	const range = $paragraph.blockRange();
	if (!range) return null;
	return tr.wrap(range, [{ type: list, attrs: { bullet: '-' } }, { type: item, attrs: { listType: 'bullet', checked } }]);
}

/** ⌫ at the start of a list item: the item is a line again (one level out, if it is in another item), not joined to the one above. */
export function unlistAtStart(state: EditorState, dispatch?: Dispatch): boolean {
	const { selection } = state;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	const { $from } = selection;
	const item = state.schema.nodes.list_item;
	if (!item || $from.parentOffset !== 0 || $from.depth < 2 || $from.node(-1).type !== item || $from.index(-1) !== 0) return false;
	return liftListItem(item)(state, dispatch);
}

/**
 * ⌘A: the text of the block being written in; if that is all selected already
 * (or there is none), every block, selected as blocks (as SiYuan has it), not
 * all the text highlighted. In a column, the column's blocks first (then,
 * pressed on, the columns, then everything: block-range.ts).
 */
export function selectTextblock(state: EditorState, dispatch?: Dispatch): boolean {
	const { selection, doc } = state;
	if (!(selection instanceof TextSelection)) return false;
	const { $from, $to } = selection;
	if (!$from.sameParent($to) || !$from.parent.isTextblock) return false;
	const start = $from.start();
	const end = $from.end();
	if (start === end || (selection.from === start && selection.to === end)) {
		const column = widerInColumns(doc, $from.pos, $to.pos);
		if (column) {
			dispatch?.(state.tr.setSelection(column));
			return true;
		}
		const all = doc.lastChild ? BlockRangeSelection.tryCreate(doc, 0, doc.content.size - doc.lastChild.nodeSize) : null;
		if (!all) return false;
		dispatch?.(state.tr.setSelection(all));
		return true;
	}
	dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, start, end)));
	return true;
}

/** `[text](url)` just typed: the text, linked (`![alt](src)`, an image, is left to the image rule). */
export function linkInputRule(state: EditorState, match: RegExpMatchArray, start: number, end: number): Transaction | null {
	const link = state.schema.marks.link;
	const [, text, href] = match;
	if (!link || !text || !href) return null;
	return state.tr.replaceWith(start, end, state.schema.text(text, [...state.doc.resolve(start + 1).marks(), link.create({ href })])).removeStoredMark(link);
}

/**
 * A click below the last block, as in Notion: the caret goes into an empty
 * paragraph at the end, the one there if the last block is one, a new one
 * otherwise.
 */
export function writeAtEnd(state: EditorState, dispatch?: Dispatch): boolean {
	const { doc, schema } = state;
	const paragraph = schema.nodes.paragraph;
	if (!paragraph) return false;
	const last = doc.lastChild;
	if (!dispatch) return true;
	if (last?.type === paragraph && last.content.size === 0) {
		dispatch(state.tr.setSelection(TextSelection.create(doc, doc.content.size - 1)).scrollIntoView());
		return true;
	}
	const tr = state.tr.insert(doc.content.size, paragraph.create());
	dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1)).scrollIntoView());
	return true;
}
