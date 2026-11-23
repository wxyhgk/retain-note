import assert from 'node:assert/strict';
import test from 'node:test';

import { citationsIn, citationsInText, describeLines, linesLabel, slugOfPath, withoutCitations } from '../src/studio/ai/note-citations.ts';

const refs = (text: string) => citationsIn(text).map((citation) => citation.refs.map(({ slug, from, to }) => `${slug}:${from}-${to}`).join(' '));

test('a citation after a claim: a range, one line, punctuation after it, several in a sentence', () => {
	assert.deepEqual(refs('HF 是平均场近似 [hartree-fock#L12-L18]。'), ['hartree-fock:12-18']);
	assert.deepEqual(refs('见 [hf#L7]，以及 [scf-notes#L3-L4]；还有[hf#L20–L22].'), ['hf:7-7', 'scf-notes:3-4', 'hf:20-22']);
	// Written backwards, without the second L, with spaces, an en dash.
	assert.deepEqual(refs('[hf#L18-L12] [hf#L3-5] [hf#L3 – L5]'), ['hf:12-18', 'hf:3-5', 'hf:3-5']);
	// Two side by side, and several in one pair of brackets.
	assert.deepEqual(refs('[hf#L1][hf#L2] [hf#L1, scf#L9-L10；dft#L4]'), ['hf:1-1', 'hf:2-2', 'hf:1-1 scf:9-10 dft:4-4']);
	// Where it is, as written.
	const [found] = citationsIn('结论 [hf#L3]。');
	assert.equal(found?.source, '[hf#L3]');
	assert.equal(found?.start, 3);
});

test('a path to the article’s file is the article; a path to another file is no article', () => {
	assert.deepEqual(refs('[hf/index.md#L3] [blog/hf/index.md#L4] [./hf#L5]'), ['hf:3-3', 'hf:4-4', 'hf:5-5']);
	assert.equal(slugOfPath('apps/units/app.json'), null);
	assert.deepEqual(refs('[apps/units/app.json#L3]'), ['null:3-3']);
	assert.equal(slugOfPath('Hartree_Fock'), null);
});

test('not citations: links, footnotes, words in brackets, code, formulas written apart', () => {
	assert.deepEqual(refs('[这一段](hf#L3) [^hf#L3] [见 hf#L3 那里] [hf#3] [hf#Lx] [@doi]'), []);
	assert.deepEqual(refs('`[hf#L3]` 和 ``a [hf#L4] b``'), []);
	assert.deepEqual(refs('```text\n[hf#L3]\n```\n\n~~~\n[hf#L4]\n~~~\n\n$$\n[hf#L5]\n$$\n\n之后 [hf#L6]'), ['hf:6-6']);
	// In words alone (a text node drawn: no code in it), the same.
	assert.equal(citationsInText('a [hf#L3] b').length, 1);
});

test('an answer without its citations: what its 要点 and what to remember read', () => {
	assert.equal(withoutCitations('HF 是平均场近似 [hf#L12-L18]。收敛用 DIIS [scf#L3]，见 `[hf#L1]`。'), 'HF 是平均场近似。收敛用 DIIS，见 `[hf#L1]`。');
	assert.equal(withoutCitations('没有出处。'), '没有出处。');
});

test('a chip’s lines', () => {
	assert.equal(linesLabel(12, 18), 'L12–18');
	assert.equal(linesLabel(12, 12), 'L12');
});

const ARTICLE = [
	'---',
	"title: '方法'",
	'---',
	'',
	'# 方法',
	'',
	'开头一段。',
	'',
	'## 自洽场',
	'',
	'迭代到收敛。',
	'',
	'$$',
	'E = \\sum_i \\epsilon_i',
	'$$',
	'',
	'```python',
	'# 不是标题',
	'print(1)',
	'```',
	'',
	'最后。',
	'',
].join('\n');

test('lines described: the heading they are under (not one in code), widened to a formula or code block they cut', () => {
	assert.deepEqual(describeLines(ARTICLE, 11), { total: 22, from: 11, to: 11, section: '自洽场', text: '迭代到收敛。', shown: '迭代到收敛。' });
	// Inside the formula: the whole formula shown.
	const inside = describeLines(ARTICLE, 14);
	assert.equal(inside?.text, 'E = \\sum_i \\epsilon_i');
	assert.equal(inside?.shown, '$$\nE = \\sum_i \\epsilon_i\n$$');
	// A comment in the code is no heading.
	assert.equal(describeLines(ARTICLE, 22)?.section, '自洽场');
	assert.equal(describeLines(ARTICLE, 19, 22)?.shown.split('\n')[0], '```python');
	// Its properties: no section; past its end, nothing; an end past its end, to the end.
	assert.equal(describeLines(ARTICLE, 2)?.section, '');
	assert.equal(describeLines(ARTICLE, 23), null);
	assert.equal(describeLines(ARTICLE, 0), null);
	assert.equal(describeLines(ARTICLE, 21, 99)?.to, 22);
});
