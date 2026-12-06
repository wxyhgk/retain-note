import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';

import { growCols, growRows, NEW_COL_WIDTH, shrinkableCols, shrinkableRows, tabAtLastCell } from '../blocks/table-grow.ts';

// The table grown from its edges (table-grow.ts, after Ramet's table-ops.ts): rows and columns added at the end, and
// taken away only while they are empty; Tab in the last cell adds a row.

const cellAttrs = { alignment: { default: 'left' }, colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } };
const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		table: { content: 'table_header_row table_row*', group: 'block', tableRole: 'table', attrs: { widths: { default: null } } },
		table_header_row: { content: 'table_header*', tableRole: 'row' },
		table_row: { content: 'table_cell*', tableRole: 'row' },
		table_header: { content: 'paragraph', tableRole: 'header_cell', attrs: cellAttrs },
		table_cell: { content: 'paragraph', tableRole: 'cell', attrs: cellAttrs },
	},
	marks: {},
});

const p = (text: string) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null);
const row = (texts: string[], header = false) =>
	(header ? schema.nodes.table_header_row : schema.nodes.table_row).create(
		null,
		texts.map((text) => (header ? schema.nodes.table_header : schema.nodes.table_cell).create({ alignment: null }, p(text))),
	);
/** A table, its first row the header; `widths` as dragged, or none. */
const table = (rows: string[][], widths: number[] | null = null) => schema.nodes.table.create({ widths }, rows.map((texts, index) => row(texts, index === 0)));
const words = (node: ProseNode) => {
	const out: string[][] = [];
	node.forEach((each) => {
		const cells: string[] = [];
		each.forEach((cell) => cells.push(cell.textContent));
		out.push(cells);
	});
	return out;
};

/** The state after `command`, the table at the start of the document. */
function run(start: ProseNode, command: (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean) {
	let state = EditorState.create({ doc: schema.nodes.doc.create(null, [start, p('after')]) });
	const done = command(state, (tr) => (state = state.apply(tr)));
	return { done, table: state.doc.child(0), state };
}

test('the empty last rows and columns may go; the header, the first row and column, and any with words stay', () => {
	assert.equal(shrinkableRows(table([['a', 'b'], ['1', ''], ['', ''], ['', '']])), 2);
	assert.equal(shrinkableRows(table([['a', 'b'], ['', ''], ['x', ''], ['', '']])), 1);
	assert.equal(shrinkableRows(table([['a', 'b'], ['', '']])), 0);
	assert.equal(shrinkableCols(table([['a', '', ''], ['1', '', '']])), 2);
	assert.equal(shrinkableCols(table([['a', 'b', ''], ['1', '', '']])), 1);
	assert.equal(shrinkableCols(table([['', ''], ['', '']])), 1);
});

test('rows added at the end, empty, aligned as their header; taken back only as far as they are empty', () => {
	const added = run(table([['a', 'b'], ['1', '2']]), growRows(0, 2));
	assert.ok(added.done);
	assert.deepEqual(words(added.table), [['a', 'b'], ['1', '2'], ['', ''], ['', '']]);
	assert.equal(added.table.child(3).child(0).attrs.alignment, null);
	assert.deepEqual(words(run(added.table, growRows(0, -2)).table), [['a', 'b'], ['1', '2']]);
	// Further than the empty ones: nothing done.
	assert.equal(run(added.table, growRows(0, -3)).done, false);
});

test('columns added at the end; a table that shares out its width gets widths once they would be too narrow', () => {
	const shared = run(table([['a', 'b'], ['1', '2']]), growCols(0, 1, [300, 300]));
	assert.deepEqual(words(shared.table), [['a', 'b', ''], ['1', '2', '']]);
	assert.equal(shared.table.attrs.widths, null);
	assert.equal(shared.table.child(0).child(2).type.name, 'table_header');
	// Aligned as the column beside them.
	assert.equal(shared.table.child(1).child(2).attrs.alignment, null);
	const crowded = run(table([['a', 'b'], ['1', '2']]), growCols(0, 4, [300, 300]));
	assert.deepEqual(crowded.table.attrs.widths, [300, 300, NEW_COL_WIDTH, NEW_COL_WIDTH, NEW_COL_WIDTH, NEW_COL_WIDTH]);
	// Dragged widths: one more for each new column, the last ones dropped with their columns.
	const sized = run(table([['a', 'b'], ['1', '2']], [100, 200]), growCols(0, 2));
	assert.deepEqual(sized.table.attrs.widths, [100, 200, NEW_COL_WIDTH, NEW_COL_WIDTH]);
	const back = run(sized.table, growCols(0, -2));
	assert.deepEqual(words(back.table), [['a', 'b'], ['1', '2']]);
	assert.deepEqual(back.table.attrs.widths, [100, 200]);
	assert.equal(run(sized.table, growCols(0, -3)).done, false);
});

test('Tab in the last cell: a row added, the caret in its first cell; in another cell, left to the table', () => {
	const start = table([['a', 'b'], ['1', '2']]);
	let state = EditorState.create({ doc: schema.nodes.doc.create(null, [start, p('after')]) });
	// The caret in "2", the last cell.
	let last = 0;
	state.doc.descendants((node, pos) => {
		if (node.isText && node.text === '2') last = pos + 1;
	});
	state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, last)));
	assert.ok(tabAtLastCell(state, (tr) => (state = state.apply(tr))));
	assert.deepEqual(words(state.doc.child(0)), [['a', 'b'], ['1', '2'], ['', '']]);
	const { $from } = state.selection;
	assert.equal($from.node($from.depth - 1).type.name, 'table_cell');
	assert.equal($from.index($from.depth - 2), 0);
	assert.equal($from.index($from.depth - 3), 2);
	// In "1": not the last cell.
	let first = 0;
	state.doc.descendants((node, pos) => {
		if (node.isText && node.text === '1') first = pos + 1;
	});
	assert.equal(tabAtLastCell(state.apply(state.tr.setSelection(TextSelection.create(state.doc, first)))), false);
});
