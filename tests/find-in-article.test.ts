import assert from 'node:assert/strict';
import test from 'node:test';

import { Schema } from 'prosemirror-model';

import { matchesIn } from '../src/retainnote/editor/find-in-article.ts';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		code_block: { content: 'text*', group: 'block', code: true, attrs: { language: { default: '' }, fence: { default: '```' } } },
		math_inline: { group: 'inline', inline: true, atom: true, attrs: { value: { default: '' } } },
	},
	marks: {
		strong: { parseDOM: [{ tag: 'strong' }], toDOM: () => ['strong', 0] },
		code: { code: true, parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
	},
});

test('find crosses ordinary formatting but marks code and formula source read-only', () => {
	const prose = schema.nodes.paragraph.create(null, [schema.text('cross'), schema.text('Match', [schema.marks.strong.create()])]);
	const inlineMath = schema.nodes.math_inline.create({ value: 'InlineFormulaToken' });
	const formula = schema.nodes.code_block.create({ language: 'LaTeX', fence: '$$' }, schema.text('DisplayFormulaToken'));
	const code = schema.nodes.code_block.create({ language: 'text', fence: '```' }, schema.text('CodeToken'));
	const doc = schema.nodes.doc.create(null, [prose, inlineMath, formula, code]);

	assert.deepEqual(matchesIn(doc, 'crossMatch', false), [{ from: 1, to: 11 }]);

	const inlineMatch = matchesIn(doc, 'InlineFormulaToken', false)[0];
	assert.ok(inlineMatch?.readOnly && inlineMatch.node);
	assert.equal(doc.nodeAt(inlineMatch.from)?.type.name, 'math_inline');

	const displayMatch = matchesIn(doc, 'DisplayFormulaToken', false)[0];
	assert.ok(displayMatch?.readOnly && displayMatch.node);
	assert.equal(doc.nodeAt(displayMatch.from)?.attrs.language, 'LaTeX');

	const codeMatch = matchesIn(doc, 'CodeToken', false)[0];
	assert.ok(codeMatch?.readOnly && codeMatch.node);
	assert.equal(doc.nodeAt(codeMatch.from)?.attrs.language, 'text');
});
