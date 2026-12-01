import assert from 'node:assert/strict';
import test from 'node:test';

import type { Delegation } from '../packages/agent-protocol/conversation.ts';
import { countsWords, delegationTrouble, latestTries, teamCounts, type TeamRecord } from '../src/retainnote/ai/panel/team.ts';

// The 子 AI card's sense of a turn's tasks (team.ts): the latest try of each, how many are where, what went wrong.

const at = '2026-12-01T00:00:00.000Z';
const task = (over: Partial<TeamRecord>): TeamRecord => ({ id: 'a', parentConversationId: 'p', childConversationId: 'chat-a', agentId: 'pi', agentName: 'pi', task: '看看', status: 'completed', createdAt: at, updatedAt: at, startedAt: at, endedAt: at, result: null, error: null, revision: 1, ...over }) as TeamRecord;

test('one tried again stands for the one before, counted', () => {
	const first = task({ id: 'a', status: 'failed', error: 'Request timed out.' });
	const second = task({ id: 'b', status: 'failed', retryOf: 'a' });
	const third = task({ id: 'c', status: 'running' });
	const other = task({ id: 'd' });
	// By the server (retryOf), and by the panel (delegated anew: retriedFrom).
	assert.deepEqual(latestTries([first, second, third, other], { c: 'b' }).map(({ record, tries }) => [record.id, tries]), [['c', 3], ['d', 1]]);
	assert.deepEqual(latestTries([first, other]).map(({ record }) => record.id), ['a', 'd']);
});

test('the head says how they are, never 1/3 做完 while none is at work', () => {
	const records = [task({ id: 'a' }), task({ id: 'b' }), task({ id: 'c', status: 'failed' })];
	assert.equal(countsWords(teamCounts(records)), '2 个完成 · 1 个失败');
	assert.equal(countsWords(teamCounts([task({ id: 'a', status: 'running' }), task({ id: 'b', status: 'failed' })])), '1 个在跑 · 1 个失败');
	assert.equal(countsWords(teamCounts([task({ id: 'a', status: 'blocked' }), task({ id: 'b', status: 'cancelled' })])), '1 个等你 · 1 个已停');
	assert.equal(countsWords(teamCounts([task({ id: 'a' }), task({ id: 'b' })])), '都做完了');
});

test('what went wrong: not started (its program, its login, too slow), its model timed out, the services\' troubles', () => {
	const kind = (over: Partial<Delegation>) => delegationTrouble(task({ status: 'failed', ...over }));
	// Never started: no conversation of its own.
	const slow = kind({ childConversationId: null, agentName: 'Qwen Code', error: 'The operation was aborted due to timeout' })!;
	assert.equal(slow.kind, 'no-start');
	assert.equal(slow.title, '没能启动 Qwen Code');
	assert.equal(slow.tone, 'wait');
	assert.equal(slow.settings, true);
	assert.equal(kind({ childConversationId: null, error: 'spawn qwen ENOENT' })!.kind, 'no-program');
	assert.equal(kind({ childConversationId: null, error: '还没有登录 DeepSeek 账号：在 设置 › AI 里点「用 DeepSeek 账号登录」' })!.kind, 'no-login');
	const key = kind({ childConversationId: null, error: 'No API key found for provider deepseek' })!;
	assert.equal(key.kind, 'no-key');
	assert.equal(key.tone, 'bad');
	// Failed in its conversation.
	const timeout = kind({ error: 'Request timed out.' })!;
	assert.equal(timeout.kind, 'timeout');
	assert.equal(timeout.title, '模型那边超时了');
	assert.equal(timeout.tone, 'wait');
	assert.equal(timeout.settings, false);
	assert.equal(kind({ error: '429 Too Many Requests' })!.tone, 'wait');
	assert.equal(kind({ error: '402 Insufficient Balance' })!.tone, 'bad');
	assert.equal(kind({ error: '用了 500000 tokens，超过一个子任务的上限（400000），已自动停下' })!.kind, 'too-much');
	assert.equal(kind({ error: '谁也不知道的错' })!.kind, 'other');
	assert.equal(delegationTrouble(task({ status: 'interrupted' }))!.kind, 'interrupted');
	assert.equal(delegationTrouble(task({})), null);
});

test('as the server says it: why it failed (errorKind), the one that tried it again (retriedBy)', () => {
	// Started, but the server says it never got going: not started all the same.
	assert.equal(delegationTrouble(task({ status: 'failed', errorKind: 'start', error: 'boom' }))!.kind, 'no-start');
	// No conversation, the server says its model went wrong: its model's trouble.
	assert.equal(delegationTrouble(task({ status: 'failed', childConversationId: null, errorKind: 'model', error: 'Request timed out.' }))!.kind, 'timeout');
	assert.equal(delegationTrouble(task({ status: 'failed', errorKind: 'limit', error: '' }))!.kind, 'too-much');
	const old = task({ id: 'a', status: 'failed', retriedBy: 'b' });
	assert.deepEqual(latestTries([old, task({ id: 'b', status: 'queued', phase: 'starting' })]).map(({ record }) => record.id), ['b']);
	// Its new one not here (yet): the old one stays.
	assert.deepEqual(latestTries([task({ id: 'a', status: 'failed', retriedBy: 'gone' })]).map(({ record }) => record.id), ['a']);
});
