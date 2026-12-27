import type { Node as ProseNode, ResolvedPos } from '@milkdown/prose/model';
import { liftListItem, sinkListItem, splitListItem } from '@milkdown/prose/schema-list';
import { TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { liftTarget } from '@milkdown/prose/transform';

import { BlockRangeSelection, selectableBlock } from './block-range.ts';
import { containerBlock } from './containers.ts';

// Lines under lines, as Notion nests blocks, as far as Markdown can write it: Tab puts a line under the item, the quote,
// the callout or the toggle over it; ⇧Tab takes it out. Nowhere to go, the key does nothing: it wrote spaces, which the
// file had as `&#x20;`. And ↩ in a to-do.

type Dispatch = (tr: Transaction) => void;

const LISTS = new Set(['bullet_list', 'ordered_list']);

/** The caret, or text selected in one line, in a line that Tab moves: not code, nor a table's cell. */
function lineAt(state: EditorState): ResolvedPos | null {
	const { selection } = state;
	if (!(selection instanceof TextSelection) || !selection.$from.sameParent(selection.$to)) return null;
	const { $from } = selection;
	if (!$from.parent.isTextblock || $from.parent.type.spec.code || $from.depth < 1) return null;
	for (let depth = $from.depth; depth > 0; depth -= 1) if ($from.node(depth).type.name.startsWith('table')) return null;
	return $from;
}

/** Whether a line can be put in this block, or taken out of it: a quote, a callout, a toggle (not a column). */
const holdsLines = (node: ProseNode): boolean => node.type.name === 'blockquote' || (containerBlock(node.type.name)?.holds === 'stack' && node.type.name !== 'column');

/** `command` on the lines of the blocks selected, those blocks selected still after it. */
function onBlocks(state: EditorState, command: (state: EditorState, dispatch?: Dispatch) => boolean, dispatch?: Dispatch): void {
	const { selection, doc } = state;
	const words = TextSelection.between(doc.resolve(selection.from + 1), doc.resolve(selection.to - 1));
	command(state.apply(state.tr.setSelection(words)), (made) => {
		const { tr } = state;
		for (const step of made.steps) tr.step(step);
		const first = selectableBlock(tr.doc, tr.mapping.map(words.from));
		const last = selectableBlock(tr.doc, tr.mapping.map(words.to));
		const blocks = first && last ? BlockRangeSelection.tryCreate(tr.doc, first.pos, last.pos) : null;
		dispatch?.((blocks ? tr.setSelection(blocks) : tr).scrollIntoView());
	});
}

/** Tab. */
export function indentLine(state: EditorState, dispatch?: Dispatch): boolean {
	const type = state.schema.nodes.list_item;
	if (state.selection instanceof BlockRangeSelection) {
		if (type) onBlocks(state, sinkListItem(type), dispatch);
		return true;
	}
	if (type && state.selection instanceof TextSelection && !state.selection.$from.sameParent(state.selection.$to)) return sinkListItem(type)(state, dispatch) || true;
	const $at = lineAt(state);
	if (!$at) return false;
	if (type && $at.depth > 2 && $at.node(-1).type === type && $at.index(-1) === 0) {
		sinkListItem(type)(state, dispatch);
		return true;
	}
	const index = $at.index(-1);
	const over = index > 0 ? $at.node(-1).child(index - 1) : null;
	if (!over) return true;
	const item = LISTS.has(over.type.name) ? over.lastChild : null;
	const into = item ?? (holdsLines(over) ? over : null);
	if (!into || !into.type.contentMatch.matchFragment(into.content)?.matchType($at.parent.type)) return true;
	if (!dispatch) return true;
	const from = $at.before();
	// The end of what the last item, or the holder, has in it.
	const end = from - (item ? 2 : 1);
	const { tr } = state;
	tr.delete(from, $at.after()).insert(end, $at.parent);
	const { selection } = state;
	const shift = end - from;
	dispatch(tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift)).scrollIntoView());
	return true;
}

