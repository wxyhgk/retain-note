import assert from 'node:assert/strict';
import test from 'node:test';

import { createDelegationTools } from './delegation-tools.mjs';

const parentSession = { id: 'parent-1' };

function toolsWith({ records = [], enabled = ['codex', 'opencode'], managerOverrides = {} } = {}) {
	const calls = [];
	const byId = new Map(records.map((record) => [record.id, record]));
	const manager = {
		async start(input) {
			calls.push(['start', input]);
			const record = { id: 'task-1', parentConversationId: input.parentSession.id, status: 'running', agentId: input.agent.id, agentName: input.agent.name, task: input.task };
			byId.set(record.id, record);
			return record;
		},
		async get(id, owner) {
			calls.push(['get', id, owner]);
			return byId.get(id)?.parentConversationId === owner ? byId.get(id) : null;
		},
		async list(owner) {
			calls.push(['list', owner]);
			return [...byId.values()].filter((record) => record.parentConversationId === owner);
		},
		async wait(ids, owner, waitMs) {
			calls.push(['wait', ids, owner, waitMs]);
			return ids.map((id) => (byId.get(id)?.parentConversationId === owner ? byId.get(id) : null));
		},
		async cancel(id, owner) {
			calls.push(['cancel', id, owner]);
			const record = byId.get(id);
			if (!record || record.parentConversationId !== owner) return false;
			return { ...record, status: 'cancelled' };
		},
		...managerOverrides,
	};
	const byAgent = new Map(enabled.map((id) => [id, { id, name: id === 'codex' ? 'Codex' : 'OpenCode', acp: `${id}-acp` }]));
	const tools = createDelegationTools({ manager, parentSession, resolveAgent: (id) => byAgent.get(id) ?? null });
	return { calls, manager, tools };
}

const tool = (tools, name) => tools.find((entry) => entry.name === name);

test('exposes strict async delegate, status and cancel tools scoped to the parent session', async () => {
	const { calls, tools } = toolsWith();
	const [delegate, status, cancel] = tools;
	assert.deepEqual(tools.map(({ name }) => name), ['delegate_to_agent', 'get_delegation_status', 'cancel_delegation']);
	assert.equal(delegate.parameters.additionalProperties, false);
	assert.equal(status.parameters.additionalProperties, false);
	assert.equal(cancel.parameters.additionalProperties, false);
	assert.equal('parentConversationId' in delegate.parameters.properties, false);
	assert.match(delegate.description, /独立对话/u);
	assert.match(delegate.description, /task_id/u);

	const started = await delegate.execute('call-1', {
		agentId: 'codex',
		task: '检查认证实现并给出文件和行号作为验收结果。',
		idempotencyKey: 'review-auth-1',
		contextRefs: ['article:auth-notes'],
	});
	assert.equal(calls[0][0], 'start');
	assert.equal(calls[0][1].parentSession, parentSession);
	assert.equal(calls[0][1].agent.id, 'codex');
	assert.equal(calls[0][1].idempotencyKey, 'review-auth-1');
	assert.deepEqual(calls[0][1].contextRefs, ['article:auth-notes']);
	assert.equal(started.details.taskId, 'task-1');
	// Not a card of subagents done at once (it has only been queued): the panel's card follows the task itself.
	assert.equal(started.details.mode, undefined);
	assert.equal(started.details.results, undefined);

	await status.execute('call-2', { taskIds: ['task-1'] });
	assert.deepEqual(calls[1], ['wait', ['task-1'], 'parent-1', undefined]);
	const cancelled = await cancel.execute('call-3', { taskId: 'task-1' });
	assert.deepEqual(calls[2], ['cancel', 'task-1', 'parent-1']);
	assert.equal(cancelled.details.results, undefined);
	assert.equal(cancelled.details.status, 'cancelled');
});

test('a status check can wait for the tasks (waitMs, at most a minute), as codeg’s wait_ms', async () => {
	const { calls, tools } = toolsWith({ records: [{ id: 'task-3', parentConversationId: 'parent-1', agentId: 'codex', task: 'Wait', status: 'completed', result: '好了' }] });
	const status = tool(tools, 'get_delegation_status');
	assert.equal(status.parameters.properties.waitMs.maximum, 60000);
	const result = await status.execute('call', { taskIds: ['task-3'], waitMs: 30000 });
	assert.deepEqual(calls[0], ['wait', ['task-3'], 'parent-1', 30000]);
	assert.equal(JSON.parse(result.content[0].text)[0].result, '好了');
	await assert.rejects(status.execute('call', { taskIds: ['task-3'], waitMs: 70000 }));
});

test('does not delegate to an Agent the host has not enabled', async () => {
	const { calls, tools } = toolsWith({ enabled: ['codex'] });
	await assert.rejects(tool(tools, 'delegate_to_agent').execute('call', {
		agentId: 'unknown', task: '检查一个独立任务并报告准确结果。', idempotencyKey: 'task-1',
	}), /未启用或不可委派/u);
	assert.equal(calls.length, 0);
});

