import assert from 'node:assert/strict';
import test from 'node:test';

import { handoffOf } from '../handoff.mjs';

const user = (text, extra = {}) => ({ kind: 'user', id: text, text, ...extra });
const said = (text) => ({ kind: 'message', id: `m-${text}`, text });

test('nothing said yet: nothing to hand over', () => {
	assert.equal(handoffOf([]), '');
	assert.equal(handoffOf([said('你好')]), '');
});

test('the gist handed over: the last turns, the plan not done, the files changed, how the last commands went, where the whole is', () => {
	const items = [
		...Array.from({ length: 8 }, (_, index) => [user(`问题 ${index + 1}`), said(`回答 ${index + 1}`)]).flat(),
		user('插的话', { steer: true }),
		{ kind: 'plan', id: 'plan', entries: [{ content: '优化结构', status: 'completed' }, { content: '算频率', status: 'in_progress' }, { content: '写进文章', status: 'pending' }] },
		{ kind: 'tool', id: 't1', toolKind: 'edit', status: 'completed', locations: [{ path: 'blog/a/index.md' }], title: 'Edit' },
		{ kind: 'tool', id: 't2', toolKind: 'edit', status: 'failed', locations: [{ path: 'blog/b/index.md' }], title: 'Edit' },
		{ kind: 'tool', id: 't3', toolKind: 'execute', status: 'completed', rawInput: { command: 'cd /tmp/run && xtb water.xyz --opt' }, exitCode: 0, output: 'normal termination of xtb' },
		{ kind: 'tool', id: 't4', toolKind: 'execute', status: 'failed', rawInput: { command: ['python', 'opt.py'] }, exitCode: 1, output: 'Traceback…\nValueError: bad' },
	];
	const text = handoffOf(items, 'chats/c1/index.md');
	assert.match(text, /另一个 AI/u);
	assert.match(text, /完整的记录在 chats\/c1\/index\.md/u);
	assert.match(text, /最近 6 轮（一共 8 轮）/u);
	assert.doesNotMatch(text, /问题 2\b/u);
	assert.match(text, /- 用户：问题 8\n {2}AI：回答 8/u);
	assert.doesNotMatch(text, /插的话/u);
	assert.match(text, /计划里还没做完的：\n- （正在做）算频率\n- 写进文章/u);
	assert.doesNotMatch(text, /优化结构/u);
	assert.match(text, /改过的文件：\n- blog\/a\/index\.md\n/u);
	assert.doesNotMatch(text, /blog\/b\/index\.md/u);
	assert.match(text, /- `xtb water\.xyz --opt`：成功/u);
	assert.match(text, /- `python opt\.py`：失败（退出码 1）\n {2}输出的最后：Traceback… ValueError: bad/u);
});

test('long words cut, the whole kept under its size', () => {
	const text = handoffOf([user('问'.repeat(5000)), said('答'.repeat(5000))]);
	assert.ok(text.length < 2000);
	assert.match(text, /问{600}…/u);
	assert.match(text, /AI：…答{900}$/u);
});
