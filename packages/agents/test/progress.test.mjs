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
