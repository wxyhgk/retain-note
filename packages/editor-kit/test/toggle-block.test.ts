import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';

import { applyBlockEdit, planBlockEdit, planTurn } from '../blocks/block-actions.ts';
import { moveBlocks } from '../blocks/block-keys.ts';
import { BlockRangeSelection, selectableBlock } from '../blocks/block-range.ts';
import { indentLine, outdentLine } from '../blocks/line-nesting.ts';
import '../blocks/callout-block.ts';
import { besideTitle, enterInTitle, movedFolds, shapeToggles, unwrapAtStart } from '../blocks/toggle-block.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		heading: { content: 'inline*', group: 'block', attrs: { level: { default: 1 } } },
		blockquote: { content: 'block+', group: 'block' },
		callout: { content: 'block+', group: 'block', attrs: { kind: { default: 'note' } } },
		toggle: { content: '(block | toggle_title)+', group: 'block', attrs: { summary: { default: '' }, open: { default: false }, titled: { default: true }, head: { default: '' } } },
		toggle_title: { content: 'text*' },
	},
	marks: { strong: {} },
});

const p = (words: string) => schema.nodes.paragraph.create(null, words ? schema.text(words) : null);
const bold = (words: string) => schema.text(words, [schema.marks.strong.create()]);
const title = (...parts: Array<string | ProseNode>) => schema.nodes.toggle_title.create(null, parts.filter(Boolean).map((part) => (typeof part === 'string' ? schema.text(part) : part)));
const toggle = (...children: ProseNode[]) => schema.nodes.toggle.create(null, children);
const doc = (...blocks: ProseNode[]) => schema.nodes.doc.create(null, blocks);

/** The state with the caret `offset` into the line whose words are `words`. */
function caretIn(document: ProseNode, words: string, offset = 0): EditorState {
	let at = -1;
	document.descendants((node, pos) => {
		if (at < 0 && node.isTextblock && node.textContent === words) at = pos + 1;
	});
	assert.ok(at >= 0, words);
	return EditorState.create({ doc: document, selection: TextSelection.create(document, at + offset) });
}

function run(command: (state: EditorState, dispatch: (tr: Transaction) => void) => boolean, state: EditorState): { doc: ProseNode; line: string; at: number } | null {
	let made: Transaction | null = null;
	if (!command(state, (tr) => (made = tr)) || !made) return null;
	const { selection } = made as Transaction;
	return { doc: (made as Transaction).doc, line: selection.$from.parent.textContent, at: selection.$from.parentOffset };
}

const same = (made: ProseNode | undefined, wanted: ProseNode) => assert.equal(String(made), String(wanted));

test('a toggle is put right: its title first and one, a line to write on, an old document’s title made a line, no words lost', () => {
	const shaped = (made: ProseNode) => shapeToggles(EditorState.create({ doc: doc(made) }).tr, 0, made.nodeSize).doc;
	same(shaped(toggle(p('甲'))), doc(toggle(title(), p('甲'))));
	same(shaped(toggle(title('题'))), doc(toggle(title('题'), p(''))));
	same(shaped(toggle(p('甲'), title('题'), p('乙'))), doc(toggle(title('题'), p('甲'), p('乙'))));
	same(shaped(toggle(title('题'), title('题'), title('另一个'), title(), p('乙'))), doc(toggle(title('题'), p('另一个'), p('乙'))));
	same(shaped(toggle(title(), title('题'), p('乙'))), doc(toggle(title('题'), p('乙'))));
	const old = shaped(schema.nodes.toggle.create({ summary: '老标题', open: true }, [p('甲')]));
	same(old, doc(toggle(title('老标题'), p('甲'))));
	assert.deepEqual([old.child(0).attrs.summary, old.child(0).attrs.open], ['', true]);
	// One in another.
	same(shaped(toggle(toggle(p('里')))), doc(toggle(title(), toggle(title(), p('里')))));
	const right = doc(toggle(title('题'), p('甲')));
	assert.equal(shapeToggles(EditorState.create({ doc: right }).tr, 0, right.content.size).docChanged, false);
});

test('↩ in a title takes what follows, with its formats, to the first line under it', () => {
	const made = run(enterInTitle, caretIn(doc(toggle(title('推导', bold('过程')), p('甲'))), '推导过程', 1));
	same(made?.doc, doc(toggle(title('推'), schema.nodes.paragraph.create(null, [schema.text('导'), bold('过程')]), p('甲'))));
	assert.deepEqual([made?.line, made?.at], ['导过程', 0]);
	same(run(enterInTitle, caretIn(doc(toggle(title('题'), p(''))), '题', 1))?.doc, doc(toggle(title('题'), p(''))));
	same(run(enterInTitle, caretIn(doc(toggle(title(), p(''))), ''))?.doc, doc(p('')));
	assert.equal(run(enterInTitle, caretIn(doc(p('甲')), '甲')), null);
});

