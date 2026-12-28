import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, type EditorState, type Transaction } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { changedRange } from '../changed-range.ts';
import { NEW_COL_WIDTH } from './table-grow.ts';
import { NARROWEST_COLUMN_PX } from './touches.ts';

/**
 * A table's columns as wide as what is in them, and their widths kept with them. The widths are the fork's (`widths`,
 * px a column, written `<!-- colwidths: … -->` before the table).
 *
 * - A double click on a column's edge: the column as wide as its longest cell on one line, the others left as they are
 *   (Notion's); 按内容定宽 in the table's block menu, all of them. Never wider than the text column: a long cell wraps.
 * - A column moved, put in or taken away: each width goes with its column. The fork keeps them by place, so a wide
 *   column dragged elsewhere left its width behind.
 */

/** How wide each column of `table` would be with none of its lines broken (px): laid out so a moment, never painted. */
function contentWidths(table: HTMLElement): number[] {
	const header = table.querySelector<HTMLElement>('[data-content-dom] > tr');
	if (!header) return [];
	const columns = table.querySelector<HTMLElement>(':scope > colgroup');
	const { width, tableLayout } = table.style;
	const dragged = table.classList.contains('has-widths');
	columns?.remove();
	table.classList.remove('has-widths');
	Object.assign(table.style, { width: 'max-content', tableLayout: 'auto' });
	const widths = [...header.children].map((cell) => Math.ceil(cell.getBoundingClientRect().width) + 1);
	Object.assign(table.style, { width, tableLayout });
	table.classList.toggle('has-widths', dragged);
	if (columns) table.prepend(columns);
	return widths;
}

/** The table at `pos` with its column `only` (or, without it, each) as wide as what is in it. One step undone. */
export function fitColumns(view: EditorView, pos: number, only?: number): void {
	const node = view.state.doc.nodeAt(pos);
	const block = view.nodeDOM(pos);
	const table = block instanceof HTMLElement ? block.querySelector<HTMLElement>('[data-content-dom]')?.parentElement : null;
	if (!node || !table || !view.editable || node.type.spec.tableRole !== 'table') return;
	const widest = Math.max(NARROWEST_COLUMN_PX, (block as HTMLElement).clientWidth);
	const now = [...table.querySelectorAll<HTMLElement>('[data-content-dom] > tr:first-child > *')].map((cell) => Math.round(cell.getBoundingClientRect().width));
	const fit = contentWidths(table).map((width) => Math.max(NARROWEST_COLUMN_PX, Math.min(widest, width)));
	if (!fit.length || fit.length !== now.length) return;
	const widths = only === undefined ? fit : now.map((width, index) => (index === only ? fit[index]! : width));
	const kept = node.attrs.widths as number[] | null;
	if (kept?.length === widths.length && kept.every((width, index) => width === widths[index])) return;
	view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, widths }));
}

/** The table around `pos`, and where it is. */
function tableAround(doc: ProseNode, pos: number): { table: ProseNode; pos: number } | null {
	const $pos = doc.resolve(Math.min(pos, doc.content.size));
	for (let depth = $pos.depth; depth > 0; depth -= 1) if ($pos.node(depth).type.spec.tableRole === 'table') return { table: $pos.node(depth), pos: $pos.before(depth) };
	return null;
}

/** For each column of `after`, which of `before` it is (known by what its cells hold), or -1 for one put in. */
export function columnsFrom(before: ProseNode, after: ProseNode): number[] {
	const was = new Map<unknown, number>();
	before.forEach((row) => row.forEach((cell, _, column) => was.set(cell.content, column)));
	const from: number[] = Array.from({ length: after.firstChild?.childCount ?? 0 }, () => -1);
	after.forEach((row) => row.forEach((cell, _, column) => {
		if (from[column] === -1) from[column] = was.get(cell.content) ?? -1;
	}));
	return from;
}

/**
 * After a table's columns were moved, put in or taken away: its widths in their columns' order, and a column put in
 * aligned as the one beside it (prosemirror-tables makes it left-aligned, `:-`). Null when there is nothing to put right.
 */
export function columnsKept(transactions: readonly Transaction[], before: EditorState, state: EditorState): Transaction | null {
	const edits = transactions.filter((tr) => tr.docChanged);
	// Not on what is undone or redone (it brings back what was there), another's, or a page read in.
	if (!edits.length || edits.some((tr) => tr.getMeta('addToHistory') === false || tr.getMeta('history$') || tr.getMeta('y-sync$'))) return null;
	const range = changedRange(before.doc, state.doc);
	if (!range) return null;
	const old = tableAround(before.doc, range.from);
	const now = tableAround(state.doc, range.from);
	if (!old || !now || old.pos !== now.pos) return null;
	const from = columnsFrom(old.table, now.table);
	const columns = old.table.firstChild!.childCount;
	const known = from.filter((column) => column >= 0);
	// Nothing moved; or cells typed over altogether, or a table of others' cells: not known which is which.
	if (from.length === columns ? !known.length || from.every((column, index) => column === index || column === -1) : !known.length) return null;
	const tr = state.tr;
	const widths = old.table.attrs.widths as number[] | null;
	if (widths?.length && now.table.attrs.widths === widths) {
		const next = from.map((column) => (column < 0 ? NEW_COL_WIDTH : (widths[column] ?? widths.at(-1)!)));
		if (next.length !== widths.length || next.some((width, index) => width !== widths[index])) tr.setNodeMarkup(now.pos, undefined, { ...now.table.attrs, widths: next });
	}
	if (from.length > columns) {
		from.forEach((column, index) => {
			if (column >= 0) return;
			const beside = from[index - 1] !== undefined && from[index - 1]! >= 0 ? index - 1 : from.findIndex((each, at) => at > index && each >= 0);
			now.table.forEach((row, rowOffset) => {
				const cell = row.maybeChild(index);
				const like = beside >= 0 ? row.maybeChild(beside) : null;
				if (!cell || !like || cell.attrs.alignment === like.attrs.alignment) return;
				let at = now.pos + 1 + rowOffset + 1;
				for (let each = 0; each < index; each += 1) at += row.child(each).nodeSize;
				tr.setNodeAttribute(at, 'alignment', like.attrs.alignment);
			});
		});
	}
	return tr.docChanged ? tr : null;
}

export const tableWidths = $prose(
	() =>
		new Plugin({
			appendTransaction: columnsKept,
			props: {
				handleDOMEvents: {
					dblclick(view, event) {
						const handle = event.target instanceof Element ? event.target.closest<HTMLElement>('.column-width-handle') : null;
						const block = handle?.closest<HTMLElement>('.milkdown-table-block');
						if (!handle || !block || event.button !== 0) return false;
						event.preventDefault();
						const edge = handle.getBoundingClientRect();
						const off = [...block.querySelectorAll<HTMLElement>('[data-content-dom] > tr:first-child > *')].map((cell) => Math.abs(cell.getBoundingClientRect().right - edge.left - edge.width / 2));
						// Inside the table's view: one after where the table starts.
						if (off.length) fitColumns(view, view.posAtDOM(block, 0) - 1, off.indexOf(Math.min(...off)));
						return true;
					},
				},
			},
		}),
);
