import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { Fragment, type Node as ProseNode, type ResolvedPos, type Slice } from '@milkdown/prose/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import type { EditorView, NodeView, ViewMutationRecord } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark, $view } from '@milkdown/utils';
import { groupColumns } from '@blog/document/html-blocks.ts';
import { t } from '@blog/i18n/index.mjs';

import { joinLists } from './block-actions.ts';
import { selectBlockForHandle } from './block-range.ts';
import { registerContainer } from './containers.ts';
import { inSections } from './heading-sections.ts';
import { hideSplitPill, NARROWEST_COLUMN_PX, showSplitPill, snapSplit } from './touches.ts';

/**
 * Columns, as Notion has them, written as HTML around Markdown (as toggles
 * are), which the blog draws side by side and other places one after another:
 *
 *     <div class="columns">
 *     <div>
 *
 *     左栏……
 *
 *     </div>
 *     <div>
 *
 *     右栏……
 *
 *     </div>
 *     </div>
 *
 * A column made wider or narrower says how much, as a share (one each when
 * they are equal), in a style the blog's flexbox takes as it is:
 * `<div style="flex: 1.5">`.
 *
 * In the editor: `columns` holds two or more `column`s, each holding blocks,
 * and their shares (`widths`, null when equal). A block dropped on the left or
 * right edge of another goes beside it: two columns, or one more column where
 * there are columns already. The gap between two columns is dragged to share
 * their width otherwise; ＋ at the right adds a column. A column left with
 * nothing in it (its blocks dragged, cut or deleted, or ⌫ at its start) goes;
 * with one column left, its blocks are put back in the article.
 *
 * The columns whole have a grip of their own, beside the ＋: a block's handle
 * is that of the block in the column. Clicked, their menu; dragged, they go.
 * ⌘A pressed on in a column comes to them too (block-range.ts).
 */

export const COLUMNS_TYPE = 'columns';
export const COLUMN_TYPE = 'column';

/** What the columns need from the editor round them: the block menu, opened for the block at `pos` beside `anchor`. */
export type ColumnsOptions = { openMenu?: (ctx: Ctx, pos: number, anchor: HTMLElement) => void };

/** The grip's dots: gripVertical of packages/icons (tools/icon-copies.mjs). */
const GRIP = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true"><path d="M7 4L10 4L10 7L7 7z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path d="M14 4L17 4L17 7L14 7z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path d="M7 10.5L10 10.5L10 13.5L7 13.5z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path d="M14 10.5L17 10.5L17 13.5L14 13.5z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path d="M7 17L10 17L10 20L7 20z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path d="M14 17L17 17L17 20L14 20z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

// Columns side by side, each holding blocks one after another (containers.ts).
registerContainer({ name: COLUMNS_TYPE, holds: 'side-by-side', spreads: { label: t('分栏'), around: columnsAround } });
registerContainer({ name: COLUMN_TYPE, holds: 'stack', takeOut: removeBlocks });

type MdastNode = { type: string; value?: string; width?: number | null; widths?: number[] | null; children?: MdastNode[] };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;
type MarkdownState = { containerFlow(node: unknown, info: unknown): string };

export function writeColumns(node: MdastNode, _parent: unknown, state: MarkdownState, info: unknown): string {
	const widths = node.widths?.length === node.children?.length ? node.widths : null;
	const columns = (node.children ?? []).map((column, index) => {
		const inner = state.containerFlow(column, info);
		const share = widths?.[index] ?? 1;
		const open = share === 1 ? '<div>' : `<div style="flex: ${share}">`;
		return inner ? `${open}\n\n${inner}\n\n</div>` : `${open}\n\n</div>`;
	});
	return `<div class="columns">\n${columns.join('\n')}\n</div>`;
}

export const columnsRemark = $remark('article-columns', () => function (this: { data(): Record<string, unknown> }) {
	const data = this.data();
	const extensions = (data.toMarkdownExtensions ??= []) as unknown[];
	extensions.push({ handlers: { [COLUMNS_TYPE]: writeColumns } });
	return groupColumns;
} as unknown as RemarkPlugin);

