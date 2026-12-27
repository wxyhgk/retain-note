import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';

import { duplicateBlocks, moveBlocks } from '../blocks/block-keys.ts';
import { BlockRangeSelection } from '../blocks/block-range.ts';
import { registerContainer } from '../blocks/containers.ts';
import { joinNewNeighbours } from '../blocks/join-lists.ts';

registerContainer({ name: 'toggle', holds: 'stack' });

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		toggle: { content: 'block+', group: 'block' },
		list_item: { content: 'paragraph block*' },
		bullet_list: { content: 'list_item+', group: 'block', attrs: { bullet: { default: '' } } },
		ordered_list: { content: 'list_item+', group: 'block', attrs: { order: { default: 1 } } },
	},
});
const { nodes } = schema;
const p = (text: string) => nodes.paragraph.create(null, text ? schema.text(text) : null);
const li = (text: string, ...under: ProseNode[]) => nodes.list_item.create(null, [p(text), ...under]);
const ul = (...items: (string | ProseNode)[]) => nodes.bullet_list.create(null, items.map((item) => (typeof item === 'string' ? li(item) : item)));
const ol = (...items: string[]) => nodes.ordered_list.create(null, items.map((item) => li(item)));
const toggle = (...blocks: ProseNode[]) => nodes.toggle.create(null, blocks);

/** The document in short: `p(a) ul(b c)`. */
const short = (node: ProseNode): string => {
	if (node.type.name === 'paragraph') return node.textContent || '_';
	const inner: string[] = [];
	node.forEach((child) => inner.push(short(child)));
	const name = { doc: '', bullet_list: 'ul', ordered_list: 'ol', list_item: '', toggle: 'toggle' }[node.type.name]!;
	if (node.type.name === 'list_item') return inner.length === 1 ? inner[0]! : `[${inner.join(' ')}]`;
	return name ? `${name}(${inner.join(' ')})` : inner.join(' ');
};

function at(blocks: ProseNode[], text: string, whole = false): EditorState {
	const doc = nodes.doc.create(null, blocks);
	let pos = -1;
	doc.descendants((node, here) => {
		if (pos < 0 && node.type.name === 'paragraph' && node.textContent === text) pos = here + 1;
	});
	const selection = whole ? BlockRangeSelection.tryCreate(doc, pos, pos)! : TextSelection.create(doc, pos);
	return EditorState.create({ doc, selection, plugins: [new Plugin({ appendTransaction: joinNewNeighbours })] });
}
const done = (state: EditorState, command: (state: EditorState, dispatch: (tr: Transaction) => void) => boolean) => {
	let next = state;
	assert.equal(command(state, (tr) => (next = state.applyTransaction(tr).state)), true);
	next.doc.check();
	return next;
};
const up = (state: EditorState, dispatch: (tr: Transaction) => void) => moveBlocks(state, -1, dispatch);
const down = (state: EditorState, dispatch: (tr: Transaction) => void) => moveBlocks(state, 1, dispatch);

for (const whole of [false, true]) {
	const how = whole ? 'selected' : 'the caret in it';

	test(`an only item copied under itself is in the same list (${how})`, () => {
		assert.equal(short(done(at([p('x'), ul('a')], 'a', whole), duplicateBlocks).doc), 'x ul(a a)');
		assert.equal(short(done(at([ol('a'), p('x')], 'a', whole), duplicateBlocks).doc), 'ol(a a) x');
	});

	test(`a list moved beside another of its kind is one with it, not with another kind (${how})`, () => {
		const joined = done(at([ul('a'), p('x'), ul('b', 'c')], 'a', whole), down);
		assert.equal(short(joined.doc), 'x ul(a b c)');
		assert.equal(short(done(joined, down).doc), 'x ul(b a c)');
		assert.equal(short(done(at([ul('a'), p('x'), ol('b')], 'a', whole), down).doc), 'x ul(a) ol(b)');
	});

	test(`an item at the edge of its list goes out past what is next to it (${how})`, () => {
		assert.equal(short(done(at([p('x'), ul('a', 'b')], 'a', whole), up).doc), 'ul(a) x ul(b)');
		assert.equal(short(done(at([ul('a', 'b'), p('x')], 'b', whole), down).doc), 'ul(a) x ul(b)');
		// And back.
		const out = done(at([p('x'), ul('a', 'b')], 'a', whole), up);
		assert.equal(short(done(out, down).doc), 'x ul(a b)');
	});

	test(`an item under another goes out beside it (${how})`, () => {
		const nested = () => [ul(li('a', ul('b', 'c')), 'd')];
		assert.equal(short(done(at(nested(), 'b', whole), up).doc), 'ul(b [a ul(c)] d)');
		assert.equal(short(done(at(nested(), 'c', whole), down).doc), 'ul([a ul(b)] c d)');
		assert.equal(short(done(at([ul(li('a', ul('b')), 'd')], 'b', whole), down).doc), 'ul(a b d)');
	});
}

