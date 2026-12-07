import assert from 'node:assert/strict';
import test from 'node:test';

import { progressOf } from '../progress.mjs';

test('where a conversation is: what it waits for while it works, how its last turn ended; read back to that turn only', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '一', turn: { startedAt: 1, endedAt: 5, ended: 'failed' } },
		{ kind: 'permission', id: 'p0', chosen: null },
		{ kind: 'user', id: 'u2', text: '二', turn: { startedAt: 10 } },
		{ kind: 'user', id: 's', text: '插话', steer: true },
		{ kind: 'question', id: 'q', answer: null },
	];
	assert.deepEqual(progressOf(items, { running: true }), { waiting: 'question', lastTurn: { ended: null, endedAt: null } });
	// Not at work: it waits for nothing, however it was left.
	assert.deepEqual(progressOf(items), { waiting: null, lastTurn: { ended: null, endedAt: null } });
	const answered = [...items.slice(0, 4), { kind: 'question', id: 'q', answer: { action: 'decline' } }, { kind: 'permission', id: 'p', chosen: null }];
	assert.equal(progressOf(answered, { running: true }).waiting, 'permission');
	// A permission of a turn before is not looked at.
	assert.equal(progressOf(items.slice(0, 3), { running: true }).waiting, null);
	assert.deepEqual(progressOf(items.slice(0, 2)), { waiting: null, lastTurn: { ended: 'failed', endedAt: 5 } });
	// Kept before turns were recorded: none.
	assert.deepEqual(progressOf([{ kind: 'user', id: 'old', text: '旧' }]), { waiting: null, lastTurn: null });
	assert.deepEqual(progressOf([]), { waiting: null, lastTurn: null });
});

test("a turn begun by a scheduled task or an AI's own timer, and one whose answer was [quiet], said so; others not", () => {
	const turn = { startedAt: 1, endedAt: 5, ended: 'done' };
	const ran = (answer, extra = {}) => [
		{ kind: 'user', id: 'u', text: '看看新论文', via: 'automation', turn },
		{ kind: 'thought', id: 't', text: '……' },
		{ kind: 'message', id: 'm', text: answer, ...extra },
		{ kind: 'message', id: 'empty', text: '  ' },
		{ kind: 'changes', id: 'c', files: [] },
	];
	assert.deepEqual(progressOf(ran('[quiet] 都看过了，没有新的')).lastTurn, { ended: 'done', endedAt: 5, automated: true, quiet: true });
	// Marked quiet by the dispatch (its text kept as the AI said it), or in any case.
	assert.equal(progressOf(ran('都看过了', { quiet: 9 })).lastTurn.quiet, true);
	assert.equal(progressOf(ran('  [QUIET]: 没有新的')).lastTurn.quiet, true);
	assert.deepEqual(progressOf(ran('找到两篇新论文')).lastTurn, { ended: 'done', endedAt: 5, automated: true });
	// Only the turn's last words count: a quiet one before something said is not quiet.
	const said = [...ran('[quiet] 先看一遍'), { kind: 'message', id: 'm2', text: '又找到一篇' }];
	assert.equal(progressOf(said).lastTurn.quiet, undefined);
	// The author's own, from here or the phone: neither.
	assert.deepEqual(progressOf([{ kind: 'user', id: 'u', text: '你好', turn }, { kind: 'message', id: 'm', text: '你好！' }]).lastTurn, { ended: 'done', endedAt: 5 });
	assert.deepEqual(progressOf([{ kind: 'user', id: 'u', text: '你好', via: 'qq', turn }]).lastTurn, { ended: 'done', endedAt: 5 });
	// A quiet answer of a turn before is not looked at.
	assert.deepEqual(progressOf([...ran('[quiet] 没有'), { kind: 'user', id: 'u2', text: '再说说', turn }]).lastTurn, { ended: 'done', endedAt: 5 });
});
