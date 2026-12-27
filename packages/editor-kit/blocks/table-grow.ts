import type { Node as ProseNode } from '@milkdown/prose/model';
import { keymap } from '@milkdown/prose/keymap';
import { TextSelection, type Command, type EditorState, type Transaction } from '@milkdown/prose/state';
import { TableMap, addColumn, removeColumn, type TableRect } from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';

/**
 * A table grown from its edges: a thin「+」bar along its bottom and one along its right. A click adds a row or a
 * column; pressed and dragged outward, as many as it is dragged over; dragged back, the last rows or columns go, only
 * as long as they are empty (never one with something in it). The caret goes to what was added, to be typed in. Tab in the last cell adds a row too (Typora's).
 *
 * While the bar is dragged nothing in the article changes: a preview follows it (dashed cells for what is added, the
 * rows or columns that would go in red, 「3 行 × 4 列」 by the pointer); let go, one transaction, undone in one step.
 *
 * From Ramet: packages/web/src/editor/table-grow.ts (the bars, the drag and its preview), table-ops.ts
 * (`growRows`, `growCols`, `shrinkableRows`, `shrinkableCols`), table-nav.ts (Tab in the last cell). Here the bars
 * are a table view's of the Milkdown fork's (Crepe's), put round it from outside (table-edges.ts); a finger drags them
 * too (pointer events, not the mouse's).
 */

/** A column added to a table whose columns have widths: as wide as this (px). */
export const NEW_COL_WIDTH = 120;

/** A table the columns of which would be narrower than this, shared out, is given widths instead (and scrolls). */
const NARROWEST_SHARED = NEW_COL_WIDTH;

/** Moved less than this (px) between press and let go: a click, one added. */
const CLICK_SLOP = 3;

/** A row's height when none can be measured (one line of a cell). */
const FALLBACK_ROW = 34;

const range = (count: number): number[] => Array.from({ length: Math.max(0, count) }, (_, index) => index);

/** The table at `pos` as prosemirror-tables' commands take it. */
function rectAt(doc: ProseNode, pos: number): TableRect | null {
	const table = doc.nodeAt(pos);
	if (!table || table.type.spec.tableRole !== 'table') return null;
	const map = TableMap.get(table);
	return { map, table, tableStart: pos + 1, left: 0, top: 0, right: map.width, bottom: map.height };
}

/** A cell with nothing in it: its paragraphs empty (a picture, a formula, a line break are something). */
export function isEmptyCell(cell: ProseNode): boolean {
	let empty = true;
	cell.forEach((child) => {
		if (!child.isTextblock || child.childCount > 0) empty = false;
	});
	return empty;
}

/** How many of the last rows are empty and may go (the header and the first row under it always stay). */
export function shrinkableRows(table: ProseNode): number {
	let count = 0;
	for (let index = table.childCount - 1; index >= 2; index -= 1) {
		let empty = true;
		table.child(index).forEach((cell) => {
			if (!isEmptyCell(cell)) empty = false;
		});
		if (!empty) break;
		count += 1;
	}
	return count;
}

/** How many of the last columns are empty, their header too, and may go (the first column always stays). */
export function shrinkableCols(table: ProseNode): number {
	const map = TableMap.get(table);
	let count = 0;
	for (let column = map.width - 1; column >= 1; column -= 1) {
		const empty = range(map.height).every((row) => {
			const cell = table.nodeAt(map.map[row * map.width + column]!);
			return !!cell && isEmptyCell(cell);
		});
		if (!empty) break;
		count += 1;
	}
	return count;
}

/** A row put at the end of the table (`rect` as it is in `tr`): empty cells, each aligned as its column's header. */
function addBodyRow(tr: Transaction, rect: TableRect): number {
	const { table, tableStart, map } = rect;
	const { table_row: row, table_cell: cell } = table.type.schema.nodes;
	if (!row || !cell) return -1;
	const cells = range(map.width).map((column) => {
		const header = table.nodeAt(map.map[column]!);
		return cell.createAndFill(header ? { alignment: header.attrs.alignment } : null)!;
	});
	const at = tableStart + table.content.size;
	tr.insert(at, row.create(null, cells));
	return at;
}

