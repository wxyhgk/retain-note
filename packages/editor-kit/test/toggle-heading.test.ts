import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';

import { applyBlockEdit, blockKind, planBlockEdit, planTurn } from '../blocks/block-actions.ts';
import { duplicateBlocks, moveBlocks, selectBlockInHand } from '../blocks/block-keys.ts';
import { BlockRangeSelection, blockRangeKey, pickedEnd, selectBlockForHandle } from '../blocks/block-range.ts';
import { movedHeadings } from '../blocks/heading-fold.ts';
import '../blocks/callout-block.ts';
import '../blocks/columns-block.ts';
import '../blocks/toggle-block.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		heading: { content: 'inline*', group: 'block', attrs: { level: { default: 1 }, toggle: { default: false } } },
		callout: { content: 'block+', group: 'block', attrs: { kind: { default: 'note' } } },
		toggle: { content: '(block | toggle_title)+', group: 'block', attrs: { open: { default: false } } },
		toggle_title: { content: 'text*' },
		columns: { content: 'column+', group: 'block', attrs: { widths: { default: null } } },
		column: { content: 'block+' },
	},
});

/** A line of the documents below: `>## 甲` a toggle heading, `## 甲` a heading, anything else a paragraph. */
function block(line: string): ProseNode {
	const [, toggle, marks, words] = /^(>?)(#*) ?(.*)$/u.exec(line)!;
	const content = words ? [schema.text(words)] : [];
	return marks ? schema.node('heading', { level: marks.length, toggle: Boolean(toggle) }, content) : schema.node('paragraph', null, content);
}
const doc = (...lines: Array<string | ProseNode>) => schema.node('doc', null, lines.map((line) => (typeof line === 'string' ? block(line) : line)));
const lines = (node: ProseNode): string[] => node.content.content.map((each) => (each.type.name === 'heading' ? `${each.attrs.toggle ? '>' : ''}${'#'.repeat(each.attrs.level)} ${each.textContent}` : each.isTextblock ? each.textContent : `${each.type.name}(${lines(each).join('|')})`));

function posOf(document: ProseNode, words: string): number {
	let at = -1;
	document.descendants((node, pos) => {
		if (at < 0 && node.isTextblock && node.textContent === words) at = pos;
	});
	assert.ok(at >= 0, words);
	return at;
}
const caretIn = (document: ProseNode, words: string) => EditorState.create({ doc: document, selection: TextSelection.create(document, posOf(document, words) + 1) });
const picked = (document: ProseNode, anchor: string, head = anchor) => EditorState.create({ doc: document, selection: new BlockRangeSelection(document, posOf(document, anchor), posOf(document, head)) });
function run(state: EditorState, command: (state: EditorState, dispatch: (tr: Transaction) => void) => boolean): EditorState {
	let next = state;
	assert.equal(command(state, (tr) => (next = state.apply(tr))), true);
	return next;
}
const taken = (state: EditorState) => lines(schema.node('doc', null, state.doc.slice(state.selection.from, state.selection.to).content));

const page = () => doc('前', '>## 甲', '一', '### 小', '二', '## 乙', '三');

test('picked, a toggle heading takes its section; a plain heading only itself', () => {
	assert.deepEqual(taken(picked(page(), '甲')), ['>## 甲', '一', '### 小', '二']);
	assert.deepEqual(taken(picked(page(), '乙')), ['## 乙']);
	assert.deepEqual(taken(picked(page(), '一')), ['一']);
	// The empty line at the page's end stays.
	assert.deepEqual(taken(picked(doc('>## 甲', '一', ''), '甲')), ['>## 甲', '一']);
	const { selection } = picked(page(), '甲');
	assert.equal(pickedEnd(selection), posOf(page(), '一'));
	const esc = run(caretIn(page(), '甲'), selectBlockInHand);
	assert.equal(esc.selection.anchor, esc.selection.head);
	assert.deepEqual(taken(esc).length, 4);
});

test('deleted, copied and typed after', () => {
	assert.deepEqual(lines(run(picked(page(), '甲'), (state, go) => blockRangeKey(state, { key: 'Backspace' }, go)).doc), ['前', '## 乙', '三']);
	assert.deepEqual(lines(run(caretIn(page(), '甲'), duplicateBlocks).doc), ['前', '>## 甲', '一', '### 小', '二', '>## 甲', '一', '### 小', '二', '## 乙', '三']);
	assert.equal(lines(run(picked(page(), '甲'), (state, go) => blockRangeKey(state, { key: 'x', text: 'x' }, go)).doc)[1], '>## 甲x');
	assert.equal(run(picked(page(), '甲'), (state, go) => blockRangeKey(state, { key: 'Enter' }, go)).selection.$from.parent.textContent, '甲');
});

test('⇧↓ goes on past the section taken already, ⇧↑ back to it', () => {
	const press = (state: EditorState, key: string) => run(state, (each, go) => blockRangeKey(each, { key, shiftKey: true }, go));
	const down = press(picked(page(), '甲'), 'ArrowDown');
	assert.deepEqual(taken(down).at(-1), '## 乙');
	assert.deepEqual(taken(press(down, 'ArrowUp')), ['>## 甲', '一', '### 小', '二']);
	assert.deepEqual(taken(press(press(down, 'ArrowUp'), 'ArrowUp')), ['前', '>## 甲', '一', '### 小', '二']);
});

test('moved, it goes over whole sections and takes no other text in', () => {
	const document = doc('>## 甲', '一', '## 乙', '二', '>## 丙', '三');
	const down = run(caretIn(document, '甲'), (state, go) => moveBlocks(state, 1, go));
	assert.deepEqual(lines(down.doc), ['## 乙', '二', '>## 甲', '一', '>## 丙', '三']);
	assert.equal(down.selection.$from.parent.textContent, '甲');
	assert.deepEqual(lines(run(down, (state, go) => moveBlocks(state, -1, go)).doc), lines(document));
	assert.deepEqual(lines(run(picked(document, '丙'), (state, go) => moveBlocks(state, -1, go)).doc), ['>## 甲', '一', '>## 丙', '三', '## 乙', '二']);
	// Over the text before the first heading there is nowhere to go: it would be the section's.
	assert.deepEqual(lines(run(caretIn(page(), '甲'), (state, go) => moveBlocks(state, -1, go)).doc), lines(page()));
	assert.deepEqual(lines(run(caretIn(doc('>## 甲', '一', '## 乙', ''), '甲'), (state, go) => moveBlocks(state, 1, go)).doc), ['## 乙', '>## 甲', '一', '']);
});

test('its handle inside the section takes that block alone', () => {
	const state = picked(page(), '甲');
	const one = selectBlockForHandle(state, posOf(state.doc, '一'))!;
	assert.equal(one.to - one.from, 3);
	assert.equal(selectBlockForHandle(state, posOf(state.doc, '甲')), state.selection);
});

const turn = (document: ProseNode, words: string, kind: string) => {
	const { selection } = picked(document, words);
	return lines(applyBlockEdit(document, planTurn(document, selection.from, pickedEnd(selection), kind)!));
};

test('转换成: the heading alone turns, into what holds blocks with its section', () => {
	assert.equal(blockKind(block('>## 甲')), 'toggle-h2');
	assert.deepEqual(turn(page(), '前', 'toggle-h3'), ['>### 前', '>## 甲', '一', '### 小', '二', '## 乙', '三']);
	assert.deepEqual(turn(page(), '甲', 'h2'), ['前', '## 甲', '一', '### 小', '二', '## 乙', '三']);
	assert.deepEqual(turn(page(), '乙', 'toggle-h2').slice(-2), ['>## 乙', '三']);
	assert.deepEqual(turn(page(), '甲', 'toggle'), ['前', 'toggle(甲|一|### 小|二)', '## 乙', '三']);
	assert.deepEqual(turn(page(), '甲', 'callout'), ['前', 'callout(>## 甲|一|### 小|二)', '## 乙', '三']);
	assert.deepEqual(turn(page(), '甲', 'columns')[1], 'columns(column(>## 甲|一|### 小|二)|column())');
});

test('a toggle turns into a toggle heading over what it held', () => {
	const toggle = schema.node('toggle', null, [schema.node('toggle_title', null, schema.text('题')), block('一'), block('二')]);
	const document = doc(toggle, '## 后');
	assert.deepEqual(lines(applyBlockEdit(document, planBlockEdit(document, 0, { type: 'turn', kind: 'toggle-h2' })!)), ['>## 题', '一', '二', '## 后']);
});

test('what is folded stays so: its level changed, moved, and the document written anew by another window', () => {
	const before = EditorState.create({ doc: doc('前', '>## 甲', '一', '## 乙', '二') });
	const at = posOf(before.doc, '甲');
	const level = before.tr.replaceWith(at, at + 3, block('>### 甲'));
	assert.deepEqual(movedHeadings(level, before.doc, [at]), [at]);
	const moved = run(EditorState.create({ doc: before.doc, selection: TextSelection.create(before.doc, at + 1) }), (state, go) => moveBlocks(state, 1, (tr) => {
		assert.deepEqual(movedHeadings(tr, before.doc, [at]), [posOf(tr.doc, '甲')]);
		go(tr);
	}));
	assert.deepEqual(lines(moved.doc), ['前', '## 乙', '二', '>## 甲', '一']);
	const others = before.tr.replaceWith(0, before.doc.content.size, doc('前面多几个字', '>## 甲', '一', '## 乙', '二').content).setMeta('y-sync$', {});
	assert.deepEqual(movedHeadings(others, before.doc, [at]), [posOf(others.doc, '甲')]);
	assert.deepEqual(movedHeadings(before.tr.delete(at, at + 3), before.doc, [at]), []);
});
