import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { DelegationAccess } from '../ai/delegation-access.mjs';
import { createDelegationTools } from '../ai/delegation-tools.mjs';
import { agentDelegationRoutes } from './agent-delegation.mjs';
import { chatModelSetupRoutes } from './chat-model-setup.mjs';
import { AiServices, piProviderOf } from '../ai/ai-services.mjs';
import { AgentModelSettings } from '../ai/agent-model-settings.mjs';
import { AGENT_MODEL_SET, CHAT_MODEL_SETUP, agentModelApproval, chatModelApproval, modelSetupOperations } from '../ai/chat-model-setup.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createSettingsCapability } from '../capabilities/settings.mjs';
import { fakeService } from '../../../../tests/e2e/fake-agents/fake-service.mjs';

// The delegation tools of an AI that has them by the RetainNote MCP (bin/retainnote-mcp.mjs): the real MCP program,
// spoken to as an agent does, against the real routes on a server of the test's own; the manager a stand-in.

const MCP = fileURLToPath(new URL('../../../../bin/retainnote-mcp.mjs', import.meta.url));
const CATALOG = [
	{ id: 'pi', name: 'pi', strength: '读写笔记', paid: true, canDelegate: true },
	{ id: 'codex', name: 'Codex', strength: '写代码', paid: false, canDelegate: true },
];