export const columnsSchema = $nodeSchema(COLUMNS_TYPE, () => ({
	group: 'block',
	content: `${COLUMN_TYPE}{2,}`,
	defining: true,
	attrs: { widths: { default: null } },
	parseDOM: [{ tag: 'div.columns' }],
	toDOM: (node) => ['div', { class: 'columns', style: gridStyle(node) }, 0],
	parseMarkdown: {
		match: (node) => node.type === COLUMNS_TYPE,
		runner: (state, node, type) => {
			state.openNode(type, { widths: (node as MdastNode).widths ?? null });
			state.next(node.children);
			state.closeNode();
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === COLUMNS_TYPE,
		runner: (state, node) => {
			state.openNode(COLUMNS_TYPE, undefined, { widths: node.attrs.widths });
			state.next(node.content);
			state.closeNode();
		},
	},
}));

export const columnSchema = $nodeSchema(COLUMN_TYPE, () => ({
	content: 'block+',
	// The caret does not leave a column by ⌫ or Delete at its edges, nor do blocks join across.
	isolating: true,
	parseDOM: [{ tag: 'div.columns > div' }],
	toDOM: () => ['div', { class: 'column' }, 0],
	parseMarkdown: {
		match: (node) => node.type === COLUMN_TYPE,
		runner: (state, node, type) => {
			state.openNode(type);
			state.next(node.children);
			state.closeNode();
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === COLUMN_TYPE,
		runner: (state, node) => {
			state.openNode(COLUMN_TYPE);
			// With nothing in it, nothing is written: an empty `<div>`, not the `<br />` an empty line is kept as.
			if (!node.eq(node.type.createAndFill()!)) state.next(node.content);
			state.closeNode();
		},
	},
}));

const isEmpty = (node: ProseNode) => node.childCount === 1 && node.firstChild!.isTextblock && node.firstChild!.content.size === 0;

const columnsKey = new PluginKey('article-columns');

/** Each column's share of the width, one per column (one each when none are kept, or they do not fit). */
export function columnWidths(columns: ProseNode): number[] {
	const kept = columns.attrs.widths as unknown;
	if (Array.isArray(kept) && kept.length === columns.childCount && kept.every((share) => typeof share === 'number' && share > 0)) return [...kept];
	return Array.from({ length: columns.childCount }, () => 1);
}

/** Shares as kept: scaled to a mean of one, to two decimals; null when they are all one. */
export function keptWidths(widths: number[]): number[] | null {
	const mean = widths.reduce((sum, share) => sum + share, 0) / widths.length;
	const scaled = widths.map((share) => Math.round((share / mean) * 100) / 100);
	return scaled.every((share) => share === 1) ? null : scaled;
}

/** The grid the columns are drawn in, each as wide as its share. */
function gridStyle(columns: ProseNode): string {
	return `grid-template-columns: ${columnWidths(columns).map((share) => `minmax(0, ${share}fr)`).join(' ')}`;
}

/** Where the column at `index` of the columns at `columnsPos` starts (the columns' end for one past the last). */
function columnStart(columns: ProseNode, columnsPos: number, index: number): number {
	let at = columnsPos + 1;
	for (let child = 0; child < index; child += 1) at += columns.child(child).nodeSize;
	return at;
}

/** Takes away the column at `index` of the columns at `columnsPos`; with one left, the columns are its blocks. */
export function removeColumn(tr: Transaction, columnsPos: number, index: number): Transaction {
	const columns = tr.doc.nodeAt(columnsPos)!;
	if (columns.childCount <= 2) {
		const kept = columns.child(index === 0 ? 1 : 0);
		return tr.replaceWith(columnsPos, columnsPos + columns.nodeSize, kept.content);
	}
	const widths = columnWidths(columns);
	widths.splice(index, 1);
	const start = columnStart(columns, columnsPos, index);
	return tr.delete(start, start + columns.child(index).nodeSize).setNodeMarkup(columnsPos, undefined, { ...columns.attrs, widths: keptWidths(widths) });
}

/** A column holding `content` put in at `index` of the columns at `columnsPos`, as wide as the columns are on average. */
export function addColumn(tr: Transaction, columnsPos: number, index: number, content: Fragment | ProseNode): Transaction {
	const columns = tr.doc.nodeAt(columnsPos)!;
	const widths = columnWidths(columns);
	widths.splice(index, 0, widths.reduce((sum, share) => sum + share, 0) / widths.length);
	tr.insert(columnStart(columns, columnsPos, index), tr.doc.type.schema.nodes[COLUMN_TYPE]!.create(null, content));
	return tr.setNodeMarkup(columnsPos, undefined, { ...columns.attrs, widths: keptWidths(widths) });
}

/** Takes away the blocks from `from` to `to`; where they were all a column held, the column goes too. */
export function removeBlocks(tr: Transaction, from: number, to: number): Transaction {
	const $from = tr.doc.resolve(from);
	if ($from.parent.type.name === COLUMN_TYPE && from === $from.start() && to === $from.end() && $from.depth >= 2) {
		return removeColumn(tr, $from.before($from.depth - 1), $from.index($from.depth - 1));
	}
	return tr.delete(from, to);
}

/** The block a place is in, as the side of which another can be dropped: one at the top of the article or of a column. */
export function blockBeside($pos: ResolvedPos): { pos: number; node: ProseNode; inColumn: boolean } | null {
	if ($pos.depth === 0) {
		const node = $pos.nodeAfter;
		return node && node.type.name !== COLUMNS_TYPE ? { pos: $pos.pos, node, inColumn: false } : null;
	}
	let depth = 1;
	while ($pos.node(depth).type.name === COLUMNS_TYPE && $pos.depth >= depth + 2) depth += 2;
	const node = $pos.node(depth);
	if (node.type.name === COLUMNS_TYPE) {
		// Between a column's blocks: the one after.
		const after = $pos.depth === depth + 1 ? $pos.nodeAfter : null;
		return after ? { pos: $pos.pos, node: after, inColumn: true } : null;
	}
	return { pos: $pos.before(depth), node, inColumn: depth > 1 };
}

/** The most columns side by side a drop, the slash menu or 转换成 makes. */
export const MOST_COLUMNS = 5;

const isBlank = (node: ProseNode) => node.type.name === 'paragraph' && node.content.size === 0;

/**
 * 转换成 › 分栏: each block in a column of its own, as Notion has it; a list's items are blocks, and columns among them
 * are columns still. One block alone goes on the left, an empty column beside it to write in. More than MOST_COLUMNS:
 * that many columns, as even as they can be, each holding blocks that follow one another, so that read column after
 * column (on a phone, in another reader) they are in the order they were. Empty lines are left out.
 */
export function columnsAround(blocks: readonly ProseNode[]): { node: ProseNode; caret: number } | null {
	const schema = blocks[0]?.type.schema;
	const column = schema?.nodes[COLUMN_TYPE];
	const columns = schema?.nodes[COLUMNS_TYPE];
	const paragraph = schema?.nodes.paragraph;
	if (!column || !columns || !paragraph) return null;
	const parts: ProseNode[][] = [];
	for (const [block, ...under] of inSections(blocks) as [ProseNode, ...ProseNode[]][]) {
		// A toggle heading, with what it holds.
		if (under.length) parts.push([block, ...under]);
		else if (block.type === columns) block.forEach((held) => void parts.push([...held.content.content]));
		else if (['bullet_list', 'ordered_list'].includes(block.type.name)) {
			// An item numbered as it was.
			block.forEach((item, _offset, index) => void parts.push([block.type.create(block.attrs.order == null ? block.attrs : { ...block.attrs, order: Number(block.attrs.order) + index }, item)]));
		} else parts.push([block]);
	}
	const filled = parts.filter((part) => !part.every(isBlank));
	const alone = filled.length < 2;
	while (filled.length < 2) filled.push([paragraph.create()]);
	const count = Math.min(filled.length, MOST_COLUMNS);
	const each = Math.floor(filled.length / count);
	// The first columns have the ones over.
	const starts = (index: number) => index * each + Math.min(index, filled.length % count);
	const held = Array.from({ length: count }, (_, index) => filled.slice(starts(index), starts(index + 1)).flat());
	const node = columns.create(null, held.map((part) => column.create(null, joinLists(part))));
	return { node, caret: alone && parts.length ? node.child(0).nodeSize + 3 : 3 };
}

/** The blocks in the columns, one column's after another's, as they are out of them; what is empty left out. */
export function columnBlocks(columns: ProseNode): ProseNode[] {
	const blocks: ProseNode[] = [];
	columns.forEach((column) => column.forEach((block) => void (isBlank(block) || blocks.push(block))));
	return blocks.length ? joinLists(blocks) : [columns.type.schema.nodes.paragraph!.create()];
}

export type SideDrop = { pos: number; side: 'left' | 'right' };

const holdsColumns = (content: Fragment) => {
	let found = false;
	content.descendants((node) => {
		if (node.type.name === COLUMNS_TYPE) found = true;
		return !found;
	});
	return found;
};

/**
 * Blocks dragged (`slice`, from where `source` selects) dropped on a side of
 * the block at `target.pos`: beside it in a column of their own. Null where
 * that cannot be: blocks dropped beside themselves, part of a block, columns
 * (columns are not put in columns by dragging), or columns full already.
 */
export function dropBeside(state: EditorState, target: SideDrop, slice: Slice, source: { from: number; to: number }, copy = false): Transaction | null {
	const { content } = slice;
	if (slice.openStart || slice.openEnd || !content.childCount || holdsColumns(content)) return null;
	let blocks = true;
	content.forEach((node) => (blocks &&= node.isBlock));
	if (!blocks) return null;
	const node = state.doc.nodeAt(target.pos);
	if (!node || !node.isBlock) return null;
	const end = target.pos + node.nodeSize;
	// Onto itself, or into what is dragged, or around it (a copy may go beside what it is a copy of).
	if (!copy && source.from < end && source.to > target.pos) return null;
	const $target = state.doc.resolve(target.pos);
	const schema = state.schema;
	const tr = state.tr;
	let landed: number;
	if ($target.parent.type.name === COLUMN_TYPE) {
		const columnsPos = $target.before($target.depth - 1);
		const columns = state.doc.nodeAt(columnsPos)!;
		if (columns.childCount >= MOST_COLUMNS) return null;
		const index = $target.index($target.depth - 1) + (target.side === 'right' ? 1 : 0);
		addColumn(tr, columnsPos, index, content);
		landed = columnStart(tr.doc.nodeAt(columnsPos)!, columnsPos, index) + 1;
	} else if ($target.depth === 0) {
		const moved = schema.nodes[COLUMN_TYPE]!.create(null, content);
		const there = schema.nodes[COLUMN_TYPE]!.create(null, node);
		tr.replaceWith(target.pos, end, schema.nodes[COLUMNS_TYPE]!.create(null, target.side === 'left' ? [moved, there] : [there, moved]));
		landed = target.pos + 2 + (target.side === 'left' ? 0 : there.nodeSize);
	} else return null;
	const steps = tr.steps.length;
	if (!copy) removeBlocks(tr, tr.mapping.map(source.from, 1), tr.mapping.map(source.to, -1));
	landed = tr.mapping.slice(steps).map(landed, 1);
	// The caret at the end of what was moved, as after any drop (block-key-plugins.ts, dropCaret).
	const caret = Selection.findFrom(tr.doc.resolve(landed + content.size), -1, true) ?? TextSelection.near(tr.doc.resolve(landed));
	return tr.setSelection(caret).setMeta('uiEvent', 'drop').setMeta(columnsKey, 'beside').scrollIntoView();
}

/**
 * Columns dragged (`slice`, from `source`) into the columns at `columnsPos`: over or under those, as columns are not put
 * in columns by dragging. The state as it is where they are there already.
 */
export function dropPastColumns(state: EditorState, columnsPos: number, side: -1 | 1, slice: Slice, source: { from: number; to: number }, copy = false): Transaction {
	const at = side < 0 ? columnsPos : columnsPos + state.doc.nodeAt(columnsPos)!.nodeSize;
	const { tr } = state;
	if (!copy && at >= source.from && at <= source.to) return tr;
	tr.insert(at, slice.content);
	if (!copy) removeBlocks(tr, tr.mapping.map(source.from, 1), tr.mapping.map(source.to, -1));
	const end = (copy ? at : tr.mapping.slice(1).map(at, 1)) + slice.content.size;
	return tr.setSelection(Selection.near(tr.doc.resolve(end), -1)).setMeta('uiEvent', 'drop').setMeta(columnsKey, 'beside').scrollIntoView();
}

/**
 * After a drop that took a column's blocks away (dragged out of it as
 * usual), or a cut: the column left holding an empty line goes, as in Notion.
 */
export function emptiedColumn(transactions: readonly Transaction[], before: EditorState, after: EditorState): Transaction | null {
	if (!transactions.some((tr) => ['drop', 'cut'].includes(tr.getMeta('uiEvent')) && !tr.getMeta(columnsKey))) return null;
	const { $from } = before.selection;
	if ($from.parent.type.name !== COLUMN_TYPE || isEmpty($from.parent)) return null;
	let pos = $from.before();
	let gone = false;
	for (const tr of transactions) {
		const moved = tr.mapping.mapResult(pos, 1);
		pos = moved.pos;
		gone ||= moved.deletedAfter;
	}
	// Taken whole already (one of three or more, by the editor's own deleting): the others keep their shares.
	if (gone) {
		const $gap = after.doc.resolve(pos);
		const was = $from.node(-1);
		const widths = columnWidths(was);
		widths.splice($from.index(-1), 1);
		if ($gap.parent.type.name !== COLUMNS_TYPE || $gap.parent.childCount !== widths.length || !was.attrs.widths) return null;
		return after.tr.setNodeMarkup($gap.before(), undefined, { ...$gap.parent.attrs, widths: keptWidths(widths) });
	}
	const column = after.doc.nodeAt(pos);
	if (column?.type.name !== COLUMN_TYPE || !isEmpty(column)) return null;
	const $column = after.doc.resolve(pos);
	return removeColumn(after.tr, $column.before(), $column.index());
}

/** `count` empty columns in place of the caret's (empty) block; the caret goes into the first. */
export function insertColumns(view: EditorView, count = 2): boolean {
	const { state } = view;
	const columns = state.schema.nodes[COLUMNS_TYPE];
	const column = state.schema.nodes[COLUMN_TYPE];
	const paragraph = state.schema.nodes.paragraph;
	if (!columns || !column || !paragraph) return false;
	const { $from } = state.selection;
	const block = columns.create(null, Array.from({ length: count }, () => column.create(null, paragraph.create())));
	const from = $from.depth > 0 ? $from.before() : $from.pos;
	const to = $from.depth > 0 ? $from.after() : $from.pos;
	const tr = state.tr.replaceWith(from, to, block);
	view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(from + 3))).scrollIntoView());
	view.focus();
	return true;
}