test('a block at the edge of a toggle goes out of it; the last one leaves a line to write on', () => {
	const pick = (blocks: ProseNode[], text: string) => {
		const state = at(blocks, text);
		const block = state.selection.$from.before();
		return state.apply(state.tr.setSelection(BlockRangeSelection.tryCreate(state.doc, block, block)!));
	};
	assert.equal(short(done(pick([p('x'), toggle(p('a'), p('b'))], 'a'), up).doc), 'x a toggle(b)');
	assert.equal(short(done(pick([toggle(p('a'), p('b')), p('x')], 'b'), down).doc), 'toggle(a) b x');
	assert.equal(short(done(pick([toggle(p('a')), p('x')], 'a'), down).doc), 'toggle(_) a x');
	assert.equal(short(done(at([p('x'), toggle(ul('a', 'b'))], 'a'), up).doc), 'x ul(a) toggle(ul(b))');
	assert.equal(short(done(at([p('x'), toggle(ul('a'))], 'a'), up).doc), 'x ul(a) toggle(_)');
});

test('the caret stays in the words moved out', () => {
	const moved = done(at([p('x'), ul('a', 'b')], 'b'), up);
	assert.equal(short(done(moved, up).doc), 'ul(b) x ul(a)');
	assert.equal(done(moved, up).selection.$from.parent.textContent, 'b');
});

test('the line between two lists deleted: one list', () => {
	const state = at([ul('a'), p('x'), ul('b')], 'x');
	const { $from } = state.selection;
	assert.equal(short(state.applyTransaction(state.tr.delete($from.before(), $from.after())).state.doc), 'ul(a b)');
});

test('two lists side by side in the file stay two while they are written in; a page read in is as it is', () => {
	const state = at([ul('a'), ul('b')], 'a');
	assert.equal(short(state.applyTransaction(state.tr.insertText('z')).state.doc), 'ul(za) ul(b)');
	const quiet = at([ul('a'), p('x')], 'x');
	const { $from } = quiet.selection;
	assert.equal(short(quiet.applyTransaction(quiet.tr.replaceWith($from.before(), $from.after(), ul('b')).setMeta('addToHistory', false)).state.doc), 'ul(a) ul(b)');
});

test('a list just made that joins one the author wrote takes its mark; two written keep the first’s', () => {
	const marked = (bullet: string, text: string) => nodes.bullet_list.create({ bullet }, [li(text)]);
	const bullet = (first: string, second: string) => {
		const state = at([marked(first, 'a'), p('x'), marked(second, 'b')], 'x');
		const from = marked(first, 'a').nodeSize;
		return state.applyTransaction(state.tr.delete(from, from + p('x').nodeSize)).state.doc.firstChild!;
	};
	assert.equal(short(bullet('', '-')), 'ul(a b)');
	assert.equal(bullet('', '-').attrs.bullet, '-');
	assert.equal(bullet('+', '-').attrs.bullet, '+');
	assert.equal(bullet('', '').attrs.bullet, '');
});