/** `delta` > 0: that many rows added at the end; < 0: that many of the last (empty) rows taken away. */
export function growRows(tablePos: number, delta: number): Command {
	return (state, dispatch) => {
		const rect = rectAt(state.doc, tablePos);
		if (!rect || delta === 0 || -delta > shrinkableRows(rect.table)) return false;
		if (dispatch) {
			const tr = state.tr;
			if (delta > 0) {
				for (let index = 0; index < delta; index += 1) addBodyRow(tr, rectAt(tr.doc, tablePos)!);
			} else {
				let from = rect.tableStart;
				for (let index = 0; index < rect.table.childCount + delta; index += 1) from += rect.table.child(index).nodeSize;
				tr.delete(from, rect.tableStart + rect.table.content.size);
			}
			dispatch(tr);
		}
		return true;
	};
}

/** The table's widths, one a column (a column added since its widths were dragged has the last one's). */
function widthsOf(table: ProseNode, columns: number): number[] | null {
	const widths = table.attrs.widths as number[] | null;
	if (!Array.isArray(widths) || !widths.length) return null;
	return range(columns).map((index) => widths[index] ?? widths[widths.length - 1]!);
}

/**
 * Like growRows, for columns. A table whose columns were dragged to widths gets a column NEW_COL_WIDTH wide (or loses
 * the last widths); one that shares out its width keeps doing so, unless its columns would then be narrower than
 * NARROWEST_SHARED: then it is given the widths `measured` (its columns as they are, px) and new ones beside them, and
 * becomes wider than the page, scrolled sideways, as Notion's does.
 */
export function growCols(tablePos: number, delta: number, measured: readonly number[] = []): Command {
	return (state, dispatch) => {
		const start = rectAt(state.doc, tablePos);
		if (!start || delta === 0 || -delta > shrinkableCols(start.table)) return false;
		if (dispatch) {
			const tr = state.tr;
			const columns = start.map.width;
			if (delta > 0) {
				// addColumn places by the table before and maps through what it did: each at the end of the one before.
				for (let index = 0; index < delta; index += 1) addColumn(tr, start, columns);
				// Aligned as the column they were put beside (prosemirror-tables makes them left-aligned, written `:-`).
				const grown = rectAt(tr.doc, tablePos)!;
				for (let row = 0; row < grown.map.height; row += 1) {
					const beside = grown.table.nodeAt(grown.map.map[row * grown.map.width + columns - 1]!);
					for (let column = columns; column < columns + delta; column += 1) {
						const pos = grown.tableStart + grown.map.map[row * grown.map.width + column]!;
						const cell = tr.doc.nodeAt(pos);
						if (cell && beside && cell.attrs.alignment !== beside.attrs.alignment) tr.setNodeMarkup(pos, undefined, { ...cell.attrs, alignment: beside.attrs.alignment });
					}
				}
			} else {
				for (let index = 0; index < -delta; index += 1) {
					const now = rectAt(tr.doc, tablePos)!;
					removeColumn(tr, now, now.map.width - 1);
				}
			}
			let widths = widthsOf(start.table, columns);
			if (!widths && delta > 0 && measured.length === columns) {
				const total = measured.reduce((sum, width) => sum + width, 0);
				if (total / (columns + delta) < NARROWEST_SHARED) widths = measured.map((width) => Math.round(width));
			}
			const table = tr.doc.nodeAt(tablePos);
			if (widths && table) {
				const next = delta > 0 ? [...widths, ...range(delta).map(() => NEW_COL_WIDTH)] : widths.slice(0, columns + delta);
				tr.setNodeMarkup(tablePos, undefined, { ...table.attrs, widths: next });
			}
			dispatch(tr);
		}
		return true;
	};
}

