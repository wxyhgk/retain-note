import assert from 'node:assert/strict';
import test from 'node:test';

import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, NodeSelection } from 'prosemirror-state';

import { planBlockEdit, planTurn, applyBlockEdit } from '../blocks/block-actions.ts';
import { BlockRangeSelection, blockRangeKey, selectableBlock, widerInColumns } from '../blocks/block-range.ts';
import { addColumn, blockBeside, columnBlocks, columnWidths, dropBeside, dropPastColumns, emptiedColumn, keptWidths, removeColumn, writeColumns } from '../blocks/columns-block.ts';
import '../blocks/callout-block.ts';
import { groupColumns } from '@blog/document/html-blocks.ts';

type Node = { type: string; value?: string; children?: Node[] };

const read = (markdown: string) => {
	const tree = unified().use(remarkParse).parse(markdown) as Node;
	groupColumns(tree);
	return tree;
};
const write = (tree: Node) => unified().use(remarkStringify, { bullet: '-', handlers: { columns: writeColumns } as never }).stringify(tree as never);

/** The tree as a short outline: `columns[column[paragraph] column[…]]`. */
const shape = (node: Node): string => (node.children ? `${node.type}[${node.children.map(shape).join(' ')}]` : node.type);

const two = '<div class="columns">\n<div>\n\n左栏\n\n</div>\n<div>\n\n右栏\n\n- 一\n- 二\n\n</div>\n</div>\n';

test('columns as the RetainNote writes them are read as columns, and written back the same', () => {
	const tree = read(`前\n\n${two}\n后\n`);
	assert.equal(shape(tree), 'root[paragraph[text] columns[column[paragraph[text]] column[paragraph[text] list[listItem[paragraph[text]] listItem[paragraph[text]]]]] paragraph[text]]');
	assert.equal(write(tree), `前\n\n${two}\n后\n`);
});

test('an empty column is read with an empty line, and written as an empty <div>', () => {
	const tree = read('<div class="columns">\n<div>\n\n</div>\n<div>\n\n右\n\n</div>\n</div>\n');
	assert.equal(shape(tree), 'root[columns[column[paragraph[]] column[paragraph[text]]]]');
	assert.equal(write(read('<div class="columns">\n<div>\n</div>\n<div>\n\n右\n\n</div>\n</div>\n')), '<div class="columns">\n<div>\n\n</div>\n<div>\n\n右\n\n</div>\n</div>\n');
});