/**
 * ⌫ at the start of a column with nothing in it: the column goes, the caret
 * to the end of the one before (or the start of the next). With one column
 * left, the columns are its blocks again.
 */
export function removeEmptyColumn(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
	const { selection } = state;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	const { $from } = selection;
	if ($from.parentOffset !== 0 || $from.depth < 3) return false;
	const column = $from.node(-1);
	const columns = $from.node(-2);
	if (column.type.name !== COLUMN_TYPE || columns.type.name !== COLUMNS_TYPE || !isEmpty(column)) return false;
	if (!dispatch) return true;
	const columnsPos = $from.before(-2);
	const index = $from.index(-2);
	const tr = removeColumn(state.tr, columnsPos, index);
	const was = columns.childCount;
	// The caret: at the end of the column before, or the start of the one after (or of the blocks left).
	const near = was <= 2
		? (index === 0 ? tr.doc.resolve(columnsPos) : tr.doc.resolve(columnsPos + columns.child(0).content.size))
		: tr.doc.resolve(index === 0 ? columnStart(tr.doc.nodeAt(columnsPos)!, columnsPos, 0) + 1 : columnStart(tr.doc.nodeAt(columnsPos)!, columnsPos, index) - 1);
	dispatch(tr.setSelection(TextSelection.near(near, index === 0 ? 1 : -1)).scrollIntoView());
	return true;
}