/** The caret put in the first cell of the row (or the column) `index` of the table at `pos`. */
export function caretInAdded(tr: Transaction, pos: number, axis: 'row' | 'col', index: number): Transaction {
	const rect = rectAt(tr.doc, pos);
	const cell = rect?.map.map[axis === 'row' ? index * rect.map.width : index];
	return rect && cell !== undefined ? tr.setSelection(TextSelection.near(tr.doc.resolve(rect.tableStart + cell + 1), 1)) : tr;
}

/** Whether the caret is in the last cell of the table's last row. */
function inLastCell(state: EditorState): boolean {
	const { $from } = state.selection;
	if (!(state.selection instanceof TextSelection)) return false;
	for (let depth = $from.depth; depth > 2; depth -= 1) {
		const role = $from.node(depth).type.spec.tableRole;
		if (role === 'cell' || role === 'header_cell') {
			const row = $from.node(depth - 1);
			const table = $from.node(depth - 2);
			return row === table.lastChild && $from.node(depth) === row.lastChild;
		}
	}
	return false;
}

/** Tab in the last cell: a row added, the caret in its first cell (one step undone). Elsewhere Tab is the table's. */
export function tabAtLastCell(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
	if (!inLastCell(state)) return false;
	const { $from } = state.selection;
	let depth = $from.depth;
	while (depth > 0 && $from.node(depth).type.spec.tableRole !== 'table') depth -= 1;
	const rect = depth > 0 ? rectAt(state.doc, $from.before(depth)) : null;
	if (!rect) return false;
	if (dispatch) {
		const tr = state.tr;
		const at = addBodyRow(tr, rect);
		if (at < 0) return false;
		// In the new row: its start, its first cell's, that cell's paragraph's.
		tr.setSelection(TextSelection.near(tr.doc.resolve(at + 3), 1));
		dispatch(tr.scrollIntoView());
	}
	return true;
}

export const tableTabKeymap = $prose(() => keymap({ Tab: tabAtLastCell }));

type Axis = 'row' | 'col';

/** A plus: thick, its ends flat. */
const PLUS =
	'<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M12 3.75v16.5M3.75 12h16.5"/></svg>';

/** The width of the right bar and the height of the bottom one (a finger's are wider: touch.css). */
export function barSize(): number {
	return matchMedia('(pointer: coarse)').matches ? 28 : 16;
}

export type TableGrowParts = {
	view: EditorView;
	/** The table's block (the fork's `.milkdown-table-block`): the bars go at its foot. */
	block: HTMLElement;
	/** What scrolls the table sideways (`.table-wrapper`). */
	scroller: HTMLElement;
	table: HTMLElement;
	/** The table's rows (the fork's contentDOM). */
	body: HTMLElement;
	/** Where the table is in the article, or null. */
	position: () => number | null;
	/** How far right the bars may reach (px, in the window): the pane's edge, or none. */
	edge: () => number;
};

export type TableGrow = {
	/** Put again by the table as it is now (its size, how far it is scrolled). */
	layout(): void;
	destroy(): void;
};

