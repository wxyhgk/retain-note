// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/goals/goalState.test.mjs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import assert from 'node:assert/strict';
import test from 'node:test';

import { escapeGoalPromptText, goalAfter, goalSaid, parseGoalCommand } from '../goal.mjs';

test('/goal alone (or only spaces) shows the goal', () => {
	assert.deepEqual(parseGoalCommand(''), { action: 'show' });
	assert.deepEqual(parseGoalCommand('   '), { action: 'show' });
});

test('pause, resume and clear are the whole of what follows /goal, in any case', () => {
	assert.deepEqual(parseGoalCommand('pause'), { action: 'pause' });
	assert.deepEqual(parseGoalCommand('PAUSE'), { action: 'pause' });
	assert.deepEqual(parseGoalCommand(' resume '), { action: 'resume' });
	assert.deepEqual(parseGoalCommand('Clear'), { action: 'clear' });
});

test('a goal that begins with one of those words is a goal, not the command', () => {
	assert.deepEqual(parseGoalCommand('clear the build cache'), { action: 'set', objective: 'clear the build cache' });
	assert.deepEqual(parseGoalCommand('pause the music'), { action: 'set', objective: 'pause the music' });
});

test('replace sets a goal that is one of those words; replace alone, an empty one (refused when set)', () => {
	assert.deepEqual(parseGoalCommand('replace 把温度改成华氏度'), { action: 'set', objective: '把温度改成华氏度' });
	assert.deepEqual(parseGoalCommand('replace'), { action: 'set', objective: '' });
	assert.deepEqual(parseGoalCommand('replace  pause'), { action: 'set', objective: 'pause' });
});

test('anything else is the goal, its lines and spaces inside kept', () => {
	assert.deepEqual(parseGoalCommand('把 HF 推导写完整'), { action: 'set', objective: '把 HF 推导写完整' });
	assert.deepEqual(parseGoalCommand('第一行  \n第二行'), { action: 'set', objective: '第一行  \n第二行' });
});

test('set, pause, resume, clear: the goal after each; an empty goal, or pausing none, refused', () => {
	const set = goalAfter(null, { action: 'set', objective: ' 把 HF 推导写完整 ' }, 't1');
	assert.deepEqual(set, { objective: '把 HF 推导写完整', status: 'active', updated: 't1' });
	assert.deepEqual(goalAfter(set, { action: 'pause' }, 't2'), { objective: '把 HF 推导写完整', status: 'paused', updated: 't2' });
	assert.deepEqual(goalAfter({ ...set, status: 'paused' }, { action: 'resume' }, 't3'), { objective: '把 HF 推导写完整', status: 'active', updated: 't3' });
	assert.equal(goalAfter(set, { action: 'clear' }), null);
	assert.equal(goalAfter(null, { action: 'clear' }), null);
	assert.throws(() => goalAfter(null, { action: 'set', objective: '  ' }), { statusCode: 400 });
	assert.throws(() => goalAfter(null, { action: 'pause' }), { statusCode: 409 });
	assert.throws(() => goalAfter(null, { action: 'set', objective: '长'.repeat(3000) }), { statusCode: 400 });
});

test('the goal escaped where it is written between its tags', () => {
	assert.equal(escapeGoalPromptText('<script>a & b</script>'), '&lt;script&gt;a &amp; b&lt;/script&gt;');
	assert.equal(escapeGoalPromptText('普通文本'), '普通文本');
});

test('no goal (or an empty one): nothing told', () => {
	assert.equal(goalSaid(null), '');
	assert.equal(goalSaid(undefined), '');
	assert.equal(goalSaid({ objective: '  ', status: 'active', updated: '' }), '');
});

test('a goal going on: told it, between its tags, to work toward it', () => {
	const said = goalSaid({ objective: '把 HF 推导写完整', status: 'active', updated: '' });
	assert.match(said, /^这段对话的目标（作者用 \/goal 定的，以这里为准）：进行中\n<goal>\n把 HF 推导写完整\n<\/goal>\n每一轮都朝这个目标做/u);
	assert.doesNotMatch(said, /暂停/u);
});

test('a goal paused: told not to go on with it; what it says escaped', () => {
	const said = goalSaid({ objective: '<目标> & 注释', status: 'paused', updated: '' });
	assert.match(said, /：已暂停\n/u);
	assert.ok(said.includes('&lt;目标&gt; &amp; 注释'));
	assert.match(said, /不要接着做它/u);
});
