import assert from 'node:assert/strict';
import test from 'node:test';

import { Fragment, Schema, Slice } from 'prosemirror-model';

import { blocksAsLine, closeWholeEnds, unwrapLoneColumn } from '../clipboard/fit.ts';
import { codeOfCopied, readCopied } from '../clipboard/copied.ts';

// The rules a paste is fitted by (clipboard/fit.ts) and the RetainNote's own kind on the clipboard (clipboard/copied.ts).

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		text: { group: 'inline' },
		paragraph: { content: 'inline*', group: 'block' },
		heading: { content: 'inline*', group: 'block', attrs: { level: { default: 1 } } },
		code_block: { content: 'text*', group: 'block', code: true, marks: '', attrs: { language: { default: '' }, fence: { default: '```' } } },
		hardbreak: { group: 'inline', inline: true },
		math_inline: { group: 'inline', inline: true, atom: true, attrs: { value: { default: '' } } },
		columns: { content: 'column+', group: 'block' },
		column: { content: 'block+', isolating: true },
	},
	marks: { inlineCode: {} },
});
const { doc, paragraph: p, heading, code_block: code, columns, column } = schema.nodes as Record<string, NonNullable<Schema['nodes'][string]>>;
const words = (text: string) => schema.text(text);

test('in a line: a paragraph its words, code as code, a formula block a formula, one under another', () => {
	const line = blocksAsLine(
		Fragment.from([
			code!.create({ language: 'smiles' }, words('CCO')),
			code!.create({ language: 'LaTeX', fence: '$$' }, words('E=mc^2')),
			p!.create(null, words('第一段')),
			heading!.create(null, words('标题')),
		]),
		schema,
	);
	const parts: string[] = [];
	line.forEach((node) => parts.push(node.type.name === 'text' ? `${node.text}${node.marks.length ? '`' : ''}` : node.type.name === 'math_inline' ? `$${node.attrs.value}$` : `<${node.type.name}>`));
	assert.deepEqual(parts, ['CCO`', '<hardbreak>', '$E=mc^2$', '<hardbreak>', '第一段', '<hardbreak>', '标题']);
});

test('only paragraphs run into the line they are pasted into: code or a heading at an end is closed there', () => {
	const open = new Slice(Fragment.from([code!.create(null, words('print(1)')), p!.create(null, words('说明')), heading!.create(null, words('尾'))]), 1, 1);
	const closed = closeWholeEnds(open);
	assert.equal(closed.openStart, 0);
	assert.equal(closed.openEnd, 0);
	// Paragraphs at both ends: open as they came.
	const text = new Slice(Fragment.from([p!.create(null, words('甲')), p!.create(null, words('乙'))]), 1, 1);
	assert.equal(closeWholeEnds(text), text);
	// One block alone (words from inside a heading): left open.
	const alone = new Slice(Fragment.from(heading!.create(null, words('标题'))), 1, 1);
	assert.equal(closeWholeEnds(alone), alone);
});

test('columns of one column pasted are its blocks', () => {
	const lone = new Slice(Fragment.from(columns!.create(null, column!.create(null, p!.create(null, words('左栏'))))), 3, 3);
	const blocks = unwrapLoneColumn(lone);
	assert.equal(blocks.content.childCount, 1);
	assert.equal(blocks.content.firstChild!.type.name, 'paragraph');
	assert.equal(blocks.openStart, 1);
	void doc;
});

test('the RetainNote’s own kind is read from its type, else from the HTML it is in', () => {
	const copied = { v: 1, from: 'page', markdown: '## 标题', files: ['assets/a.pdf'] };
	const typed = { getData: (type: string) => (type === 'application/x-retainnote-blocks+json' ? JSON.stringify(copied) : '') };
	assert.deepEqual(readCopied(typed), { from: 'page', markdown: '## 标题', files: ['assets/a.pdf'] });
	const html = `<div data-retainnote-blocks="${encodeURIComponent(JSON.stringify(copied))}"><h2>标题</h2></div>`;
	assert.deepEqual(readCopied({ getData: (type: string) => (type === 'text/html' ? html : '') }), { from: 'page', markdown: '## 标题', files: ['assets/a.pdf'] });
	assert.equal(readCopied({ getData: (type: string) => (type === 'text/html' ? '<p>别处的</p>' : '') }), null);
});

test('one block of code or one formula copied is its code, its TeX (pasted into code or a formula’s source)', () => {
	assert.equal(codeOfCopied({ from: null, markdown: '```python\nprint(1)\nx = 2\n```\n' }), 'print(1)\nx = 2');
	assert.equal(codeOfCopied({ from: null, markdown: '$$\n\\frac{p}{q}\n$$\n' }), '\\frac{p}{q}');
	assert.equal(codeOfCopied({ from: null, markdown: '```smiles\nCCO\n```\n\n后面一段' }), null);
	assert.equal(codeOfCopied({ from: null, markdown: '## 标题' }), null);
	// A formula in a line, copied (an AI's answer's button): its TeX too.
	assert.equal(codeOfCopied({ from: null, markdown: '$a+b$' }), 'a+b');
});
