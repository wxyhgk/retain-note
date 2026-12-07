import assert from 'node:assert/strict';
import test from 'node:test';

import { ansiRuns, fileDiff, stripAnsi } from '../src/retainnote/ai/panel/tool-output.ts';
import { pairedWords, wordChange, words, type WordSpan } from '../src/retainnote/ai/panel/word-diff.ts';

/** The words marked changed in a line's spans. */
const marked = (spans: WordSpan[] | null | undefined) => (spans ?? []).filter((span) => span.changed).map((span) => span.text);
const whole = (spans: WordSpan[] | null | undefined) => (spans ?? []).map((span) => span.text).join('');

test('a line’s words: Chinese split into its words, not a sentence at a time; spaces and marks tokens of their own', () => {
	assert.deepEqual(words('把能量写成密度'), ['把', '能量', '写成', '密度']);
	assert.deepEqual(words('see **bold** here'), ['see', ' ', '*', '*', 'bold', '*', '*', ' ', 'here']);
	assert.equal(words('混合 mixed 文字。').join(''), '混合 mixed 文字。');
});

test('one word changed in a paragraph: only it marked, on both sides; the lines given back whole', () => {
	const before = '密度泛函理论用电子密度代替多电子波函数，把能量写成密度的泛函。';
	const after = '密度泛函理论用电子密度代替多电子波函数，把总能写成密度的泛函。';
	const change = wordChange(before, after)!;
	assert.deepEqual(marked(change.before), ['能量']);
	assert.deepEqual(marked(change.after), ['总能']);
	assert.equal(whole(change.before), before);
	assert.equal(whole(change.after), after);
	const english = wordChange('The quick brown fox jumps over the dog.', 'The quick red fox jumps over the lazy dog.')!;
	assert.deepEqual(marked(english.before), ['brown']);
	assert.deepEqual(marked(english.after), ['red', 'lazy ']);
	assert.equal(whole(english.after), 'The quick red fox jumps over the lazy dog.');
});

test('two words with only a space between them changed: one mark, not two with a gap', () => {
	const change = wordChange('alpha beta gamma delta epsilon zeta', 'alpha BETA GAMMA delta epsilon zeta')!;
	assert.deepEqual(marked(change.after), ['BETA GAMMA']);
});

test('lines too little alike, or too long, are not marked word by word', () => {
	assert.equal(wordChange('今天天气很好，我们去公园散步吧。', '量子化学计算需要选择合适的基组。'), null);
	assert.equal(wordChange('x'.repeat(3000), 'y'.repeat(3000)), null);
});

test('lines paired in a change: in order, a paragraph written in between left whole, kept lines not looked into', () => {
	const before = ['# 标题', '第一段说的是能量。', '第二段说的是密度。', '结尾'].join('\n');
	const after = ['# 标题', '第一段说的是总能。', '完全新写的一段话，和别的都不一样！', '第二段说的是电子密度。', '结尾'].join('\n');
	const lines = fileDiff(before, after, 3).hunks.flatMap((hunk) => hunk.lines);
	const pairs = pairedWords(lines);
	const of = (text: string) => pairs[lines.findIndex((line) => line.text === text && line.kind !== 'same')];
	assert.deepEqual(marked(of('第一段说的是能量。')), ['能量']);
	assert.deepEqual(marked(of('第一段说的是总能。')), ['总能']);
	assert.equal(of('完全新写的一段话，和别的都不一样！'), null);
	assert.deepEqual(marked(of('第二段说的是电子密度。')), ['电子']);
	assert.equal(pairs[lines.findIndex((line) => line.text === '# 标题')], null);
});

test('a change of thousands of long lines stays quick: the pairs tried, and the time, capped', () => {
	const many = (seed: string) => Array.from({ length: 5000 }, (_, at) => `${seed} ${at} ${'词语 '.repeat(100)}`).join('\n');
	const lines = fileDiff(many('甲'), many('乙'), 1).hunks.flatMap((hunk) => hunk.lines);
	const started = Date.now();
	const pairs = pairedWords(lines, { tries: 50 });
	assert.ok(Date.now() - started < 1000);
	assert.ok(pairs.filter(Boolean).length <= 100);
	assert.ok(pairs.some(Boolean));
});

test('what a command printed in runs of colour: the six colours, bold and dim apart, reset; joined, the plain text', () => {
	const esc = String.fromCharCode(27);
	const text = `${esc}[1m${esc}[32m✓ passed${esc}[39m${esc}[22m 3 ${esc}[31mfailed${esc}[0m ${esc}[2mskipped${esc}[0m ${esc}[38;5;12mblue${esc}[0m ${esc}[38;2;1;2;3mrgb${esc}[0m ${esc}[90mgray${esc}[m end`;
	const runs = ansiRuns(text);
	assert.deepEqual(runs, [
		{ text: '✓ passed', bold: true, colour: 'green' },
		{ text: ' 3 ' },
		{ text: 'failed', colour: 'red' },
		{ text: ' ' },
		{ text: 'skipped', dim: true },
		{ text: ' ' },
		{ text: 'blue', colour: 'blue' },
		{ text: ' rgb ' },
		{ text: 'gray', dim: true },
		{ text: ' end' },
	]);
	assert.equal(runs.map((run) => run.text).join(''), stripAnsi(text));
	// Black and white, backgrounds, cursor moves and links: plain.
	assert.deepEqual(ansiRuns(`${esc}[30;47mink${esc}[0m${esc}[2K${esc}]8;;https://a.b${String.fromCharCode(7)}link${esc}]8;;${String.fromCharCode(7)}`), [{ text: 'inklink' }]);
	assert.deepEqual(ansiRuns('no codes'), [{ text: 'no codes' }]);
	assert.deepEqual(ansiRuns(''), []);
});