const columnKeys = $prose(
	() =>
		new Plugin({
			props: {
				handleKeyDown(view, event) {
					if (event.key !== 'Backspace' || event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
					return removeEmptyColumn(view.state, (tr) => view.dispatch(tr));
				},
			},
		}),
);

/** Where columns are drawn one under another (blocks.css; the blog's own, packages/ui/global.css). */
const STACKED = '(max-width: 640px)';

/** How near a block's right edge a drop puts the blocks beside it; and its left edge. */
const EDGE_PX = 48;
const LEFT_EDGE_PX = 24;

/** The side of a block a drag at (x, y) is over, if near enough to one of its edges. */
function sideAt(view: EditorView, x: number, y: number): (SideDrop & { line: DOMRect }) | null {
	// On a phone columns are one under another (blocks.css): there is no beside.
	if (window.matchMedia(STACKED).matches) return null;
	const box = view.dom.getBoundingClientRect();
	const found = view.posAtCoords({ left: Math.min(Math.max(x, box.left + 1), box.right - 1), top: y });
	if (!found) return null;
	const { doc } = view.state;
	const inside = found.inside >= 0 ? doc.nodeAt(found.inside) : null;
	const $inside = found.inside >= 0 ? doc.resolve(found.inside) : null;
	const target = inside?.isBlock && $inside && ($inside.depth === 0 || $inside.parent.type.name === COLUMN_TYPE)
		? { pos: found.inside, node: inside, inColumn: $inside.depth > 0 }
		: blockBeside(doc.resolve(found.pos));
	if (!target) return null;
	const dom = view.nodeDOM(target.pos);
	if (!(dom instanceof HTMLElement)) return null;
	const rect = dom.getBoundingClientRect();
	const edge = Math.min(EDGE_PX, rect.width * 0.2);
	let side: SideDrop['side'] | null = null;
	// The left edge from inside the block, and narrower: a drag from the handle goes up and down just left of
	// the blocks, and drifting in a little is not meant as beside.
	if (x >= rect.left + 4 && x < rect.left + LEFT_EDGE_PX) side = 'left';
	else if (x > rect.right - edge && x < rect.right + 80) side = 'right';
	if (!side) return null;
	// The line: at the edge of the column the block is in, or of the block.
	const where = target.inColumn && dom.parentElement?.classList.contains('column') ? dom.parentElement.getBoundingClientRect() : rect;
	return { pos: target.pos, side, line: where };
}

/** The drag's columns over other columns (dropPastColumns): which, whether over or under them, and the box they are in. */
function pastAt(view: EditorView, y: number, x: number): { pos: number; side: -1 | 1; box: DOMRect } | null {
	const { dragging } = view;
	if (!dragging || !holdsColumns(dragging.slice.content)) return null;
	const target = view.root.elementFromPoint(x, y)?.closest('.columns-block');
	if (!target || !view.dom.contains(target)) return null;
	const $in = view.state.doc.resolve(view.posAtDOM(target, 0));
	for (let depth = 1; depth <= $in.depth; depth += 1) {
		if ($in.node(depth).type.name !== COLUMNS_TYPE) continue;
		const dom = view.nodeDOM($in.before(depth));
		if (!(dom instanceof HTMLElement)) return null;
		const box = dom.getBoundingClientRect();
		return { pos: $in.before(depth), side: y < box.top + box.height / 2 ? -1 : 1, box };
	}
	return null;
}

/** What dropping what is dragged at `at` does, if it goes beside the block there. */
function besideDrop(view: EditorView, at: SideDrop, copy = false): Transaction | null {
	const { dragging } = view;
	if (!dragging) return null;
	const dragged = (dragging as { node?: Selection }).node ?? view.state.selection;
	if (dragged.empty) return null;
	return dropBeside(view.state, at, dragging.slice, dragged, copy);
}

/** ⌥ held (Ctrl elsewhere) as the drop is made: a copy goes there, as the editor's other drops do. */
const copying = (event: DragEvent) => (navigator.platform.includes('Mac') ? event.altKey : event.ctrlKey);

/** Dropping beside a block (dropBeside), shown by an upright line; and the column a drop emptied taken away. */
const columnsDrop = $prose(() => {
	let line: HTMLElement | null = null;
	let over: (SideDrop & { line: DOMRect }) | null = null;
	// besideDrop's answer, for as long as the drag stays on that side of that block.
	let last: { doc: EditorState['doc']; pos: number; side: SideDrop['side']; copy: boolean; can: boolean } | null = null;
	const canDropBeside = (view: EditorView, at: SideDrop, copy: boolean): boolean => {
		const { doc } = view.state;
		if (last?.doc === doc && last.pos === at.pos && last.side === at.side && last.copy === copy) return last.can;
		last = { doc, pos: at.pos, side: at.side, copy, can: besideDrop(view, at, copy) != null };
		return last.can;
	};
	const hide = (view: EditorView) => {
		over = null;
		line?.remove();
		line = null;
		view.dom.closest('.milkdown')?.classList.remove('columns-side-drop');
	};
	const show = (view: EditorView, at: SideDrop & { line: DOMRect }) => {
		over = at;
		line ??= Object.assign(document.createElement('div'), { className: 'columns-drop-line' });
		if (!line.isConnected) document.body.append(line);
		const x = at.side === 'left' ? at.line.left - 6 : at.line.right + 4;
		Object.assign(line.style, { left: `${x}px`, top: `${at.line.top}px`, height: `${at.line.height}px` });
		// The usual line, between blocks, is not where these go.
		view.dom.closest('.milkdown')?.classList.add('columns-side-drop');
	};
	/** The line over or under columns that columns are dragged into. */
	let past: HTMLElement | null = null;
	const showPast = (view: EditorView, at: ReturnType<typeof pastAt>) => {
		if (!at) {
			if (!past) return;
			past.remove();
			past = null;
			if (!over) view.dom.closest('.milkdown')?.classList.remove('columns-side-drop');
			return;
		}
		if (over) hide(view);
		past ??= Object.assign(document.createElement('div'), { className: 'list-drop-line' });
		if (!past.isConnected) document.body.append(past);
		const { left, width, top, bottom } = at.box;
		Object.assign(past.style, { left: `${left}px`, width: `${width}px`, top: `${at.side < 0 ? top - 4 : bottom + 2}px` });
		view.dom.closest('.milkdown')?.classList.add('columns-side-drop');
	};
	// The upright line only where the drop would go beside (dropBeside): not beside the blocks dragged, nor beside full
	// columns, where it would go between blocks after all.
	const dragover = (view: EditorView, event: DragEvent) => {
		const into = pastAt(view, event.clientY, event.clientX);
		showPast(view, into);
		if (into) return event.preventDefault();
		const at = view.dragging ? sideAt(view, event.clientX, event.clientY) : null;
		if (at && canDropBeside(view, at, copying(event))) {
			show(view, at);
			// Over a block that takes its own events (code, a chemistry block): a drop is let happen here.
			event.preventDefault();
		} else if (over) hide(view);
	};
	// Before the usual drop (the drop indicator's, a `handleDrop`), which would put the blocks between others; and
	// before a block's own (code takes a drop as text).
	const drop = (view: EditorView, event: DragEvent) => {
		const dragging = view.dragging;
		const into = pastAt(view, event.clientY, event.clientX);
		showPast(view, null);
		if (dragging && into) {
			hide(view);
			event.preventDefault();
			event.stopPropagation();
			view.dragging = null;
			const dragged = (dragging as { node?: Selection }).node ?? view.state.selection;
			const tr = dropPastColumns(view.state, into.pos, into.side, dragging.slice, dragged, copying(event));
			if (tr.docChanged) view.dispatch(tr);
			view.focus();
			return;
		}
		const at = over ?? (dragging ? sideAt(view, event.clientX, event.clientY) : null);
		hide(view);
		if (!at) return;
		const tr = besideDrop(view, at, copying(event));
		if (!tr) return;
		event.preventDefault();
		event.stopPropagation();
		// As the editor does once a drop is done.
		view.dragging = null;
		view.dispatch(tr);
		view.focus();
	};
	return new Plugin({
		key: columnsKey,
		props: {
			handleDOMEvents: {
				dragleave(view, event) {
					const into = event.relatedTarget;
					if (into instanceof Node && view.dom.contains(into)) return false;
					hide(view);
					showPast(view, null);
					return false;
				},
				dragend(view) {
					hide(view);
					showPast(view, null);
					return false;
				},
			},
		},
		appendTransaction: (transactions, before, after) => emptiedColumn(transactions, before, after),
		// Listened to on the editor itself, first (capture): a drag over a block that takes its own events (code, a
		// chemistry block) never reaches ProseMirror's own handlers. Frames in the blocks (a widget's) are not let take
		// the drag meanwhile (the CSS): it would go into them.
		view: (editorView) => {
			const dom = editorView.dom;
			const onOver = (event: DragEvent) => {
				// A block of the editor dragged (from its handle, outside the editor): marked from the first move over it.
				if (editorView.dragging) dom.classList.add('pm-dragging');
				dragover(editorView, event);
			};
			const onDrop = (event: DragEvent) => drop(editorView, event);
			const onEnd = () => {
				dom.classList.remove('pm-dragging');
				showPast(editorView, null);
			};
			dom.addEventListener('dragover', onOver, true);
			dom.addEventListener('drop', onDrop, true);
			document.addEventListener('dragend', onEnd, true);
			document.addEventListener('drop', onEnd, true);
			return {
				destroy: () => {
					hide(editorView);
					showPast(editorView, null);
					dom.removeEventListener('dragover', onOver, true);
					dom.removeEventListener('drop', onDrop, true);
					document.removeEventListener('dragend', onEnd, true);
					document.removeEventListener('drop', onEnd, true);
				},
			};
		},
	});
});

/** How wide the strip of a gap that resizes is (from the column on its left). */
const RESIZE_STRIP_PX = 8;

/** The narrowest a column is made by dragging the gap beside it (ArcMD's 48, touches.ts). */
const NARROWEST_PX = NARROWEST_COLUMN_PX;

/**
 * Columns in the editor: drawn as a grid of their shares; over their right end a grip
 * for the columns whole (their menu, or dragged) and ＋, which adds an empty
 * column; the gap between two is dragged to share their width
 * otherwise (kept when let go). While the pointer is in a gap, block handles
 * are hidden (CSS, `columns-over-gap` on the editor's root, which a gap's
 * block, `is-over-gap`, puts there: not a `:has()` WebKit checks the whole
 * editor for at every change): the gap is for the width there, as in Notion;
 * a block's handle shows when the pointer is over the block.
 */
class ColumnsView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private node: ProseNode;
	private readonly view: EditorView;
	private readonly getPos: () => number | undefined;
	private readonly openMenu: (pos: number, anchor: HTMLElement) => void;
	private readonly line: HTMLElement;
	private resizing: { index: number; widths: number[] } | null = null;

	constructor(openMenu: (pos: number, anchor: HTMLElement) => void, node: ProseNode, view: EditorView, getPos: () => number | undefined) {
		this.openMenu = openMenu;
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.dom = document.createElement('div');
		this.dom.className = 'columns-block';
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'columns';
		const add = document.createElement('button');
		add.type = 'button';
		add.className = 'columns-add';
		add.textContent = '+';
		add.title = t('加一栏');
		add.setAttribute('aria-label', t('加一栏'));
		add.addEventListener('mousedown', (event) => event.preventDefault());
		add.addEventListener('click', () => this.addColumn());
		const tools = document.createElement('div');
		tools.className = 'columns-tools';
		tools.contentEditable = 'false';
		tools.append(this.makeGrip(), add);
		this.line = document.createElement('div');
		this.line.className = 'columns-resize-line';
		this.line.contentEditable = 'false';
		this.dom.append(this.contentDOM, tools, this.line);
		// Heard on the whole editor: the handle of a block in the column on the right sits over the gap.
		this.root = (view.dom.parentElement ?? view.dom) as HTMLElement;
		this.root.addEventListener('mousemove', this.onHover);
		this.root.addEventListener('mousedown', this.onPress, true);
		this.draw();
	}

	private readonly root: HTMLElement;

	update(node: ProseNode): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		if (!this.resizing) this.draw();
		return true;
	}

	stopEvent(event: Event): boolean {
		const target = event.target as Element | null;
		if (target?.closest?.('.columns-tools')) return true;
		return event.type.startsWith('mouse') && this.resizing !== null;
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		if (mutation.type === 'selection') return false;
		if (mutation.target === this.contentDOM && mutation.type === 'attributes') return true;
		return !this.contentDOM.contains(mutation.target);
	}

	destroy(): void {
		this.endResize();
		this.overGap(false);
		this.root.removeEventListener('mousemove', this.onHover);
		this.root.removeEventListener('mousedown', this.onPress, true);
	}

	/** The pointer in a gap of this block (or not): said by the block, and by the editor's root while any block is. */
	private overGap(over: boolean): void {
		if (this.dom.classList.contains('is-over-gap') === over) return;
		this.dom.classList.toggle('is-over-gap', over);
		const root = this.view.dom.closest('.milkdown');
		root?.classList.toggle('columns-over-gap', over || Boolean(root.querySelector('.columns-block.is-over-gap')));
	}

	private draw(widths = columnWidths(this.node)): void {
		this.contentDOM.style.gridTemplateColumns = widths.map((share) => `minmax(0, ${share}fr)`).join(' ');
	}

	private columnElements(): HTMLElement[] {
		return [...this.contentDOM.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains('column'));
	}

	/**
	 * The strip of a gap that resizes, at (x, y): the index of the column left
	 * of it. Only a strip at the gap's left: the rest is the way from a block
	 * in the column on the right to its handle, which is there.
	 */
	private gapAt(x: number, y: number): number | null {
		const box = this.contentDOM.getBoundingClientRect();
		if (y < box.top || y > box.bottom || window.matchMedia(STACKED).matches) return null;
		const columns = this.columnElements();
		for (let index = 0; index < columns.length - 1; index += 1) {
			const left = columns[index]!.getBoundingClientRect().right;
			if (x >= left - 2 && x <= left + RESIZE_STRIP_PX) return index;
		}
		return null;
	}

	private placeLine(index: number): void {
		const box = this.dom.getBoundingClientRect();
		const left = this.columnElements()[index]!.getBoundingClientRect().right;
		this.line.style.left = `${left + RESIZE_STRIP_PX / 2 - 1 - box.left}px`;
	}

	private onHover = (event: MouseEvent): void => {
		if (this.resizing) return;
		// On a block's handle (shown in the gap for a block on its right): that handle, to drag the block.
		const onHandle = Boolean((event.target as Element | null)?.closest?.('.milkdown-block-handle'));
		const gap = onHandle ? null : this.gapAt(event.clientX, event.clientY);
		this.overGap(gap !== null);
		if (gap !== null) this.placeLine(gap);
	};

	private onPress = (event: MouseEvent): void => {
		if (event.button !== 0 || !this.view.editable) return;
		// A block's handle over the gap is pressed for its block.
		if ((event.target as Element | null)?.closest?.('.milkdown-block-handle')) return;
		const index = this.gapAt(event.clientX, event.clientY);
		if (index === null) return;
		event.preventDefault();
		event.stopPropagation();
		const columns = this.columnElements();
		const a = columns[index]!.getBoundingClientRect().width;
		const b = columns[index + 1]!.getBoundingClientRect().width;
		const startX = event.clientX;
		const start = columnWidths(this.node);
		const pair = start[index]! + start[index + 1]!;
		this.resizing = { index, widths: start };
		this.dom.classList.add('is-resizing');
		this.overGap(true);
		const move = (moving: MouseEvent) => {
			const least = Math.min(NARROWEST_PX, (a + b) / 3);
			// Near where both are as wide, there (ArcMD's magnetic split, touches.ts): written equal, as one each.
			const { delta, snapped } = snapSplit(a, b, moving.clientX - startX, Math.abs(moving.clientX - startX) > 4, least);
			const left = a + delta;
			const widths = [...start];
			widths[index] = snapped ? pair / 2 : (pair * left) / (a + b);
			widths[index + 1] = pair - widths[index]!;
			this.resizing = { index, widths };
			this.draw(widths);
			this.placeLine(index);
			this.dom.classList.toggle('is-snapped', snapped);
			const line = this.line.getBoundingClientRect();
			showSplitPill(line.left + line.width / 2, this.dom.getBoundingClientRect().top, left, a + b - left, snapped);
		};
		const up = () => {
			const done = this.resizing;
			this.endResize();
			const pos = this.getPos();
			if (!done || pos === undefined) return;
			const widths = keptWidths(done.widths);
			if (JSON.stringify(widths) === JSON.stringify(this.node.attrs.widths ?? null)) return;
			this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, widths }));
		};
		this.stopResizing = () => {
			window.removeEventListener('mousemove', move);
			window.removeEventListener('mouseup', up);
		};
		window.addEventListener('mousemove', move);
		window.addEventListener('mouseup', up);
	};

	private stopResizing: (() => void) | null = null;

	private endResize(): void {
		this.stopResizing?.();
		this.stopResizing = null;
		if (this.resizing) hideSplitPill();
		this.resizing = null;
		this.dom.classList.remove('is-resizing', 'is-snapped');
		this.overGap(false);
		this.draw();
	}

	/** The columns' own grip: a click opens their menu, a drag moves them, as a block's handle does its block. */
	private makeGrip(): HTMLElement {
		const grip = document.createElement('div');
		grip.className = 'columns-grip';
		grip.draggable = true;
		grip.tabIndex = 0;
		grip.setAttribute('role', 'button');
		grip.setAttribute('aria-haspopup', 'menu');
		grip.setAttribute('aria-label', t('整个分栏'));
		grip.title = t('整个分栏：拖动来移动，点一下打开菜单');
		// Its press is its own, not the margin's (block-range-drag.ts).
		grip.dataset.ownsPointer = '';
		grip.innerHTML = GRIP;
		const open = () => {
			if (this.select()) this.openMenu(this.getPos()!, grip);
		};
		grip.addEventListener('click', open);
		grip.addEventListener('contextmenu', (event) => {
			event.preventDefault();
			event.stopPropagation();
			open();
		});
		grip.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter' && event.key !== ' ') return;
			event.preventDefault();
			open();
		});
		// Marked while the pointer is on it, as a block is from its handle.
		grip.addEventListener('pointerenter', () => this.dom.classList.add('is-gripped'));
		grip.addEventListener('pointerleave', () => this.dom.classList.remove('is-gripped'));
		grip.addEventListener('dragstart', (event) => this.dragWhole(event));
		grip.addEventListener('dragend', () => {
			// The editor forgets a drag only when it began in it: as the handle's (after a drop that may still come).
			const { dragging } = this.view;
			setTimeout(() => {
				if (this.view.dragging === dragging) this.view.dragging = null;
			}, 50);
		});
		return grip;
	}

	/** The columns selected, as blocks are from their handle. */
	private select(): boolean {
		const pos = this.getPos();
		if (pos === undefined || !this.view.editable) return false;
		const { state } = this.view;
		const selection = selectBlockForHandle(state, pos);
		if (!selection) return false;
		if (!selection.eq(state.selection)) this.view.dispatch(state.tr.setSelection(selection).setMeta('addToHistory', false));
		return true;
	}

	private dragWhole(event: DragEvent): void {
		if (!event.dataTransfer || !this.select()) return event.preventDefault();
		this.dom.classList.remove('is-gripped');
		const slice = this.view.state.selection.content();
		const { dom, text } = this.view.serializeForClipboard(slice);
		event.dataTransfer.effectAllowed = 'copyMove';
		event.dataTransfer.clearData();
		event.dataTransfer.setData('text/html', dom.innerHTML);
		event.dataTransfer.setData('text/plain', text);
		event.dataTransfer.setDragImage(this.contentDOM, 0, 0);
		this.view.dragging = { slice, move: true };
	}

	private addColumn(): void {
		const pos = this.getPos();
		const paragraph = this.view.state.schema.nodes.paragraph;
		if (pos === undefined || !paragraph || !this.view.editable) return;
		const index = this.node.childCount;
		const tr = addColumn(this.view.state.tr, pos, index, paragraph.create());
		const start = columnStart(tr.doc.nodeAt(pos)!, pos, index);
		this.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1))).scrollIntoView());
		this.view.focus();
	}
}

const columnsView = ({ openMenu }: ColumnsOptions) => $view(columnsSchema.node, (ctx) => (node, view, getPos) => new ColumnsView((pos, anchor) => openMenu?.(ctx, pos, anchor), node, view, getPos));

export function columnsPlugins(options: ColumnsOptions = {}): MilkdownPlugin[] {
	return [columnsRemark, ...columnsSchema, ...columnSchema, columnsView(options), columnKeys, columnsDrop].flat();
}