test('columns in a column, and tags each on their own line with blank lines between, are read too', () => {
	const nested = `<div class="columns">\n<div>\n\n${two}\n</div>\n<div>\n\n外右\n\n</div>\n</div>\n`;
	const tree = read(nested);
	assert.match(shape(tree), /^root\[columns\[column\[columns\[column\[paragraph\[text\]\] column\[/u);
	assert.equal(write(tree), nested);
	const spaced = read('<div class="columns">\n\n<div>\n\n甲\n\n</div>\n\n<div>\n\n乙\n\n</div>\n\n</div>\n');
	assert.equal(shape(spaced), 'root[columns[column[paragraph[text]] column[paragraph[text]]]]');
});

test('HTML that is not columns as written, or does not close, is left as it is', () => {
	for (const markdown of [
		'<div class="columns">\n<div>\n\n只有一栏\n\n</div>\n</div>\n',
		'<div class="columns">\n<div>\n\n没关上\n',
		'<div class="columns" style="gap:0">\n<div>\n\n甲\n\n</div>\n<div>\n\n乙\n\n</div>\n</div>\n',
		'<div>\n\n普通的 div\n\n</div>\n',
	]) {
		assert.doesNotMatch(shape(read(markdown)), /columns/u, markdown);
	}
});

test('a column made wider says its share, which is read back and written again; equal ones say nothing', () => {
	const shared = '<div class="columns">\n<div style="flex: 1.5">\n\n宽\n\n</div>\n<div style="flex: 0.5">\n\n窄\n\n</div>\n</div>\n';
	const tree = read(shared);
	assert.deepEqual((tree.children![0] as Node & { widths?: number[] }).widths, [1.5, 0.5]);
	assert.equal(write(tree), shared);
	assert.equal((read(two).children![0] as Node & { widths?: unknown }).widths, null);
	assert.deepEqual(keptWidths([3, 1]), [1.5, 0.5]);
	assert.equal(keptWidths([2, 2, 2]), null);
});

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		columns: { content: 'column{2,}', group: 'block', attrs: { widths: { default: null } } },
		column: { content: 'block+', isolating: true },
		callout: { content: 'block+', group: 'block' },
		ordered_list: { content: 'list_item+', group: 'block', attrs: { order: { default: 1 } } },
		list_item: { content: 'paragraph block*' },
	},
});
const p = (text: string) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null);
const col = (...blocks: ProseNode[]) => schema.nodes.column.create(null, blocks);
const cols = (widths: number[] | null, ...columns: ProseNode[]) => schema.nodes.columns.create({ widths }, columns);
const doc = (...blocks: ProseNode[]) => schema.nodes.doc.create(null, blocks);
const outline = (node: ProseNode): string =>
	node.isTextblock ? node.textContent || '∅' : `${node.type.name === 'doc' ? '' : node.type.name}${node.attrs.widths ? JSON.stringify(node.attrs.widths) : ''}(${node.content.content.map(outline).join(' ')})`;
const posOf = (node: ProseNode, text: string) => {
	let at = -1;
	node.descendants((child, pos) => {
		if (at < 0 && child.isTextblock && child.textContent === text) at = pos;
	});
	return at;
};
/** Drags the block holding `text` (as the handle does: it selected) and drops it on a side of the block holding `onto`. */
function drag(document: ProseNode, text: string, onto: string, side: 'left' | 'right') {
	const from = posOf(document, text);
	const state = EditorState.create({ doc: document, selection: NodeSelection.create(document, from) });
	const slice = state.selection.content();
	return dropBeside(state, { pos: posOf(document, onto), side }, slice, state.selection);
}

test('a block dropped on a side of another: the two in columns, the dragged one on that side', () => {
	const right = drag(doc(p('甲'), p('乙'), p('丙')), '甲', '丙', 'right')!;
	assert.equal(outline(right.doc), '(乙 columns(column(丙) column(甲)))');
	// The caret goes with the block: at its end.
	assert.equal(right.selection.$from.parent.textContent, '甲');
	assert.equal(right.selection.$from.parentOffset, 1);
	const left = drag(doc(p('甲'), p('乙')), '乙', '甲', 'left')!;
	assert.equal(outline(left.doc), '(columns(column(乙) column(甲)))');
});

test('dropped beside a block in columns: a column more there, as wide as they are on average', () => {
	const state = doc(p('外'), cols([1.5, 0.5], col(p('左')), col(p('右'))));
	assert.equal(outline(drag(state, '外', '右', 'left')!.doc), '(columns[1.5,1,0.5](column(左) column(外) column(右)))');
	// Out of one column beside another: the column it left, empty, goes.
	const moved = drag(doc(cols(null, col(p('甲')), col(p('乙')), col(p('丙')))), '甲', '丙', 'right')!;
	assert.equal(outline(moved.doc), '(columns(column(乙) column(丙) column(甲)))');
	// And with one left, its blocks are back in the article.
	const two = drag(doc(cols(null, col(p('甲')), col(p('乙'))), p('后')), '甲', '后', 'left')!;
	assert.equal(outline(two.doc), '(乙 columns(column(甲) column(后)))');
});

test('not dropped beside: onto itself, columns into columns, or columns already full', () => {
	assert.equal(drag(doc(p('甲'), p('乙')), '甲', '甲', 'right'), null);
	const full = doc(p('外'), cols(null, col(p('1')), col(p('2')), col(p('3')), col(p('4')), col(p('5'))));
	assert.equal(drag(full, '外', '3', 'right'), null);
	const nested = doc(cols(null, col(p('a')), col(p('b'))), p('外'));
	const state = EditorState.create({ doc: nested, selection: NodeSelection.create(nested, 0) });
	assert.equal(dropBeside(state, { pos: posOf(nested, '外'), side: 'left' }, state.selection.content(), state.selection), null);
});

test('the block beside which a drop goes: at the top of the article or of a column', () => {
	const document = doc(p('外'), cols(null, col(p('左'), p('左二')), col(p('右'))));
	const inLeft = blockBeside(document.resolve(posOf(document, '左二') + 1))!;
	assert.equal(inLeft.node.textContent, '左二');
	assert.equal(inLeft.inColumn, true);
	assert.equal(blockBeside(document.resolve(posOf(document, '外') + 1))!.inColumn, false);
});

test('a column taken away or added keeps the others\' shares', () => {
	const document = doc(cols([1.5, 1, 0.5], col(p('a')), col(p('b')), col(p('c'))));
	const state = EditorState.create({ doc: document });
	assert.equal(outline(removeColumn(state.tr, 0, 1).doc), '(columns[1.5,0.5](column(a) column(c)))');
	assert.equal(outline(addColumn(state.tr, 0, 3, p('d')).doc), '(columns[1.5,1,0.5,1](column(a) column(b) column(c) column(d)))');
	assert.deepEqual(columnWidths(cols([2], col(p('x')), col(p('y')))), [1, 1], 'shares that do not fit are none');
});

test('dragged out of a column as usual, the column left empty goes', () => {
	const document = doc(cols(null, col(p('甲')), col(p('乙'))), p('后'));
	const before = EditorState.create({ doc: document, selection: NodeSelection.create(document, posOf(document, '甲')) });
	// What a drop after 后 does: the block put there, then the selection deleted.
	const drop = before.tr.insert(document.content.size, p('甲'));
	drop.deleteSelection().setMeta('uiEvent', 'drop');
	const after = before.apply(drop);
	assert.equal(outline(after.doc), '(columns(column(∅) column(乙)) 后 甲)');
	const fixed = emptiedColumn([drop], before, after)!;
	assert.equal(outline(fixed.doc), '(乙 后 甲)');
	// A drop that did not empty it: nothing.
	assert.equal(emptiedColumn([before.tr.insertText('x', 1)], before, before), null);
});

const list = (order: number, ...items: string[]) => schema.nodes.ordered_list.create({ order }, items.map((text) => schema.nodes.list_item.create(null, p(text))));
/** What is picked from the block holding `a` to the one holding `b` turned into columns. */
function spread(document: ProseNode, a: string, b = a) {
	const last = posOf(document, b);
	const edit = planTurn(document, posOf(document, a), last + document.nodeAt(last)!.nodeSize, 'columns');
	return edit && { doc: applyBlockEdit(document, edit), caret: edit.cursor };
}

test('转换成分栏: each block in a column of its own; one alone with an empty column beside it, the caret there', () => {
	assert.equal(outline(spread(doc(p('前'), p('甲'), p(''), p('乙'), p('丙')), '甲', '丙')!.doc), '(前 columns(column(甲) column(乙) column(丙)))');
	const alone = spread(doc(p('甲'), p('后')), '甲')!;
	assert.equal(outline(alone.doc), '(columns(column(甲) column(∅)) 后)');
	const $caret = alone.doc.resolve(alone.caret);
	assert.deepEqual([$caret.parent.type.name, $caret.parent.content.size, $caret.index(1)], ['paragraph', 0, 1]);
	// Of the handle's block, not what is selected.
	assert.equal(outline(applyBlockEdit(doc(p('甲')), planBlockEdit(doc(p('甲')), 0, { type: 'turn', kind: 'columns' })!)), '(columns(column(甲) column(∅)))');
});

test('转换成分栏: more blocks than columns can be go in five, in order, as even as can be', () => {
	const seven = doc(...'一二三四五六七'.split('').map(p));
	assert.equal(outline(spread(seven, '一', '七')!.doc), '(columns(column(一 二) column(三 四) column(五) column(六) column(七)))');
	assert.equal(outline(spread(doc(...'一二三四五六'.split('').map(p)), '一', '六')!.doc), '(columns(column(一 二) column(三) column(四) column(五) column(六)))');
});

test("转换成分栏: a list's items are blocks, numbered as they were; columns among them stay columns", () => {
	const listed = doc(p('甲'), list(1, 'a', 'b'));
	const made = planTurn(listed, 0, listed.content.size, 'columns')!;
	const after = applyBlockEdit(listed, made);
	assert.equal(outline(after), '(columns(column(甲) column(ordered_list(list_item(a))) column(ordered_list(list_item(b)))))');
	assert.equal(after.firstChild!.child(2).firstChild!.attrs.order, 2);
	// One of its items: the list parted round the columns.
	assert.equal(outline(spread(doc(list(1, 'a', 'b', 'c')), 'b')!.doc), '(ordered_list(list_item(a)) columns(column(ordered_list(list_item(b))) column(∅)) ordered_list(list_item(c)))');
	assert.equal(outline(spread(doc(p('前'), cols(null, col(p('左')), col(p('右'))), p('后')), '前', '后')!.doc), '(columns(column(前) column(左) column(右) column(后)))');
});

test('转换成分栏: not in columns; the blocks picked in a callout stay in it', () => {
	assert.equal(spread(doc(cols(null, col(p('左')), col(p('右')))), '左'), null);
	const callout = doc(schema.nodes.callout.create(null, [p('甲'), p('乙'), p('丙')]));
	assert.equal(outline(spread(callout, '甲', '乙')!.doc), '(callout(columns(column(甲) column(乙)) 丙))');
});

test('columns taken apart: their blocks one after another, the empty ones left out', () => {
	const blocks = columnBlocks(cols(null, col(p('甲'), list(1, 'a')), col(p('')), col(list(2, 'b'), p('乙'))));
	assert.equal(outline(doc(...blocks)), '(甲 ordered_list(list_item(a) list_item(b)) 乙)');
	assert.equal(outline(doc(...columnBlocks(cols(null, col(p('')), col(p('')))))), '(∅)');
});

test('selecting in columns: the block of the column, then its blocks, then the columns whole', () => {
	const document = doc(p('前'), cols(null, col(p('左'), list(1, 'a')), col(p('右'))), p('后'));
	const columnsPos = document.child(0).nodeSize;
	const left = posOf(document, '左');
	assert.equal(selectableBlock(document, left + 1)!.pos, left);
	const column = widerInColumns(document, left + 1, left + 1)!;
	assert.deepEqual([column.from, column.to], [columnsPos + 2, columnsPos + 1 + document.child(1).child(0).nodeSize - 1]);
	const whole = widerInColumns(document, column.from, column.to)!;
	assert.deepEqual([whole.from, whole.to], [columnsPos, columnsPos + document.child(1).nodeSize]);
	assert.equal(widerInColumns(document, whole.from, whole.to), null);
	// Between columns, the columns; never one column as a block.
	assert.equal(selectableBlock(document, columnsPos + 1)!.node.type.name, 'columns');
	// ↑ from the first block of a column, ↓ from the last: the columns whole, then out.
	for (const [text, key] of [['左', 'ArrowUp'], ['右', 'ArrowDown']] as const) {
		const state = EditorState.create({ doc: document, selection: BlockRangeSelection.tryCreate(document, posOf(document, text), posOf(document, text))! });
		let next = state;
		blockRangeKey(state, { key }, (tr) => (next = state.apply(tr)));
		assert.equal(next.selection.from, columnsPos, key);
		assert.equal(next.selection.to, columnsPos + document.child(1).nodeSize, key);
	}
});

test('⌫ on all of a column takes the column; the others keep their shares', () => {
	const remove = (document: ProseNode, text: string) => {
		const state = EditorState.create({ doc: document, selection: BlockRangeSelection.tryCreate(document, posOf(document, text), posOf(document, text))! });
		let after = state;
		blockRangeKey(state, { key: 'Backspace' }, (tr) => (after = state.apply(tr)));
		return after;
	};
	const three = remove(doc(cols([1.5, 1, 0.5], col(p('a')), col(p('b')), col(p('c')))), 'b');
	assert.equal(outline(three.doc), '(columns[1.5,0.5](column(a) column(c)))');
	assert.equal(three.selection.$from.parent.textContent, 'c');
	const two = remove(doc(cols(null, col(p('a')), col(p('b'))), p('后')), 'b');
	assert.equal(outline(two.doc), '(a 后)');
	assert.equal(outline(remove(doc(cols(null, col(p('a'), p('x')), col(p('b')))), 'a').doc), '(columns(column(x) column(b)))');
});

test('columns dragged into columns go over or under them; onto themselves nowhere', () => {
	const document = doc(cols(null, col(p('a')), col(p('b'))), p('中'), cols(null, col(p('c')), col(p('d'))));
	const state = EditorState.create({ doc: document, selection: NodeSelection.create(document, 0) });
	const last = document.content.size - document.lastChild!.nodeSize;
	const slice = state.selection.content();
	assert.equal(outline(dropPastColumns(state, last, 1, slice, state.selection).doc), '(中 columns(column(c) column(d)) columns(column(a) column(b)))');
	assert.equal(outline(dropPastColumns(state, last, -1, slice, state.selection).doc), '(中 columns(column(a) column(b)) columns(column(c) column(d)))');
	assert.equal(dropPastColumns(state, 0, 1, slice, state.selection).docChanged, false);
});

test('all of a column cut: the column goes, the others keep their shares, an empty one beside it stays', () => {
	const document = doc(cols([1.5, 1, 0.5], col(p('a')), col(p('')), col(p('c'))));
	const before = EditorState.create({ doc: document, selection: BlockRangeSelection.tryCreate(document, posOf(document, 'a'), posOf(document, 'a'))! });
	const cut = before.tr.deleteSelection().setMeta('uiEvent', 'cut');
	const after = before.apply(cut);
	const fixed = emptiedColumn([cut], before, after);
	assert.equal(outline((fixed ?? cut).doc), '(columns[1.33,0.67](column(∅) column(c)))');
});
