import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';

/**
 * What the table's own block menu does to the whole of it (SiYuan's 表格菜单): 行列互换, the first column then the
 * header; 列宽平均分, the widths dragged at its edges let go (`<!-- colwidths -->` no longer written), the columns
 * sharing the width.
 */

/** The cells of a table, row by row. */
function cells(table: ProseNode): ProseNode[][] {
	const rows: ProseNode[][] = [];
	table.forEach((row) => {
		const cellsOfRow: ProseNode[] = [];
		row.forEach((cell) => cellsOfRow.push(cell));
		rows.push(cellsOfRow);
	});
	return rows;
}

/** The table turned over its diagonal: row i column j now row j column i; the first column its header. Null when it cannot be (cells merged). */
export function transposed(table: ProseNode): ProseNode | null {
	const schema = table.type.schema;
	const { table_header_row: headerRow, table_row: row, table_header: header, table_cell: cell } = schema.nodes;
	if (!headerRow || !row || !header || !cell) return null;
	const rows = cells(table);
	const width = rows[0]?.length ?? 0;
	if (!width || rows.some((each) => each.length !== width)) return null;
	// The columns now are rows then, which had no alignment of their own: each as the first column was.
	const alignment = rows[0]![0]!.attrs.alignment;
	const turned = Array.from({ length: width }, (_, column) => {
		const type = column === 0 ? header : cell;
		const made = rows.map((each) => type.create({ ...each[column]!.attrs, alignment }, each[column]!.content));
		return (column === 0 ? headerRow : row).create(null, made);
	});
	return table.type.create({ ...table.attrs, widths: null }, turned);
}

/** 行列互换 on the table at `pos`. */
export function transposeTable(view: EditorView, pos: number): void {
	const table = view.state.doc.nodeAt(pos);
	const turned = table && transposed(table);
	if (!table || !turned) return;
	view.dispatch(view.state.tr.replaceWith(pos, pos + table.nodeSize, turned).scrollIntoView());
	view.focus();
}

/** Whether the table's columns were made widths of their own (dragged at their edges). */
export function hasWidths(table: ProseNode): boolean {
	return Array.isArray(table.attrs.widths) && table.attrs.widths.length > 0;
}

/** 列宽平均分: the table at `pos` sharing its width among its columns again. */
export function evenWidths(view: EditorView, pos: number): void {
	const table = view.state.doc.nodeAt(pos);
	if (!table || !hasWidths(table)) return;
	view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...table.attrs, widths: null }));
	view.focus();
}
