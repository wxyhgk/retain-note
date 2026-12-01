import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cutAnswer, render, ruleLadder } from '../src/retainnote/ai/answer-fold.ts';
import { clean, foldPrompt, hashText, modelLadder, parseFold, unitsAsked } from '../src/retainnote/ai/answer-fold-model.ts';

/**
 * An answer folded by a second model (answer-fold-model.ts, after TextFold's ladder.py prompt_for, assemble, clean): what
 * it is asked, what it says checked, the ladder made of it.
 */

const ANSWER = [
	'当然可以！以下是解释：',
	'HF 方法把多电子波函数近似成一个行列式。每个电子只感受平均场。所以问题化成单电子方程。',
	'- **SCF 迭代**：轨道和平均场互相依赖。要一直迭代到自洽。\n- **基组**：基组越大越接近 HF 极限。',
	'```python\nprint(1)\n```',
	'希望对你有帮助。',
].join('\n\n');

test('what is asked: the units that fold (not the pleasantries, not code), each sentence numbered; Chinese budgets in characters', () => {
	const cut = cutAnswer(ANSWER);
	assert.deepEqual(unitsAsked(cut).map((unit) => unit.id), [1, 2, 3]);
	const prompt = foldPrompt(cut)!;
	assert.deepEqual(prompt.asked, [1, 2, 3]);
	assert.ok(prompt.content.includes('[U0] paragraph\n  0: HF 方法把多电子波函数近似成一个行列式。\n  1: 每个电子只感受平均场。\n  2: 所以问题化成单电子方程。'));
	assert.ok(prompt.content.includes('[U1] list item\n  0: **SCF 迭代**：轨道和平均场互相依赖。'));
	assert.ok(!prompt.content.includes('print(1)') && !prompt.content.includes('当然可以'));
	assert.ok(prompt.content.includes('at most 40 characters') && prompt.content.includes('at most 8 characters'));
	assert.ok(prompt.system.includes('do not open it with 该, 此, 其, 上述'));
	// An English answer: words, and none of the Chinese rules.
	const english = foldPrompt(cutAnswer('The loop builds the Fock matrix. It stops when the energy settles.'))!;
	assert.ok(english.content.includes('at most 14 words'));
	assert.ok(!english.system.includes('上述'));
});

test('what it says, checked: matched to the units by U-number, evidence only of sentences there are, a unit without a takeaway left to the rules', () => {
	const cut = cutAnswer(ANSWER);
	const { asked } = foldPrompt(cut)!;
	const reply = `好的，结果如下：\n\`\`\`json\n${JSON.stringify({
		answer: { takeaway: 'HF 是平均场近似，靠 SCF 迭代求解。' },
		units: [
			{ id: 'U1', takeaway: 'SCF 要迭代到轨道和平均场自洽——不能一步算出', topic: 'SCF', reason: '两者互相依赖', evidence: [1, 1, 7, -1] },
			{ id: 'U0', takeaway: 'HF 把波函数近似成一个行列式。', topic: '行列式', reason: '每个电子只感受平均场', evidence: [2, 0] },
			{ id: 'U2', takeaway: '', topic: '', reason: '', evidence: [0] },
			'not an object',
		],
	})}\n\`\`\``;
	const said = parseFold(reply, cut, asked)!;
	assert.equal(said.takeaway, 'HF 是平均场近似，靠 SCF 迭代求解');
	assert.deepEqual(said.units, [
		{ id: 2, takeaway: 'SCF 要迭代到轨道和平均场自洽，不能一步算出', topic: 'SCF', reason: '两者互相依赖', evidence: [1] },
		{ id: 1, takeaway: 'HF 把波函数近似成一个行列式', topic: '行列式', reason: '每个电子只感受平均场', evidence: [0, 2] },
	]);
	assert.equal(parseFold('我不知道', cut, asked), null);
	assert.equal(parseFold('{"units": []}', cut, asked), null);
	assert.equal(clean('  A — B. '), 'A, B');
});

test('the ladder from it: 关键句 the sentences it picked, as written; 简述 its takeaway and reason; 要点 its takeaway; 一句话 the answer’s; the rest by the rules', () => {
	const cut = cutAnswer(ANSWER);
	const said = parseFold(JSON.stringify({ answer: { takeaway: 'HF 是平均场近似，靠 SCF 迭代求解' }, units: [{ id: 'U0', takeaway: 'HF 把波函数近似成一个行列式', topic: '行列式', reason: '每个电子只感受平均场', evidence: [0, 2] }] }), cut, foldPrompt(cut)!.asked)!;
	const ladder = modelLadder(cut, { model: 'fake-flash', ...said });
	assert.equal(ladder.source, 'model');
	const key = render(cut, ladder, 2);
	assert.equal(key.source, 'model');
	assert.equal(key.model, 'fake-flash');
	assert.ok(key.text.startsWith('HF 方法把多电子波函数近似成一个行列式。所以问题化成单电子方程。…'), key.text);
	assert.ok(render(cut, ladder, 3).text.startsWith('HF 把波函数近似成一个行列式。每个电子只感受平均场。\n\n'));
	assert.ok(render(cut, ladder, 4).text.startsWith('HF 把波函数近似成一个行列式。\n\n'));
	// The items it said nothing of: by the rules.
	assert.ok(render(cut, ladder, 3).text.includes(render(cut, ruleLadder(cut), 3).text.split('\n\n')[1]!));
	assert.equal(render(cut, ladder, 5).text, 'HF 是平均场近似，靠 SCF 迭代求解。\n\n主题：行列式 · SCF 迭代 · 基组');
});

test('a hash of the words it folded: another answer, another hash', () => {
	assert.equal(hashText('abc'), hashText('abc'));
	assert.notEqual(hashText('abc'), hashText('abd'));
});
