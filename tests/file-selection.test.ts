import assert from 'node:assert/strict';
import test from 'node:test';
import { Text } from '@codemirror/state';

import { fileSelection, PASSAGE_LIMIT } from '../src/retainnote/files/file-selection.ts';

test('a quote contains only the selection, trims boundary newlines and leaves no empty last line in its reference', () => {
	const doc = Text.of(['before', 'a = 1', 'b = 2', 'after']);
	const quote = fileSelection('assets/demo.py', doc, { from: doc.line(1).to, to: doc.line(4).from }, false);
	assert.match(quote!, /assets\/demo\.py#L2-L3/u);
	assert.match(quote!, /\na = 1\nb = 2\n/u);
	assert.doesNotMatch(quote!, /before|after/u);
	assert.equal(fileSelection('x', doc, { from: 6, to: 7 }, false), null);
});

test('a partial line of an unsaved script is labelled and fenced safely', () => {
	const doc = Text.of(['outside```inside```outside']);
	const quote = fileSelection('demo.py', doc, { from: 7, to: doc.length - 7 }, true);
	assert.match(quote!, /未保存.*demo\.py#L1`\n````\n```inside```\n````$/u);
});

test('a long selection keeps both ends and a bounded list of declarations, dropping the middle', () => {
	const doc = Text.of(['first', 'x'.repeat(PASSAGE_LIMIT), 'def check():', 'secret', 'y'.repeat(PASSAGE_LIMIT), 'last']);
	const quote = fileSelection('demo.py', doc, { from: 0, to: doc.length }, false)!;
	assert.ok(quote.length < PASSAGE_LIMIT);
	assert.match(quote, /first.*已省略.*check.*last/su);
	assert.doesNotMatch(quote, /secret/u);
});
