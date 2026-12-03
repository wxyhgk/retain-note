import assert from 'node:assert/strict';
import test from 'node:test';

import type { Delegation } from '../packages/agent-protocol/conversation.ts';
import { countsWords, delegationPlaces, delegationStepStatus, delegationTrouble, firstTryOf, isDelegationWait, latestTries, teamCounts } from '../src/retainnote/ai/panel/team.ts';
import { activitySteps, groupActivitySteps, summarizeActivity } from '../src/retainnote/ai/panel/activity/model.ts';
import type { ConversationItem } from '../packages/agent-protocol/conversation.ts';

// The 子 AI card's sense of a turn's tasks (team.ts): the latest try of each, how many are where, what went wrong.

const at = '2026-12-01T00:00:00.000Z';
const task = (over: Partial<Delegation>): Delegation => ({ id: 'a', parentConversationId: 'p', childConversationId: 'chat-a', agentId: 'pi', agentName: 'pi', task: '看看', status: 'completed', createdAt: at, updatedAt: at, startedAt: at, endedAt: at, result: null, error: null, revision: 1, ...over }) as Delegation;

test('one tried again stands for the one before, counted', () => {
	const first = task({ id: 'a', status: 'failed', error: 'Request timed out.' });
	const second = task({ id: 'b', status: 'failed', retryOf: 'a' });
	const third = task({ id: 'c', status: 'running', retryOf: 'b' });
	const other = task({ id: 'd' });
	assert.deepEqual(latestTries([first, second, third, other]).map(({ record, tries }) => [record.id, tries]), [['c', 3], ['d', 1]]);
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

// An AI's tasks are steps of its turn's timeline (activity/delegate-rows.tsx): each found by the call that gave it.
const call = (id: string, input: Record<string, unknown>, over: Partial<Extract<ConversationItem, { kind: 'tool' }>> = {}) => ({ kind: 'tool', id, title: 'mcp__retainnote__delegate_to_agent', toolKind: 'other', status: 'completed', content: [], locations: [], rawInput: input, output: '', exitCode: null, ...over }) as ConversationItem;
const asked = (id: string) => ({ kind: 'user', id, text: '问' }) as ConversationItem;

test('an AI’s tasks found by the call that gave each: what it said it made, the same words to the same AI, else in order; those of no call left for the turn’s end; the author’s own not here', () => {
	const given = [
		task({ id: 'a', agentId: 'codex', task: '算一下甲', origin: 'agent', parentItemId: 'u1', createdAt: '2026-12-01T00:00:01.000Z' }),
		task({ id: 'b', agentId: 'pi', task: '算一下乙', origin: 'agent', parentItemId: 'u1', createdAt: '2026-12-01T00:00:02.000Z' }),
		task({ id: 'c', agentId: 'claude', task: '算一下丙', origin: 'agent', parentItemId: 'u1', createdAt: '2026-12-01T00:00:03.000Z' }),
		task({ id: 'b2', agentId: 'pi', task: '算一下乙', origin: 'agent', parentItemId: 'u1', retryOf: 'b', createdAt: '2026-12-01T00:00:09.000Z' }),
		task({ id: 'mine', origin: 'author', parentItemId: 'u1' }),
	];
	const items = [
		asked('u1'),
		// Said what it made (Claude Code's MCP answer).
		call('t1', { agentId: 'claude', task: '别的话' }, { content: [{ type: 'content', content: { type: 'text', text: '已委派给 Claude，task_id=c。' } }] as never }),
		// The same words to the same AI (pi's own call, titled in words).
		call('t2', { agentId: 'pi', task: '算一下乙', idempotencyKey: 'k' }, { title: '委派给 pi' }),
		// Nothing to know it by: the next in order.
		call('t3', {}),
		// One that failed made nothing.
		call('t4', { agentId: 'codex', task: '算一下甲' }, { status: 'failed' }),
	];
	const { byCall, leftover } = delegationPlaces(items as never, given);
	assert.deepEqual([...byCall], [['t1', 'c'], ['t2', 'b'], ['t3', 'a']]);
	assert.deepEqual([...leftover], []);
	// No call found for one: at its turn's end.
	const fewer = delegationPlaces([asked('u1'), call('t2', { agentId: 'pi', task: '算一下乙', idempotencyKey: 'k' })] as never, given);
	assert.deepEqual([...fewer.leftover], [['u1', ['a', 'c']]]);
	assert.equal(firstTryOf(given[3]!, given), 'b');
});

test('a task’s step: its status the task’s (at work, waiting for the author, failed counted on the capsule), a run of them one group', () => {
	assert.equal(delegationStepStatus(task({ status: 'running' })), 'running');
	assert.equal(delegationStepStatus(task({ status: 'queued', approval: 'waiting' })), 'awaiting');
	assert.equal(delegationStepStatus(task({ status: 'blocked' })), 'awaiting');
	assert.equal(delegationStepStatus(task({ status: 'interrupted' })), 'failed');
	assert.equal(delegationStepStatus(task({ status: 'cancelled' })), 'cancelled');
	const running = task({ id: 'a', status: 'running' });
	const failed = task({ id: 'b', status: 'failed', error: 'Request timed out.' });
	const items = [call('t1', {}), call('t2', {})];
	const byCall = new Map([['t1', { record: running, tries: 1, first: 'a' }], ['t2', { record: failed, tries: 2, first: 'b0' }]]);
	const steps = activitySteps(items, undefined, { byCall, extra: [{ record: task({ id: 'c' }), tries: 1, first: 'c' }] });
	assert.deepEqual(steps.map((step) => [step.key, step.tool?.kind, step.tool?.status]), [['t1', 'delegate', 'running'], ['t2', 'delegate', 'failed'], ['delegation:c', 'delegate', 'succeeded']]);
	const rows = groupActivitySteps(steps);
	assert.equal(rows.length, 1);
	assert.equal(rows[0]!.type === 'group' && rows[0]!.kind, 'delegate');
	const summary = summarizeActivity(steps);
	assert.equal(summary.steps, 3);
	assert.equal(summary.unrecovered, 1);
	assert.equal(summary.firstUnrecoveredKey, 't2');
});

test('its waits for the tasks (get_delegation_status, any AI’s spelling) are no step of their own beside the tasks’; one that failed is kept', () => {
	const wait = (id: string, title: string, input: Record<string, unknown>, status = 'completed') => ({ kind: 'tool', id, title, toolKind: 'other', status, content: [], locations: [], rawInput: input, output: '', exitCode: null }) as ConversationItem;
	assert.equal(isDelegationWait(wait('w1', 'mcp__retainnote__get_delegation_status', { taskIds: ['a'], waitMs: 5000 }) as never), true);
	assert.equal(isDelegationWait(wait('w2', 'mcp.retainnote.get_delegation_status', {}) as never), true);
	// pi's own, titled in words: by its arguments.
	assert.equal(isDelegationWait(wait('w3', '等子 AI 的结果', { taskIds: ['a'], waitMs: 60000 }) as never), true);
	assert.equal(isDelegationWait(wait('w4', 'Read a.ts', { path: 'a.ts' }) as never), false);
	const given = { record: task({ id: 'a', status: 'running' }), tries: 1, first: 'a' };
	const items = [call('t1', {}), wait('w1', 'mcp__retainnote__get_delegation_status', { taskIds: ['a'], waitMs: 5000 }, 'in_progress'), wait('w2', 'mcp__retainnote__get_delegation_status', { taskIds: ['a'] }, 'failed')];
	assert.deepEqual(activitySteps(items, undefined, { byCall: new Map([['t1', given]]), extra: [] }).map((step) => step.key), ['t1', 'w2']);
	// No task's step beside it (after something said in between): kept, drawn in words (DelegationWaitRow).
	assert.deepEqual(activitySteps(items.slice(1), undefined, { byCall: new Map(), extra: [] }).map((step) => step.key), ['w1', 'w2']);
});
