import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema, type Node as ProseNode } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';

import { blockActionItems } from '../blocks/block-actions.ts';
import { enterInsideHolder, holdsNoProse, liftOutAtStart } from '../blocks/block-edges.ts';
import { containerBlock, registerContainer } from '../blocks/containers.ts';
import '../blocks/callout-block.ts';
import '../blocks/toggle-block.ts';
import '../blocks/columns-block.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		blockquote: { content: 'block+', group: 'block' },
		callout: { content: 'block+', group: 'block', attrs: { kind: { default: 'note' } } },
		toggle: { content: 'block+', group: 'block', attrs: { summary: { default: '' }, open: { default: false } } },
		columns: { content: 'column{2,}', group: 'block' },
		column: { content: 'block+' },
		// A plugin's block that holds blocks, as a callout does, once it registers so.
		aside: { content: 'block+', group: 'block' },
	},
	marks: {},
});

const p = (text: string) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null);
const doc = (...blocks: ProseNode[]) => schema.nodes.doc.create(null, blocks);

/** The state with the caret at the start of the first block whose text is `text` (the first empty one for ''). */
function caretIn(document: ProseNode, text: string): EditorState {
	let at = -1;
	document.descendants((node, pos) => {
		if (at < 0 && node.isTextblock && node.textContent === text) at = pos + 1;
	});
	assert.ok(at >= 0, text);
	return EditorState.create({ doc: document, selection: TextSelection.create(document, at) });
}

function run(command: (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean, state: EditorState): ProseNode | null {
	let after: ProseNode | null = null;
	return command(state, (tr) => (after = tr.doc)) ? after : null;
}

test('callouts, toggles and columns register themselves as containers', () => {
	assert.deepEqual(
		['callout', 'toggle', 'columns', 'column'].map((name) => containerBlock(name)?.holds),
		['stack', 'stack', 'side-by-side', 'stack'],
	);
	// 转换成 offers the wrapping ones and the parting one (columns) after Markdown's kinds, in the order they were registered.
	const turns = blockActionItems(p('a')).filter((item) => item.section === '转换成').map((item) => item.id); // i18n-ignore: group key
	assert.deepEqual(turns.slice(-3), ['turn-callout', 'turn-toggle', 'turn-columns']);
	assert.equal(turns.includes('turn-column'), false);
});

test('the keys at the edges of blocks ask the registered containers', () => {
	// Columns are a layout, not text: ⌫ after them selects nothing of them.
	assert.equal(holdsNoProse(schema.nodes.columns.create(null, [schema.nodes.column.create(null, p('a')), schema.nodes.column.create(null, p('b'))])), true);
	assert.equal(holdsNoProse(schema.nodes.callout.create(null, p('a'))), false);

	// ⌫ at the start of a callout's first line takes it out; a toggle's stays (it is not one that lifts).
	const lifted = run(liftOutAtStart, caretIn(doc(schema.nodes.callout.create(null, [p('一'), p('二')])), '一'));
	assert.deepEqual(lifted?.content.content.map((node) => node.type.name), ['paragraph', 'callout']);
	assert.equal(run(liftOutAtStart, caretIn(doc(schema.nodes.toggle.create(null, [p('一'), p('二')])), '一')), null);

	// ↩ on an empty line in the middle of a toggle: a new line, the toggle whole.
	const kept = run(enterInsideHolder, caretIn(doc(schema.nodes.toggle.create(null, [p('一'), p(''), p('二')])), ''));
	assert.equal(kept?.childCount, 1);
	assert.equal(kept?.firstChild?.childCount, 4);

	// A block a plugin registers is taken as these are.
	const aside = doc(schema.nodes.aside.create(null, [p('一'), p('二')]));
	assert.equal(run(liftOutAtStart, caretIn(aside, '一')), null);
	registerContainer({ name: 'aside', holds: 'stack', liftsAtStart: true });
	assert.deepEqual(run(liftOutAtStart, caretIn(aside, '一'))?.content.content.map((node) => node.type.name), ['paragraph', 'aside']);
});
