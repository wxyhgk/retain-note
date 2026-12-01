import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { DelegationAccess } from '../ai/delegation-access.mjs';
import { createDelegationTools } from '../ai/delegation-tools.mjs';
import { agentDelegationRoutes } from './agent-delegation.mjs';

// The delegation tools of an AI that has them by the RetainNote MCP (bin/retainnote-mcp.mjs): the real MCP program,
// spoken to as an agent does, against the real routes on a server of the test's own; the manager a stand-in.

const MCP = fileURLToPath(new URL('../../../../bin/retainnote-mcp.mjs', import.meta.url));
const CATALOG = [
	{ id: 'pi', name: 'pi', strength: '读写笔记', paid: true, canDelegate: true },
	{ id: 'codex', name: 'Codex', strength: '写代码', paid: false, canDelegate: true },
];

async function serve(t) {
	const access = new DelegationAccess();
	const sessions = new Map([
		['chat-a', { id: 'chat-a', state: 'running', agent: { id: 'claude', name: 'Claude' }, items: [] }],
		['chat-b', { id: 'chat-b', state: 'running', agent: { id: 'codex', name: 'Codex' }, items: [] }],
	]);
	const desktop = new Set(['chat-a', 'chat-b']);
	const calls = [];
	const records = new Map();
	const manager = {
		async start(input) {
			calls.push(['start', input]);
			const record = { id: `task-${records.size + 1}`, parentConversationId: input.parentSession.id, agentId: input.agent.id, task: input.task, status: 'queued', readOnly: input.readOnly === true };
			records.set(record.id, record);
			return record;
		},
		async get(id, parent) {
			const record = records.get(id);
			return record?.parentConversationId === parent ? record : null;
		},
		async list(parent) {
			return [...records.values()].filter((record) => record.parentConversationId === parent);
		},
		async wait(ids, parent, waitMs) {
			calls.push(['wait', ids, parent, waitMs]);
			return ids.map((id) => (records.get(id)?.parentConversationId === parent ? records.get(id) : null));
		},
		async cancel(id, parent) {
			calls.push(['cancel', id, parent]);
			const record = records.get(id);
			return record?.parentConversationId === parent ? { ...record, status: 'cancelled' } : null;
		},
		async retry(id, parent, target) {
			calls.push(['retry', id, parent, target]);
			return { id: 'task-retry', retryOf: id, status: 'queued' };
		},
	};
	const conversations = {
		get(id) {
			const session = sessions.get(id);
			if (!session) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return session;
		},
		async find(id) {
			return this.get(id);
		},
	};
	const delegationToolsFor = async (session) => createDelegationTools({
		manager,
		parentSession: session,
		resolveAgent: (id) => CATALOG.find((agent) => agent.id === id) ?? null,
		canDelegate: async (parent) => desktop.has(parent.id),
		agents: CATALOG,
	});
	const panel = { agents: async () => [{ id: 'pi', name: 'pi' }, { id: 'codex', name: 'Codex' }] };
	const api = new RetainNoteApi();
	agentDelegationRoutes(api, { conversations, delegations: manager, panel, delegationAccess: access, delegationToolsFor });
	const server = createServer((request, response) => {
		void api.handle(request, response).then((handled) => {
			if (!handled) response.writeHead(404).end();
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => {
		server.close(resolve);
		server.closeAllConnections();
	}));
	return { url: `http://127.0.0.1:${server.address().port}`, access, sessions, desktop, calls, records };
}

/** The MCP program started as an agent starts it for a conversation; `ask` sends one request, its answer back. */
function mcp(t, env) {
	const child = spawn(process.execPath, [MCP], { env: { ...process.env, RETAINNOTE_MCP_PANEL_READ_ONLY: '1', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
	t.after(() => child.kill());
	const waiting = new Map();
	createInterface({ input: child.stdout }).on('line', (line) => {
		const message = JSON.parse(line);
		waiting.get(message.id)?.(message);
		waiting.delete(message.id);
	});
	let next = 0;
	const ask = (method, params = {}) => new Promise((resolve) => {
		next += 1;
		waiting.set(next, resolve);
		child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`);
	});
	const call = async (name, args) => (await ask('tools/call', { name, arguments: args })).result;
	return { ask, call };
}

const forConversation = (url, access, id, tokenOf = id) => ({ RETAINNOTE_URL: url, RETAINNOTE_CONVERSATION: id, RETAINNOTE_DELEGATION_TOKEN: access.tokenOf(tokenOf) });

test('an AI by the RetainNote MCP has the delegation tools, and only them to act with, listing the AIs to choose from', async (t) => {
	const { url, access } = await serve(t);
	const { ask } = mcp(t, forConversation(url, access, 'chat-a'));
	const init = (await ask('initialize', { protocolVersion: '2025-06-18' })).result;
	assert.match(init.instructions, /delegate_to_agent/u);
	const names = (await ask('tools/list')).result.tools.map((tool) => tool.name);
	for (const name of ['delegate_to_agent', 'get_delegation_status', 'cancel_delegation', 'search_pages', 'read_page']) assert.ok(names.includes(name), name);
	for (const name of ['control_write', 'create_page', 'notes.create', 'notes.update']) assert.equal(names.includes(name), false, name);
	const delegate = (await ask('tools/list')).result.tools.find((tool) => tool.name === 'delegate_to_agent');
	assert.match(delegate.description, /- pi（pi）：读写笔记；按量计费，作者同意后才开始/u);
	assert.match(delegate.description, /- codex（Codex）：写代码；不另外花钱/u);
	assert.match(delegate.description, /不要委派：简单问题/u);
	assert.equal(delegate.inputSchema.additionalProperties, false);
});

test('without its token the MCP has no delegation tools', async (t) => {
	const { url } = await serve(t);
	const { ask } = mcp(t, { RETAINNOTE_URL: url, RETAINNOTE_CONVERSATION: 'chat-a' });
	const names = (await ask('tools/list')).result.tools.map((tool) => tool.name);
	assert.equal(names.includes('delegate_to_agent'), false);
});

test('delegating by the MCP starts a task of its own conversation; status waits; cancel is its own', async (t) => {
	const { url, access, sessions, calls, records } = await serve(t);
	const { call } = mcp(t, forConversation(url, access, 'chat-a'));
	const started = await call('delegate_to_agent', { agentId: 'codex', task: '检查 B3LYP 和 PBE0 的结果差在哪，给出数字。', idempotencyKey: 'compare-1' });
	assert.equal(started.isError, false);
	assert.match(started.content[0].text, /task_id=task-1/u);
	const [, input] = calls.find(([kind]) => kind === 'start');
	// Its parent the server's own session, never what the AI said.
	assert.equal(input.parentSession, sessions.get('chat-a'));
	assert.equal(input.agent.id, 'codex');

	records.get('task-1').status = 'failed';
	records.get('task-1').error = 'Request timed out.';
	records.get('task-1').errorKind = 'model';
	records.get('task-1').retriedBy = 'task-9';
	const status = await call('get_delegation_status', { taskIds: ['task-1'], waitMs: 1000 });
	assert.equal(status.isError, false);
	assert.deepEqual(calls.find(([kind]) => kind === 'wait').slice(1, 4), [['task-1'], 'chat-a', 1000]);
	const [summary] = status.structuredContent.tasks;
	assert.equal(summary.errorKind, 'model');
	assert.equal(summary.retriedBy, 'task-9');

	const cancelled = await call('cancel_delegation', { taskId: 'task-1' });
	assert.equal(cancelled.isError, false);
	assert.deepEqual(calls.find(([kind]) => kind === 'cancel').slice(1), ['task-1', 'chat-a']);
});

test('the token of another conversation, a conversation not at work, a turn that may not delegate, an AI not open: refused', async (t) => {
	const { url, access, sessions, desktop, calls } = await serve(t);
	const task = { agentId: 'codex', task: '检查 B3LYP 和 PBE0 的结果差在哪，给出数字。', idempotencyKey: 'compare-1' };

	// chat-a named, chat-b's token.
	const wrong = mcp(t, forConversation(url, access, 'chat-a', 'chat-b'));
	assert.equal((await wrong.ask('tools/list')).result.tools.some((tool) => tool.name === 'delegate_to_agent'), false);
	const refused = await wrong.ask('tools/call', { name: 'delegate_to_agent', arguments: task });
	assert.match(refused.error.message, /没有这个工具/u);
	// Asked of the server straight: refused there.
	const direct = await fetch(`${url}/api/retainnote/agent-delegation/call`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-retainnote-delegation-token': access.tokenOf('chat-b') },
		body: JSON.stringify({ conversation: 'chat-a', name: 'delegate_to_agent', arguments: task }),
	});
	assert.equal(direct.status, 403);
	assert.match((await direct.json()).error, /委派令牌不对/u);

	const { call } = mcp(t, forConversation(url, access, 'chat-a'));
	sessions.get('chat-a').state = 'idle';
	const idle = await call('delegate_to_agent', task);
	assert.equal(idle.isError, true);
	assert.match(idle.structuredContent.error.message, /没有在做事/u);

	sessions.get('chat-a').state = 'running';
	desktop.delete('chat-a');
	const fromQQ = await call('delegate_to_agent', task);
	assert.equal(fromQQ.isError, true);
	assert.match(fromQQ.structuredContent.error.message, /不能委派/u);

	desktop.add('chat-a');
	const unknown = await call('delegate_to_agent', { ...task, agentId: 'gemini' });
	assert.equal(unknown.isError, true);
	assert.match(unknown.structuredContent.error.message, /没有打开叫「gemini」的 AI，能委派给：pi、codex/u);
	assert.equal(calls.some(([kind]) => kind === 'start'), false);
});

test('retry: the old task given again by the manager, with its AI and parent; only from this computer', async (t) => {
	const { url, calls, records, sessions } = await serve(t);
	records.set('task-1', { id: 'task-1', parentConversationId: 'chat-a', agentId: 'codex', task: '算一下', status: 'failed' });
	const remote = await fetch(`${url}/api/retainnote/conversations/chat-a/delegations/task-1/retry`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-retainnote-remote': '1' }, body: '{}' });
	assert.equal(remote.status, 403);
	const response = await fetch(`${url}/api/retainnote/conversations/chat-a/delegations/task-1/retry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	assert.equal(response.status, 201);
	assert.deepEqual(await response.json(), { id: 'task-retry', retryOf: 'task-1', status: 'queued' });
	const [, id, parent, target] = calls.find(([kind]) => kind === 'retry');
	assert.equal(id, 'task-1');
	assert.equal(parent, 'chat-a');
	assert.equal(target.agent.id, 'codex');
	assert.equal(target.parentSession, sessions.get('chat-a'));
	const missing = await fetch(`${url}/api/retainnote/conversations/chat-b/delegations/task-1/retry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	assert.equal(missing.status, 404);
});
