import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { addColumnAfter, deleteColumn, moveTableColumn, moveTableRow } from 'prosemirror-tables';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { transposed } from '../blocks/table-actions.ts';
import { growTable } from '../blocks/table-grow.ts';
import { readShadesComment, remarkTableShades, shadeLines, shadesComment, tableShades } from '../blocks/table-shades.ts';
import { columnsKept } from '../blocks/table-widths.ts';

// A table's rows and columns shaded, in a comment before it (table-shades.ts); its widths and its shades going with
// the columns and rows they are of (table-widths.ts); rows and columns grown at once (table-grow.ts).

const cellAttrs = { alignment: { default: 'left' }, colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null }, rowShade: { default: null }, colShade: { default: null } };
const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		table: { content: 'table_header_row table_row+', group: 'block', tableRole: 'table', attrs: { widths: { default: null } } },
		table_header_row: { content: 'table_header*', tableRole: 'row' },
		table_row: { content: 'table_cell*', tableRole: 'row' },
		table_header: { content: 'paragraph', tableRole: 'header_cell', attrs: cellAttrs },
		table_cell: { content: 'paragraph', tableRole: 'cell', attrs: cellAttrs },
	},
});
const { nodes } = schema;
const p = (text: string) => nodes.paragraph.create(null, text ? schema.text(text) : null);
const table = (rows: string[][], widths: number[] | null = null) =>
	nodes.table.create(
		{ widths },
		rows.map((texts, index) => (index ? nodes.table_row : nodes.table_header_row).create(null, texts.map((text) => (index ? nodes.table_cell : nodes.table_header).create({ alignment: null }, p(text))))),
	);
const start = (node: ProseNode) => EditorState.create({ doc: nodes.doc.create(null, [p('before'), node]) });
/** Where the table is. */
const AT = 8;
const tableOf = (state: EditorState) => state.doc.child(1);
type Command = (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean;
/** `command`, then what the widths' plugin adds to it. */
function run(state: EditorState, command: Command): EditorState {
	let next = state;
	assert.ok(command(state, (tr) => (next = state.apply(tr))));
	const steps: Transaction[] = [];
	command(state, (tr) => steps.push(tr));
	const kept = columnsKept(steps, state, next);
	return kept ? next.apply(kept) : next;
}
const header = (node: ProseNode) => Array.from({ length: node.firstChild!.childCount }, (_, at) => node.firstChild!.child(at).textContent);
const inCell = (state: EditorState, text: string): EditorState => {
	let at = -1;
	state.doc.descendants((node, pos) => {
		if (node.isText && node.text === text) at = pos;
	});
	return state.apply(state.tr.setSelection((state.selection.constructor as unknown as { near(pos: unknown): typeof state.selection }).near(state.doc.resolve(at))));
};

const markdown = (text: string) => String(unified().use(remarkParse).use(remarkGfm).use(remarkTableShades as never).use(remarkStringify).processSync(text));

test('the comment read and written back the same; a table without one, or another comment, left alone', () => {
	const written = '<!-- tableshades: row 1 light, row 3 dark, column 2 medium -->\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n';
	assert.equal(markdown(written), written);
	const plain = '| a | b |\n| - | - |\n| 1 | 2 |\n';
	assert.equal(markdown(plain), plain);
	for (const other of ['<!-- a note -->', '<!-- tableshades: row 1 red -->', '<!-- tableshades: -->']) assert.equal(markdown(`${other}\n\n${plain}`), `${other}\n\n${plain}`);
	// In a list or a quote; not before what is no table.
	const quoted = '> <!-- tableshades: column 1 light -->\n> | a |\n> | - |\n> | 1 |\n';
	assert.equal(markdown(quoted), quoted);
	const alone = '<!-- tableshades: column 1 light -->\n\ntext\n';
	assert.equal(markdown(alone), alone);
	assert.deepEqual(readShadesComment('<!-- tableshades: row 2 light -->'), [{ axis: 'row', index: 1, shade: 'light' }]);
	assert.equal(shadesComment({ rows: [null, null], columns: [null] }), '');
});

test('shades go with their row and column: moved, turned over, taken off', () => {
	let state = start(table([['a', 'b', 'c'], ['1', '2', '3'], ['4', '5', '6']]));
	state = state.apply(shadeLines(shadeLines(state.tr, AT, 'row', [1], 'dark'), AT, 'col', [0], 'light'));
	assert.deepEqual(tableShades(tableOf(state)), { rows: [null, 'dark', null], columns: ['light', null, null] });
	const moved = run(run(inCell(state, '1'), moveTableColumn({ from: 0, to: 2 }) as Command), moveTableRow({ from: 1, to: 2 }) as Command);
	assert.deepEqual(tableShades(tableOf(moved)), { rows: [null, null, 'dark'], columns: [null, null, 'light'] });
	assert.deepEqual(tableShades(transposed(tableOf(state))!), { rows: ['light', null, null], columns: [null, 'dark', null] });
	// Rows and columns added since are in the shaded lines too.
	const grown = run(state, growTable(AT, 1, 1));
	assert.deepEqual(tableShades(tableOf(grown)), { rows: [null, 'dark', null, null], columns: ['light', null, null, null] });
	const off = state.apply(shadeLines(shadeLines(state.tr, AT, 'row', [1], null), AT, 'col', [0], null));
	assert.equal(shadesComment(tableShades(tableOf(off))), '');
});

test('widths go with their columns: moved, put in, taken away; a column put in is aligned as the one beside it', () => {
	const state = inCell(start(table([['a', 'b', 'c'], ['1', '2', '3']], [100, 200, 300])), '1');
	const moved = run(state, moveTableColumn({ from: 0, to: 2 }) as Command);
	assert.deepEqual(header(tableOf(moved)), ['b', 'c', 'a']);
	assert.deepEqual(tableOf(moved).attrs.widths, [200, 300, 100]);
	const added = run(state, addColumnAfter);
	assert.deepEqual(tableOf(added).attrs.widths, [100, 120, 200, 300]);
	assert.equal(tableOf(added).child(1).child(1).attrs.alignment, null);
	const less = run(state, deleteColumn);
	assert.deepEqual(tableOf(less).attrs.widths, [200, 300]);
	// Typed in: nothing to put right.
	const typing = state.tr.insertText('x');
	assert.equal(columnsKept([typing], state, state.apply(typing)), null);
});

test('rows and columns grown at once; only empty ones taken away', () => {
	const state = start(table([['a', 'b', ''], ['1', '2', ''], ['', '', '']], [100, 200, 300]));
	const more = tableOf(run(state, growTable(AT, 2, 1)));
	assert.deepEqual([more.childCount, more.firstChild!.childCount, more.attrs.widths], [5, 4, [100, 200, 300, 120]]);
	const less = tableOf(run(state, growTable(AT, -1, -1)));
	assert.deepEqual([less.childCount, less.firstChild!.childCount, less.attrs.widths], [2, 2, [100, 200]]);
	const both = tableOf(run(state, growTable(AT, 1, -1)));
	assert.deepEqual([both.childCount, both.firstChild!.childCount], [4, 2]);
	assert.equal(growTable(AT, -2, 0)(state), false);
	assert.equal(growTable(AT, 0, -2)(state), false);
});