/** The two bars of a table, put in its block, and their drag. */
export function tableGrowBars({ view, block, scroller, table, body, position, edge }: TableGrowParts): TableGrow {
	const makeBar = (axis: Axis): HTMLElement => {
		const bar = document.createElement('div');
		bar.className = `table-grow-bar is-${axis}`;
		bar.contentEditable = 'false';
		bar.setAttribute('role', 'button');
		bar.setAttribute('aria-label', axis === 'row' ? t('添加行') : t('添加列'));
		bar.title = axis === 'row' ? t('点击加一行，拖动加多行') : t('点击加一列，拖动加多列');
		bar.innerHTML = PLUS;
		bar.addEventListener('pointerdown', (event) => start(axis, event));
		// Not the editor's: no caret put, no selection started, nothing dragged.
		bar.addEventListener('mousedown', (event) => {
			event.preventDefault();
			event.stopPropagation();
		});
		anchor.append(bar);
		return bar;
	};
	// What the bars are placed from: a line of no height at the foot of the block, moving with it (the article above
	// it changing does not move them off the table). Not the block itself: the fork's handles are placed from what
	// holds the block, and would be thrown off if it held them.
	const anchor = document.createElement('div');
	anchor.className = 'table-grow-anchor';
	anchor.contentEditable = 'false';
	block.append(anchor);

	/** The bars where the table is: the bottom one along what is seen of it, the right one at its right edge when seen. */
	const layout = (): void => {
		if (!table.isConnected || !anchor.offsetParent) return;
		const outer = anchor.getBoundingClientRect();
		const x = (left: number) => left - outer.left;
		const y = (top: number) => top - outer.top;
		const box = table.getBoundingClientRect();
		const seen = scroller.getBoundingClientRect();
		const scrolls = scroller.scrollWidth > scroller.clientWidth + 1;
		const left = scrolls ? Math.max(box.left, seen.left) : box.left;
		const right = scrolls ? Math.min(box.right, seen.right) : box.right;
		Object.assign(rowBar.style, { left: `${x(left)}px`, top: `${y(box.bottom)}px`, width: `${Math.max(0, right - left)}px` });
		// Scrolled out of sight, the right edge has no bar; near the pane's edge, a narrower one (no page wider than it).
		const room = Math.min(barSize(), edge() - box.right);
		const shown = room >= 8 && (!scrolls || (box.right <= seen.right + 1 && box.right >= seen.left));
		colBar.hidden = !shown;
		Object.assign(colBar.style, { left: `${x(box.right)}px`, top: `${y(box.top)}px`, height: `${box.height}px`, width: `${Math.max(0, room)}px` });
	};

	/** A new row's height, as tall as the lowest row under the header (one line, mostly). */
	const rowStep = (): number => {
		let lowest = Infinity;
		for (const row of [...body.children].slice(1)) lowest = Math.min(lowest, (row as HTMLElement).offsetHeight);
		return Number.isFinite(lowest) && lowest > 0 ? lowest : FALLBACK_ROW;
	};

	/** The heights or widths of the last `count` rows or columns, the last first. */
	const trailing = (axis: Axis, count: number): number[] => {
		if (count < 1) return [];
		const items = axis === 'row' ? [...body.children] : [...(body.firstElementChild?.children ?? [])];
		return items
			.slice(-count)
			.reverse()
			.map((element) => (axis === 'row' ? (element as HTMLElement).offsetHeight : element.getBoundingClientRect().width));
	};

	/** The columns as wide as they are seen (the header row's cells), for growCols. */
	const measuredWidths = (): number[] => [...(body.firstElementChild?.children ?? [])].map((cell) => Math.round(cell.getBoundingClientRect().width));

	let cancel: (() => void) | null = null;

	const start = (axis: Axis, event: PointerEvent): void => {
		const at = position();
		const node = at === null ? null : view.state.doc.nodeAt(at);
		if (!view.editable || event.button !== 0 || !node) return;
		event.preventDefault();
		event.stopPropagation();
		const bar = axis === 'row' ? rowBar : colBar;
		bar.setPointerCapture(event.pointerId);
		const rows = node.childCount;
		const columns = node.firstChild?.childCount ?? 0;
		const step = axis === 'row' ? rowStep() : NEW_COL_WIDTH;
		const back = trailing(axis, axis === 'row' ? shrinkableRows(node) : shrinkableCols(node));
		const origin = axis === 'row' ? event.clientY : event.clientX;
		let count = 1; // let go without moving: one added
		let shrunk = 0; // px taken back (count < 0)
		let moved = false;

		const ghost = document.createElement('div');
		ghost.className = `table-grow-ghost is-${axis}`;
		ghost.style.setProperty('--step', `${step}px`);
		const handle = document.createElement('div');
		handle.className = `table-grow-handle is-${axis}`;
		handle.innerHTML = PLUS;
		const label = document.createElement('div');
		label.className = 'table-grow-label';
		bar.classList.add('is-dragging');

		const paint = (moving: PointerEvent): void => {
			// What is seen of the table: a wide one's ends may be scrolled out of sight.
			const box = table.getBoundingClientRect();
			const seen = scroller.getBoundingClientRect();
			const left = Math.max(box.left, seen.left);
			const right = Math.min(box.right, seen.right);
			const place = (element: HTMLElement, x: number, y: number, width: number | null, height: number | null) => {
				Object.assign(element.style, { left: `${x}px`, top: `${y}px` });
				if (width !== null) element.style.width = `${width}px`;
				if (height !== null) element.style.height = `${height}px`;
			};
			if (axis === 'row') {
				const edgeAt = count >= 0 ? box.bottom + count * step : box.bottom - shrunk;
				place(ghost, left, Math.min(edgeAt, box.bottom), right - left, Math.abs(edgeAt - box.bottom));
				place(handle, left, edgeAt, right - left, null);
			} else {
				const edgeAt = count >= 0 ? right + count * step : right - shrunk;
				place(ghost, Math.min(edgeAt, right), box.top, Math.abs(edgeAt - right), box.height);
				place(handle, edgeAt, box.top, null, box.height);
			}
			ghost.hidden = count === 0;
			ghost.classList.toggle('is-remove', count < 0);
			label.textContent = t('{rows} 行 × {columns} 列', { rows: rows + (axis === 'row' ? count : 0), columns: columns + (axis === 'col' ? count : 0) });
			Object.assign(label.style, { left: `${moving.clientX + 14}px`, top: `${moving.clientY + 14}px` });
		};
		const move = (moving: PointerEvent): void => {
			const distance = (axis === 'row' ? moving.clientY : moving.clientX) - origin;
			if (!moved && Math.abs(distance) < CLICK_SLOP) return;
			if (!moved) {
				document.body.append(ghost, handle, label);
				block.classList.add('is-growing');
			}
			moved = true;
			if (distance >= 0) {
				count = Math.round(distance / step);
				shrunk = 0;
			} else {
				// Back over the last rows or columns, each past its half: that one goes (only the empty ones).
				let taken = 0;
				shrunk = 0;
				while (taken < back.length && -distance >= shrunk + back[taken]! / 2) shrunk += back[taken++]!;
				count = -taken;
			}
			paint(moving);
		};
		const end = (): void => {
			bar.removeEventListener('pointermove', move);
			bar.removeEventListener('pointerup', up);
			bar.removeEventListener('pointercancel', end);
			ghost.remove();
			handle.remove();
			label.remove();
			bar.classList.remove('is-dragging');
			block.classList.remove('is-growing');
			cancel = null;
		};
		const up = (): void => {
			end();
			const pos = position();
			if (count === 0 || pos === null || view.isDestroyed) return;
			const command = axis === 'row' ? growRows(pos, count) : growCols(pos, count, measuredWidths());
			// The caret in what was added, its first cell (a finger's: left, or its keyboard would come up over the table).
			const typed = count > 0 && event.pointerType !== 'touch';
			command(view.state, (tr) => view.dispatch(typed ? caretInAdded(tr, pos, axis, axis === 'row' ? rows : columns) : tr));
			if (typed) view.focus();
			// Columns added past what is seen: scrolled to them.
			if (axis === 'col' && count > 0 && scroller.scrollWidth > scroller.clientWidth) scroller.scrollLeft = scroller.scrollWidth;
		};
		bar.addEventListener('pointermove', move);
		bar.addEventListener('pointerup', up);
		bar.addEventListener('pointercancel', end);
		cancel = end;
	};

	const rowBar = makeBar('row');
	const colBar = makeBar('col');

	return {
		layout,
		destroy() {
			cancel?.();
			anchor.remove();
		},
	};
}
