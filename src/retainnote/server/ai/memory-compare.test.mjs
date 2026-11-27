import assert from 'node:assert/strict';
import test from 'node:test';

import { holds, plain, plainHolds } from './memory-compare.mjs';
import { changeBudget, entriesIn, noNewWords, preferencesAllow } from './memory-guards.mjs';

test('plain: case, spaces, punctuation aside; signs, decimal points, stars and pluses of numbers and basis sets kept', () => {
	assert.equal(plain('以后，Python 都用四格缩进！'), plain('以后 python 都用四格缩进'));
	assert.equal(plain('「图都放在 assets/ ，」'), '图都放在assets');
	assert.notEqual(plain('6-31G*'), plain('6-31G**'));
	assert.notEqual(plain('6-31+G*'), plain('6-31G*'));
	assert.notEqual(plain('6-311++G(d,p)'), plain('6-311+G(d,p)'));
	assert.notEqual(plain('-40'), plain('40'));
	assert.notEqual(plain('1.23'), plain('123'));
	// The same however it was typed: a minus sign or an en dash for the hyphen, full-width digits, emphasis.
	assert.equal(plain('ΔG = −40 kcal/mol'), plain('ΔG=-40 kcal/mol'));
	assert.equal(plain('6–31G*'), plain('6-31G*'));
	assert.equal(plain('xtb ６.７'), plain('xtb 6.7'));
	assert.equal(plain('**一律**用 *B3LYP*'), plain('一律用 B3LYP'));
	// A list's marks and a sentence's full stop are not a number's.
	assert.equal(plain('- 2026-11-22 计算。\n1. 打开'), '2026-11-22计算1打开');
});

test('holds: a part found only as a whole, never cut out of a longer number or basis set', () => {
	assert.equal(plainHolds('ΔG 大约是 -40 kcal/mol', '-40 kcal/mol'), true);
	assert.equal(plainHolds('ΔG 大约是 -40 kcal/mol', '40 kcal/mol'), false);
	assert.equal(plainHolds('一共 140 个构象', '40 个构象'), false);
	assert.equal(plainHolds('误差 1.234', '误差 1.23'), false);
	assert.equal(plainHolds('用 6-31G** 基组', '用 6-31G*'), false);
	assert.equal(plainHolds('用 6-31G** 基组', '用 6-31G** 基组'), true);
	assert.equal(plainHolds('用 6-31+G* 算', '用 6-31'), false);
	assert.equal(plainHolds('现在改用 xtb 6.7 了，6.6 的结果别再用', 'xtb 6.7 了'), true);
	assert.equal(holds('abc', ''), true);
});

test('guards: no new words in a line rewritten; the preferences never taken out; a fifth of the entries a run', () => {
	assert.equal(noNewWords('- 2026-11-22 计算改用 xtb 6.7（来源 chat-20261122-101500；已确认）', ['- 2026-11-01 计算用 xtb 6.6（来源 chat-20261101-090000；已确认）', '现在改用 xtb 6.7 了', 'chat-20261122-101500']), true);
	assert.equal(noNewWords('- 用 6-31G**', ['- 用 6-31G*']), false, 'a star more is a new fact');
	assert.equal(noNewWords('- ΔG 是 -40', ['- ΔG 是 40']), false, 'a sign is a new fact');
	assert.equal(noNewWords('- 用 B3LYP 和 PBE0', ['- 用 B3LYP']), false);
	assert.equal(noNewWords('- 用 B3LYP，见 about-me.md', ['- 用 B3LYP', 'about-me.md']), true);
	assert.equal(entriesIn('# 偏好\n\n- a\n* b\n1. c\n说明\n'), 3);
	assert.equal(changeBudget(3), 4);
	assert.equal(changeBudget(50), 10);
	assert.equal(preferencesAllow({ file: 'preferences.md', action: 'delete', old: '- a', new: '', source: 'chat-20261122-101500' }), false);
	assert.equal(preferencesAllow({ file: 'preferences.md', action: 'replace', old: '- a\n- b', new: '- a', source: 'chat-20261122-101500' }), false);
	assert.equal(preferencesAllow({ file: 'preferences.md', action: 'replace', old: '- a', new: '- b', source: 'memory' }), false);
	assert.equal(preferencesAllow({ file: 'preferences.md', action: 'replace', old: '- a', new: '- b', source: 'note:hf' }), true);
	assert.equal(preferencesAllow({ file: 'MEMORY.md', action: 'delete', old: '- a', new: '', source: 'memory' }), true);
});