/** ⇧Tab: an item, one level out (Milkdown's own); a line under an item, or in a quote, a callout or a toggle, out after it. */
export function outdentLine(state: EditorState, dispatch?: Dispatch): boolean {
	const type = state.schema.nodes.list_item;
	if (state.selection instanceof BlockRangeSelection) {
		const $first = state.doc.resolve(state.selection.from);
		// The outermost items stay a list: ⌫ or 转换成 make lines of them.
		if (type && $first.depth > 1 && $first.node(-1).type === type) onBlocks(state, liftListItem(type), dispatch);
		return true;
	}
	const $at = lineAt(state);
	if (!$at || $at.depth < 2) return false;
	const holder = $at.node(-1);
	const index = $at.index(-1);
	if (type && holder.type === type) {
		if (index === 0) return false;
		// Lines after it are under the item still: only the last goes out.
		if (index < holder.childCount - 1) return true;
		const range = $at.blockRange();
		const target = range && liftTarget(range);
		if (range && target != null) dispatch?.(state.tr.lift(range, target).scrollIntoView());
		return true;
	}
	// A quote's first line is the quote.
	if (!holdsLines(holder) || (index === 0 && holder.type.name === 'blockquote')) return true;
	if (!dispatch) return true;
	const { tr, selection } = state;
	const from = $at.before();
	const out = $at.after(-1);
	tr.insert(out, $at.parent);
	if (holder.childCount === 1) tr.replaceWith(from, $at.after(), state.schema.nodes.paragraph!.create());
	else tr.delete(from, $at.after());
	const shift = tr.mapping.map(out, -1) - from;
	dispatch(tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift)).scrollIntoView());
	return true;
}

/** ↩ in a to-do: the next one is not done yet, though this one is; at its start, an empty one over it, itself as it was. */
export function enterInTask(state: EditorState, dispatch?: Dispatch): boolean {
	const { selection } = state;
	const { $from } = selection;
	const type = state.schema.nodes.list_item;
	if (!type || !(selection instanceof TextSelection) || $from.depth < 2) return false;
	const item = $from.node(-1);
	if (item.type !== type || item.attrs.checked == null || $from.index(-1) !== 0 || !$from.parent.content.size) return false;
	const attrs = { ...item.attrs, checked: false };
	if (selection.empty && $from.parentOffset === 0) {
		dispatch?.(state.tr.insert($from.before(-1), type.create(attrs, state.schema.nodes.paragraph!.create())).scrollIntoView());
		return true;
	}
	return splitListItem(type, attrs)(state, dispatch);
}

/** ↩ on an empty item under another: one level out, the kind it was (a to-do came out as a bullet). */
export function liftEmptyItem(state: EditorState, dispatch?: Dispatch): boolean {
	const { selection } = state;
	const { $from } = selection;
	const type = state.schema.nodes.list_item;
	if (!type || !(selection instanceof TextSelection) || !selection.empty || $from.depth < 4 || $from.parent.content.size) return false;
	const item = $from.node(-1);
	if (item.type !== type || item.childCount !== 1 || $from.node(-3).type !== type) return false;
	return liftListItem(type)(state, dispatch);
}

/** ↩ at the end of an item with items under it: a new one, the first of those (it took them all under itself). */
export function enterOverChildren(state: EditorState, dispatch?: Dispatch): boolean {
	const { selection } = state;
	const { $from } = selection;
	const type = state.schema.nodes.list_item;
	if (!type || !(selection instanceof TextSelection) || !selection.empty || $from.depth < 2) return false;
	const item = $from.node(-1);
	if (item.type !== type || $from.index(-1) !== 0 || !$from.parent.content.size || $from.parentOffset !== $from.parent.content.size) return false;
	const under = item.maybeChild(1);
	if (!under || !LISTS.has(under.type.name)) return false;
	const like = under.firstChild!;
	const at = $from.after() + 1;
	const tr = state.tr.insert(at, type.create({ ...like.attrs, checked: like.attrs.checked == null ? null : false }, state.schema.nodes.paragraph!.create()));
	dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView());
	return true;
}

/** ⌘↩ in a to-do: done, or not yet. */
export function toggleTask(state: EditorState, dispatch?: Dispatch): boolean {
	const { $from } = state.selection;
	for (let depth = $from.depth; depth > 0; depth -= 1) {
		const node = $from.node(depth);
		if (node.type.name !== 'list_item') continue;
		if (node.attrs.checked == null) return false;
		dispatch?.(state.tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, checked: !node.attrs.checked }));
		return true;
	}
	return false;
}