test('rejects malformed, oversized, duplicate and unscoped task input before dispatch', async () => {
	const { calls, tools } = toolsWith();
	const delegate = tool(tools, 'delegate_to_agent');
	const valid = { agentId: 'codex', task: '检查实现并列出满足验收标准的具体证据。', idempotencyKey: 'task-1' };
	for (const args of [
		{ ...valid, parentConversationId: 'other-parent' },
		{ ...valid, idempotencyKey: 'Bad Key' },
		{ ...valid, task: '短' },
		{ ...valid, contextRefs: ['same', 'same'] },
		{ ...valid, contextRefs: Array(9).fill('ref') },
		{ ...valid, extra: true },
	]) {
		await assert.rejects(delegate.execute('call', args));
	}
	assert.equal(calls.length, 0);
});

test('status and cancel cannot access a task owned by a different parent', async () => {
	const { calls, tools } = toolsWith({ records: [{ id: 'other-task', parentConversationId: 'other-parent', status: 'running' }] });
	await assert.rejects(tool(tools, 'get_delegation_status').execute('call', { taskIds: ['other-task'] }), /不属于当前对话/u);
	await assert.rejects(tool(tools, 'cancel_delegation').execute('call', { taskId: 'other-task' }), /不属于当前对话/u);
	assert.deepEqual(calls.slice(0, 2), [['wait', ['other-task'], 'parent-1', undefined], ['cancel', 'other-task', 'parent-1']]);
});

test('status summaries are bounded and say a task waiting for the author', async () => {
	const output = 'x'.repeat(7000);
	const { tools } = toolsWith({ records: [
		{ id: 'task-2', parentConversationId: 'parent-1', agentId: 'codex', task: 'Review this isolated task', status: 'completed', result: output },
		{ id: 'task-4', parentConversationId: 'parent-1', agentId: 'codex', task: 'Blocked', status: 'blocked', result: '' },
	] });
	const result = await tool(tools, 'get_delegation_status').execute('call', { taskIds: ['task-2', 'task-4'] });
	assert.equal(result.details.results, undefined);
	assert.doesNotMatch(result.content[0].text, new RegExp('x'.repeat(6500), 'u'));
	const [, blocked] = JSON.parse(result.content[0].text);
	assert.match(blocked.note, /等作者/u);
});

test('requires host agent resolution before exposing a usable delegation', async () => {
	const manager = { start: async () => assert.fail('must not dispatch') };
	const tools = createDelegationTools({ manager, parentSession });
	await assert.rejects(tool(tools, 'delegate_to_agent').execute('call', {
		agentId: 'codex', task: '检查一个独立任务并给出可验证结果。', idempotencyKey: 'task-1',
	}), /没有配置可委派的 Agent/u);
});

test('rejects delegation from a parent context not approved by the host', async () => {
	const { calls, manager } = toolsWith();
	const secured = createDelegationTools({
		manager,
		parentSession,
		resolveAgent: (id) => (id === 'codex' ? { id, name: 'Codex' } : null),
		canDelegate: () => false,
	});
	await assert.rejects(tool(secured, 'delegate_to_agent').execute('call', {
		agentId: 'codex', task: '检查一个独立任务并给出可验证结果。', idempotencyKey: 'task-1',
	}), /不能委派/u);
	assert.equal(calls.length, 0);
});

test('the AIs to choose from are listed in delegate_to_agent; one not open is refused naming those that are', async () => {
	const starts = [];
	const manager = { start: async (input) => (starts.push(input), { id: 'task-1', status: 'queued' }), get: async () => null, list: async () => [], cancel: async () => null, wait: async () => [] };
	const agents = [
		{ id: 'claude', name: 'Claude', strength: '仔细推理', paid: true, canDelegate: true },
		{ id: 'opencode', name: 'OpenCode', strength: '免费模型', paid: false, canDelegate: true },
	];
	const [delegate] = createDelegationTools({ manager, parentSession, agents, resolveAgent: (id) => agents.find((agent) => agent.id === id) ?? null, canDelegate: async () => true, readOnly: true });
	assert.match(delegate.description, /- claude（Claude）：仔细推理；按量计费，作者同意后才开始；能再往下派/u);
	assert.match(delegate.description, /- opencode（OpenCode）：免费模型；不另外花钱/u);
	assert.match(delegate.description, /可以派给和你同一种的 AI/u);
	assert.match(delegate.description, /派出去的子 AI 也一律只读/u);
	assert.match(delegate.description, /值得委派：能并行的独立子任务/u);
	assert.match(delegate.parameters.properties.agentId.description, /claude、opencode/u);
	await assert.rejects(delegate.execute('call', { agentId: 'gemini', task: '检查一下这段推导是否正确。', idempotencyKey: 'k1' }), (error) => error.statusCode === 404 && /没有打开叫「gemini」的 AI，能委派给：claude、opencode/u.test(error.message));
	// A read-only parent: what it delegates only reads.
	await delegate.execute('call', { agentId: 'claude', task: '检查一下这段推导是否正确。', idempotencyKey: 'k2' });
	assert.equal(starts[0].readOnly, true);
});

test('whether the turn may delegate can be asked asynchronously', async () => {
	const manager = { start: async () => ({ id: 'task-1' }), get: async () => null, list: async () => [], cancel: async () => null, wait: async () => [] };
	const [delegate] = createDelegationTools({ manager, parentSession, resolveAgent: () => ({ id: 'codex' }), canDelegate: async () => false });
	await assert.rejects(delegate.execute('call', { agentId: 'codex', task: '检查一下这段推导是否正确。', idempotencyKey: 'k1' }), (error) => error.statusCode === 403);
});
