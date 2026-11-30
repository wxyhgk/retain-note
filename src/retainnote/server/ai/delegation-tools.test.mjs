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
	assert.equal(started.details.mode, 'parallel');
	assert.equal(started.details.results[0].exitCode, -1);

	await status.execute('call-2', { taskIds: ['task-1'] });
	assert.deepEqual(calls[1], ['get', 'task-1', 'parent-1']);
	const cancelled = await cancel.execute('call-3', { taskId: 'task-1' });
	assert.deepEqual(calls[2], ['cancel', 'task-1', 'parent-1']);
	assert.equal(cancelled.details.results[0].exitCode, 1);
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
	assert.deepEqual(calls.slice(0, 2), [['get', 'other-task', 'parent-1'], ['cancel', 'other-task', 'parent-1']]);
});

test('status summaries are bounded and include normalized subagent snapshots', async () => {
	const output = 'x'.repeat(7000);
	const { tools } = toolsWith({ records: [{ id: 'task-2', parentConversationId: 'parent-1', agentId: 'codex', task: 'Review this isolated task', status: 'completed', result: output, steps: [{ id: 'step-1', name: 'grep', arguments: { pattern: 'auth' } }] }] });
	const result = await tool(tools, 'get_delegation_status').execute('call', { taskIds: ['task-2'] });
	assert.equal(result.details.mode, 'parallel');
	assert.equal(result.details.results[0].exitCode, 0);
	assert.equal(result.details.results[0].messages.at(-1).content[0].text.length, 6000);
	assert.deepEqual(result.details.results[0].messages[0].content[0].arguments, { pattern: 'auth' });
	assert.doesNotMatch(result.content[0].text, new RegExp('x'.repeat(6500), 'u'));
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