test('⌫ at a title’s start makes it a line with its formats, what it held after it', () => {
	const made = run(unwrapAtStart, caretIn(doc(toggle(title('推导', bold('过程')), p('甲'))), '推导过程'));
	same(made?.doc, doc(schema.nodes.paragraph.create(null, [schema.text('推导'), bold('过程')]), p('甲')));
	assert.equal(run(unwrapAtStart, caretIn(doc(toggle(title('题'), p('甲'))), '题', 1)), null);
});

test('⌫ at the first line under a title, and ⌦ before a toggle, go to the title; the toggle stays', () => {
	const whole = doc(toggle(title('题'), p('甲'), p('乙')));
	const up = run((state, dispatch) => besideTitle(state, true, dispatch), caretIn(whole, '甲'));
	same(up?.doc, whole);
	assert.deepEqual([up?.line, up?.at], ['题', 1]);
	const gone = run((state, dispatch) => besideTitle(state, true, dispatch), caretIn(doc(toggle(title('题'), p(''), p('乙'))), ''));
	same(gone?.doc, doc(toggle(title('题'), p('乙'))));
	const on = run((state, dispatch) => besideTitle(state, false, dispatch), caretIn(doc(p('前'), toggle(title('题'), p('甲'))), '前', 1));
	assert.deepEqual([on?.line, on?.at], ['题', 0]);
});

test('turned into another kind, a toggle’s title is a line first, not lost; an empty one leaves none', () => {
	const document = doc(toggle(title('题', bold('粗')), p('甲')));
	const turn = (kind: string, from = document) => applyBlockEdit(from, planBlockEdit(from, 0, { type: 'turn', kind })!);
	const line = schema.nodes.paragraph.create(null, [schema.text('题'), bold('粗')]);
	same(turn('paragraph'), doc(line, p('甲')));
	same(turn('callout'), doc(schema.nodes.callout.create(null, [line, p('甲')])));
	same(turn('quote', doc(toggle(title(), p('甲')))), doc(schema.nodes.blockquote.create(null, [p('甲')])));
	const together = planTurn(document, 0, document.content.size, 'callout');
	same(applyBlockEdit(document, together!), doc(schema.nodes.callout.create(null, [line, p('甲')])));
	// Asked for of the title itself: of its toggle.
	assert.deepEqual([planBlockEdit(document, 1, { type: 'delete' })?.from, planBlockEdit(document, 1, { type: 'duplicate' })?.nodes[0]?.type.name], [0, 'toggle']);
});

test('a title is no block of its own: selected, moved, taken in and out, it is its toggle', () => {
	const document = doc(schema.nodes.blockquote.create(null, [p('引')]), toggle(title('题'), p('甲'), p('乙')));
	const at = document.child(0).nodeSize;
	assert.equal(selectableBlock(document, at + 1)?.pos, at);
	assert.equal(selectableBlock(document, at + 2)?.pos, at);
	// Its first block moved up goes out over it, not over the title.
	const first = at + 1 + document.child(1).child(0).nodeSize;
	const selected = EditorState.create({ doc: document, selection: BlockRangeSelection.tryCreate(document, first, first)! });
	same(run((state, dispatch) => moveBlocks(state, -1, dispatch), selected)?.doc, doc(document.child(0), p('甲'), toggle(title('题'), p('乙'))));
	const nested = doc(schema.nodes.blockquote.create(null, [p('引'), toggle(title('题'), p('甲'), p('乙'))]));
	const inside = run(indentLine, caretIn(document, '题', 1));
	same(inside?.doc, nested);
	assert.deepEqual([inside?.line, inside?.at], ['题', 1]);
	same(run(outdentLine, caretIn(nested, '题', 1))?.doc, document);
});

test('a folded toggle is folded still after what is written round it and in it, moved, or in a document another window changed', () => {
	const document = doc(p('前'), toggle(title('一'), p('甲')), toggle(title('二'), p('乙')));
	const [one, two] = [3, 3 + document.child(1).nodeSize];
	const state = EditorState.create({ doc: document });
	const after = (tr: Transaction, folded = [one, two]) => movedFolds(tr, document, folded).map((pos) => tr.doc.nodeAt(pos)!.child(0).textContent);
	assert.deepEqual(after(state.tr.insertText('写', 1)), ['一', '二']);
	assert.deepEqual(after(state.tr.setNodeMarkup(one, undefined, { open: true })), ['一', '二']);
	// Taken out: the one after it is not taken for it.
	assert.deepEqual(after(state.tr.delete(one, two), [one]), []);
	assert.deepEqual(after(state.tr.delete(one, two).insert(0, document.child(1)), [one]), ['一']);
	const anew = doc(p('前面'), toggle(title('一'), p('甲写')), toggle(title('二'), p('乙')));
	assert.deepEqual(after(state.tr.replaceWith(0, document.content.size, anew.content).setMeta('y-sync$', {}), [two]), ['二']);
	const inside = doc(p('前'), toggle(title('一'), p('甲写')), toggle(title('二'), p('乙')));
	assert.deepEqual(after(state.tr.replaceWith(0, document.content.size, inside.content).setMeta('y-sync$', {})), ['一', '二']);
});
