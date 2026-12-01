import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DEFAULT_GROUP_CHAT_ROUNDS,
	GROUP_CHAT_MEMBER_LIMIT,
	GROUP_CHAT_ROUND_LIMIT,
	GroupChatScheduler,
} from '../group-chat-scheduler.mjs';

test('members take turns in declared order and a complete cycle advances the round', () => {
	const room = new GroupChatScheduler(['pi', 'codex', 'claude'], { maxRounds: 2 });
	assert.equal(room.snapshot().state, 'waiting');
	assert.equal(room.start().currentAgentId, 'pi');
	assert.equal(room.finishTurn('pi').currentAgentId, 'codex');
	assert.equal(room.finishTurn('codex').currentAgentId, 'claude');
	assert.deepEqual(room.finishTurn('claude'), {
		state: 'running', members: ['pi', 'codex', 'claude'], currentAgentId: 'pi',
		round: 2, maxRounds: 2, lastSpeaker: 'claude', skipped: [], stopReason: null,
	});
});

test('max rounds stop only after every member gets a turn in the final round', () => {
	const room = new GroupChatScheduler(['pi', 'codex'], { maxRounds: 2 });
	room.start();
	room.finishTurn('pi');
	room.finishTurn('codex');
	room.finishTurn('pi');
	const ended = room.finishTurn('codex');
	assert.equal(ended.state, 'stopped');
	assert.equal(ended.currentAgentId, null);
	assert.equal(ended.round, 2);
	assert.equal(ended.stopReason, 'max-rounds');
	assert.equal(room.finishTurn('pi'), false);
});

test('a skipped member advances the room, and a full skip cycle stops without another turn', () => {
	const room = new GroupChatScheduler(['pi', 'codex', 'claude']);
	assert.equal(room.snapshot().maxRounds, DEFAULT_GROUP_CHAT_ROUNDS);
	room.start();
	assert.equal(room.finishTurn('pi', { skip: true }).currentAgentId, 'codex');
	assert.equal(room.finishTurn('codex', { skip: true }).currentAgentId, 'claude');
	const ended = room.finishTurn('claude', { skip: true });
	assert.equal(ended.state, 'stopped');
	assert.equal(ended.stopReason, 'all-skipped');
	assert.deepEqual(ended.skipped, ['pi', 'codex', 'claude']);
});

test('a new user message wakes a stopped room and starts from the first member', () => {
	const room = new GroupChatScheduler(['pi', 'codex'], { maxRounds: 1 });
	room.start();
	room.finishTurn('pi');
	room.finishTurn('codex');
	assert.equal(room.snapshot().state, 'stopped');

	const awake = room.userMessage();
	assert.equal(awake.state, 'running');
	assert.equal(awake.currentAgentId, 'pi');
	assert.equal(awake.round, 1);
	assert.deepEqual(awake.skipped, []);
	assert.equal(awake.stopReason, null);
});

test('user messages while active keep the current speaker, and manual stop waits for another user message', () => {
	const room = new GroupChatScheduler(['pi', 'codex']);
	room.start();
	assert.equal(room.userMessage().currentAgentId, 'pi');
	assert.equal(room.stop().stopReason, 'manual');
	assert.equal(room.userMessage().currentAgentId, 'pi');
});

test('a turn cannot advance under another member id and consecutive speakers differ', () => {
	const room = new GroupChatScheduler(['pi', 'codex', 'claude'], { maxRounds: 3 });
	room.start();
	assert.equal(room.finishTurn('codex'), false);
	const speakers = [];
	while (room.snapshot().state === 'running') {
		const speaker = room.snapshot().currentAgentId;
		speakers.push(speaker);
		room.finishTurn(speaker);
	}
	assert.equal(speakers.every((speaker, index) => index === 0 || speaker !== speakers[index - 1]), true);
});

test('membership and round bounds reject invalid group definitions', () => {
	assert.throws(() => new GroupChatScheduler(['pi']), RangeError);
	assert.throws(() => new GroupChatScheduler(Array.from({ length: GROUP_CHAT_MEMBER_LIMIT + 1 }, (_, i) => `agent-${i}`)), RangeError);
	assert.throws(() => new GroupChatScheduler(['pi', 'pi']), TypeError);
	assert.throws(() => new GroupChatScheduler(['pi', 'codex'], { maxRounds: 0 }), RangeError);
	assert.throws(() => new GroupChatScheduler(['pi', 'codex'], { maxRounds: GROUP_CHAT_ROUND_LIMIT + 1 }), RangeError);
});