async function serve(t, { fetch: fetchImpl = async () => assert.fail('Explicit model setup must not make a network request') } = {}) {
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
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-chat-model-setup-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const aiServices = new AiServices(join(folder, 'settings.json'), { fetch: fetchImpl });
	const agentModelSettings = new AgentModelSettings({ home: folder, fetch: fetchImpl });
	const capabilities = new CapabilityRegistry({
		approve: ({ id, context, args }) => [CHAT_MODEL_SETUP, AGENT_MODEL_SET].includes(id)
			&& context.canWriteChatModels()
			&& context.requestApproval({ title: id === CHAT_MODEL_SETUP ? chatModelApproval(args) : agentModelApproval(args) }),
	});
	capabilities.register(createSettingsCapability({ aiServices, modelSetup: modelSetupOperations({ aiServices, agentModelSettings, unmanagedModelAgents: async () => [{ id: 'deepseek-harness', name: 'DeepSeek', why: '由 ACP agent 自己的设置管理', useInstead: 'agents.set_model' }] }) }).capability);
	chatModelSetupRoutes(api, { conversations, delegationAccess: access, capabilities, isDesktopTurn: (session) => desktop.has(session.id) });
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
	return { url: `http://127.0.0.1:${server.address().port}`, access, sessions, desktop, calls, records, aiServices, capabilities };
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

test('a panel Agent configures a model only after its own local confirmation', async (t) => {
	const { url, access, sessions, desktop, aiServices, capabilities } = await serve(t);
	assert.equal(capabilities.listControls('/settings/configure-chat-model')[0].id, CHAT_MODEL_SETUP);
	const { ask, call } = mcp(t, forConversation(url, access, 'chat-a'));
	assert.ok((await ask('tools/list')).result.tools.some(({ name }) => name === 'configure_chat_model'));
	const args = {
		kind: 'pi', name: 'Local Model Relay', baseUrl: 'https://provider.example/v1',
		protocol: 'chat', model: 'model-x', apiKey: 'fixture-secret', contextWindow: 1_048_576, setDefault: true,
	};
	const session = sessions.get('chat-a');
	const asked = [];
	session.askAuthor = async ({ title }) => { asked.push(title); return false; };
	assert.equal((await call('configure_chat_model', args)).isError, true);
	assert.equal((await aiServices.kept()).services.length, 0);
	assert.match(asked[0], /model-x.*provider\.example/u);
	assert.doesNotMatch(asked[0], /fixture-secret/u);
	session.askAuthor = async () => { desktop.delete(session.id); return true; };
	assert.equal((await call('configure_chat_model', args)).isError, true);
	assert.equal((await aiServices.kept()).services.length, 0);
	desktop.add(session.id);
	session.askAuthor = async () => true;
	const saved = await call('configure_chat_model', args);
	assert.equal(saved.isError, false);
	const serviceId = saved.structuredContent.saved;
	assert.deepEqual(await aiServices.last('pi'), { service: serviceId, model: 'model-x' });
	const [service] = (await aiServices.kept()).services;
	assert.equal(piProviderOf(service).models[0].contextWindow, 1_048_576);
	assert.equal(piProviderOf(service).models[0].maxTokens, 16_384);
	assert.doesNotMatch(JSON.stringify([saved, await aiServices.shown(), capabilities.auditLog()]), /fixture-secret/u);
	assert.equal((await call('configure_chat_model', { ...args, setDefault: false })).structuredContent.saved, serviceId);
	const second = await call('configure_chat_model', { ...args, apiKey: 'other-fixture-secret', setDefault: false });
	assert.notEqual(second.structuredContent.saved, serviceId);
	assert.deepEqual(await aiServices.last('pi'), { service: serviceId, model: 'model-x' });
	session.delegatedFrom = { conversationId: 'parent' };
	assert.equal((await call('configure_chat_model', args)).isError, true);
	const other = mcp(t, forConversation(url, access, 'chat-a', 'chat-b'));
	assert.equal((await other.call('configure_chat_model', args)).isError, true);
	const remote = await fetch(url + '/api/retainnote/chat-model-setup', {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-retainnote-remote': '1', 'x-retainnote-delegation-token': access.tokenOf('chat-a') },
		body: JSON.stringify({ conversation: 'chat-a', arguments: args }),
	});
	assert.equal(remote.status, 403);
});

test('one panel approval configures all verified Harnesses from one provider and key', async (t) => {
	const provider = await fakeService({ chat: true, responses: true, anthropic: true, key: 'fixture-secret', keyStyle: 'bearer', models: ['shared-model'] });
	t.after(() => provider.close());
	const { url, access, sessions, aiServices } = await serve(t, { fetch });
	const { call } = mcp(t, forConversation(url, access, 'chat-a'));
	const session = sessions.get('chat-a');
	const args = { name: 'Shared Service', baseUrl: provider.base, apiKey: 'fixture-secret', setDefault: true };
	const approvals = [];
	session.askAuthor = async ({ title }) => {
		approvals.push(title);
		assert.equal(provider.log.length, 0);
		assert.equal((await aiServices.kept()).services.length, 0);
		return true;
	};
	const { isError, structuredContent: result } = await call('configure_chat_model', args);
	assert.equal(isError, false);
	assert.equal(approvals.length, 1);
	assert.match(approvals[0], /Pi .*Claude Code .*Codex/u);
	assert.doesNotMatch(JSON.stringify([approvals, result]), /fixture-secret/u);
	assert.equal(result.model, 'shared-model');
	assert.deepEqual(result.bindings, { pi: 'chat', opencode: 'chat', claude: 'anthropic', codex: 'responses' });
	assert.deepEqual(result.unmanagedAgents, [{ id: 'deepseek-harness', name: 'DeepSeek', why: '由 ACP agent 自己的设置管理', useInstead: 'agents.set_model' }]);
	assert.equal((await aiServices.kept()).services.length, 1);
	for (const kind of Object.keys(result.bindings)) assert.deepEqual(await aiServices.last(kind), { service: result.saved, model: 'shared-model' });
	const claude = await aiServices.start('claude');
	assert.equal(claude.env.ANTHROPIC_AUTH_TOKEN, args.apiKey);
	assert.equal(claude.env.ANTHROPIC_MODEL, result.model);
	assert.equal((await aiServices.start('codex')).env.MODEL_PROVIDER, 'retainnote');
	assert.equal((await aiServices.start('pi')).env.RETAINNOTE_PI_MODEL, `${result.saved}/shared-model`);
	assert.equal(JSON.parse((await aiServices.start('opencode')).env.OPENCODE_CONFIG_CONTENT).model, 'retainnote/shared-model');
});

test('agents.list describes unmanaged model config and agents.set_model requires approval, verifies then writes once', async (t) => {
	const provider = await fakeService({ chat: true, key: 'qwen-secret', models: ['qwen-model'] });
	t.after(() => provider.close());
	const { url, access, sessions, capabilities } = await serve(t, { fetch: async (...args) => {
		const response = await fetch(...args);
		return response;
	} });
	const { ask, call } = mcp(t, forConversation(url, access, 'chat-a'));
	const tools = (await ask('tools/list')).result.tools;
	assert.ok(tools.some(({ name }) => name === 'agents.list'));
	assert.ok(tools.some(({ name }) => name === 'agents.set_model'));
	assert.equal((await call('agents.list', {})).structuredContent.agents[0].id, 'qwen-code');

	const session = sessions.get('chat-a');
	const approvals = [];
	session.askAuthor = async ({ title }) => (approvals.push(title), false);
	const args = { agentId: 'qwen-code', name: 'laoyou', baseUrl: provider.base, apiKey: 'qwen-secret', model: 'qwen-model' };
	assert.equal((await call('agents.set_model', args)).isError, true);
	assert.equal(provider.log.length, 0);
	assert.equal(approvals.length, 1);
	assert.doesNotMatch(approvals[0], /qwen-secret/u);

	session.askAuthor = async ({ title }) => (approvals.push(title), true);
	const configured = await call('agents.set_model', args);
	assert.equal(configured.isError, false);
	assert.equal(configured.structuredContent.verified, true);
	assert.equal(configured.structuredContent.protocol, 'chat');
	assert.doesNotMatch(JSON.stringify([configured, await call('agents.list', {}).then(({ structuredContent }) => structuredContent)]), /qwen-secret/u);
	assert.deepEqual(provider.log.map(({ path }) => path), ['/v1/chat/completions', '/v1/responses']);
	assert.equal((await call('agents.list', {})).structuredContent.agents[0].services[0].default, true);
	assert.equal(capabilities.auditLog().at(-1)?.outcome, 'ok');
});

test('a Chat-only provider binds Pi and OpenCode and leaves the others on their own settings', async (t) => {
	const provider = await fakeService({ chat: true, models: ['chat-model'] });
	t.after(() => provider.close());
	const { url, access, sessions, aiServices } = await serve(t, { fetch });
	const { call } = mcp(t, forConversation(url, access, 'chat-a'));
	const args = { name: 'Chat Service', baseUrl: provider.base, model: 'chat-model', setDefault: true };
	const session = sessions.get('chat-a');
	session.askAuthor = async () => false;
	assert.equal((await call('configure_chat_model', args)).isError, true);
	assert.equal(provider.log.length, 0);
	session.askAuthor = async () => true;
	assert.equal((await call('configure_chat_model', { ...args, anthropicUrl: 'https://different-origin.example' })).isError, true);
	assert.equal(provider.log.length, 0);
	const { structuredContent: result } = await call('configure_chat_model', args);
	assert.deepEqual(result.bindings, { pi: 'chat', opencode: 'chat' });
	assert.deepEqual(result.skipped, ['claude', 'codex']);
	assert.equal(result.checks.responses.code, 'unsupported');
	assert.equal((await aiServices.last('codex')).service, 'codex-own');
	assert.equal((await aiServices.last('claude')).service, 'claude-account');
	assert.deepEqual(provider.log.map(({ method }) => method), ['POST', 'POST', 'POST']);
	const failed = await call('configure_chat_model', { ...args, model: 'missing-model' });
	assert.equal(failed.structuredContent.code, 'no_verified_protocol');
	assert.equal(failed.structuredContent.saved, null);
	assert.equal((await aiServices.kept()).services.length, 1);
});

test('an AI by the RetainNote MCP has the delegation tools and lists the AIs to choose from', async (t) => {
	const { url, access } = await serve(t);
	const { ask } = mcp(t, forConversation(url, access, 'chat-a'));
	const init = (await ask('initialize', { protocolVersion: '2025-06-18' })).result;
	assert.match(init.instructions, /delegate_to_agent/u);
	const names = (await ask('tools/list')).result.tools.map((tool) => tool.name);
	for (const name of ['delegate_to_agent', 'get_delegation_status', 'cancel_delegation', 'search_pages', 'read_page', 'read_database', 'create_page', 'set_row_props', 'edit_database']) assert.ok(names.includes(name), name);
	for (const name of ['control_write', 'publish_page', 'commit_page', 'notes.create', 'notes.update']) assert.equal(names.includes(name), false, name);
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
	for (const name of ['delegate_to_agent', 'create_page', 'edit_page']) assert.equal(names.includes(name), false, name);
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

test('an AI’s own timers by the MCP: set in its conversation (a 定时任务), listed, cancelled; not while the conversation is not at work', async (t) => {
	const { Automations } = await import('../ai/automations.mjs');
	const { createTimerTools } = await import('../ai/timer-tools.mjs');
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-mcp-timers-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const automations = new Automations({ file: join(folder, 'automations.json'), dispatch: async () => ({ status: 'succeeded' }) });
	const access = new DelegationAccess();
	const sessions = new Map([['chat-a', { id: 'chat-a', state: 'running', agent: { id: 'claude', name: 'Claude' }, items: [] }]]);
	const conversations = {
		get(id) {
			const session = sessions.get(id);
			if (!session) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return session;
		},
	};
	const api = new RetainNoteApi();
	agentDelegationRoutes(api, { conversations, delegations: {}, panel: { agents: async () => [] }, delegationAccess: access, delegationToolsFor: async (session) => createTimerTools({ automations, session }) });
	const server = createServer((request, response) => void api.handle(request, response).then((handled) => handled || response.writeHead(404).end()));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise((resolve) => {
		server.close(resolve);
		server.closeAllConnections();
	}));
	const url = `http://127.0.0.1:${server.address().port}`;
	const { ask, call } = mcp(t, forConversation(url, access, 'chat-a'));
	const names = (await ask('tools/list')).result.tools.map((tool) => tool.name);
	for (const name of ['set_timer', 'list_timers', 'cancel_timer']) assert.ok(names.includes(name), name);

	const set = await call('set_timer', { name: '看计算', instruction: '看看计算算完没有', schedule: { kind: 'once', in_minutes: 30 } });
	assert.equal(set.isError, false, JSON.stringify(set));
	const { id } = set.structuredContent.timer;
	const task = await automations.get(id);
	assert.equal(task.timer.conversation, 'chat-a');
	assert.equal(task.agent, 'claude');
	assert.equal((await call('list_timers', {})).structuredContent.timers[0].id, id);
	assert.equal((await call('cancel_timer', { id })).isError, false);
	assert.deepEqual((await automations.list()).tasks, []);

	// Not at work: refused, nothing set.
	sessions.get('chat-a').state = 'idle';
	const refused = await call('set_timer', { name: '看计算', instruction: '看看', schedule: { kind: 'once', in_minutes: 30 } });
	assert.equal(refused.isError, true);
	assert.match(refused.structuredContent.error.message, /没有在做事/u);
	assert.deepEqual((await automations.list()).tasks, []);
	// Another conversation's token: no timer tools at all.
	const other = mcp(t, forConversation(url, access, 'chat-a', 'chat-x'));
	assert.match((await other.ask('tools/call', { name: 'list_timers', arguments: {} })).error.message, /没有这个工具/u);
});
