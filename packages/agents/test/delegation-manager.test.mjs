import assert from 'node:assert/strict';
import test from 'node:test';

import { DelegationManager } from '../delegation-manager.mjs';

class MemoryStore {
	rows = new Map();

	async create(record) {
		const existing = [...this.rows.values()].find((row) => row.parentConversationId === record.parentConversationId && row.idempotencyKey === record.idempotencyKey);
		if (existing) {
			assert.deepEqual(taskPayload(existing), taskPayload(record));
			return structuredClone(existing);
		}
		this.rows.set(record.id, structuredClone(record));
		return structuredClone(record);
	}

	async get(id, parentId) {
		const row = this.rows.get(id);
		return row && (!parentId || row.parentConversationId === parentId) ? structuredClone(row) : null;
	}

	async list(parentId) {
		return [...this.rows.values()].filter((row) => !parentId || row.parentConversationId === parentId).map((row) => structuredClone(row));
	}

	async listEvents(id, parentId, options) {
		if (!this.rows.has(id) || this.rows.get(id).parentConversationId !== parentId) return [];
		return [{ id, parentId, options }];
	}

	async update(id, parentId, patch) {
		const row = this.rows.get(id);
		if (!row || row.parentConversationId !== parentId) throw Object.assign(new Error('not found'), { statusCode: 404 });
		const next = { ...row, ...structuredClone(patch), id: row.id, parentConversationId: row.parentConversationId, idempotencyKey: row.idempotencyKey, createdAt: row.createdAt, revision: row.revision + 1 };
		this.rows.set(id, next);
		return structuredClone(next);
	}
}

class FakeSession {
	constructor(id, { state = 'idle', items = [] } = {}) {
		this.id = id;
		this.agent = { id: 'codex', name: 'Codex' };
		this.cwd = '/workspace';
		this.slug = 'note-a';
		this.shellSandbox = false;
		this.state = state;
		this.items = items;
		this.listeners = new Set();
		this.cancelCalls = 0;
		this.closed = false;
	}

	subscribe(listener) {
		this.listeners.add(listener);
		listener({ type: 'all' });
		return () => this.listeners.delete(listener);
	}

	prompt(text) {
		this.promptText = text;
		this.state = 'running';
		this.items.push({ kind: 'user', id: `user-${this.id}`, text, turn: { startedAt: Date.now() } });
		this.emit();
	}

	complete(text = '完成') {
		const user = this.items.findLast((item) => item.kind === 'user');
		user.turn = { ...user.turn, endedAt: Date.now(), ended: 'done' };
		this.items.push({ kind: 'message', id: `message-${this.id}`, text });
		this.state = 'idle';
		this.emit();
	}

	cancel() {
		this.cancelCalls += 1;
		const user = this.items.findLast((item) => item.kind === 'user');
		if (user?.turn && !user.turn.endedAt) user.turn = { ...user.turn, endedAt: Date.now(), ended: 'stopped' };
		this.state = 'idle';
		this.emit();
	}

	close() {
		this.closed = true;
		this.state = 'closed';
		this.emit();
	}

	emit() {
		for (const listener of this.listeners) listener({ type: 'session' });
	}
}

class FakeSessions {
	children = new Map();
	starts = [];
	startGate = null;

	async start(options) {
		this.starts.push(options);
		const id = `child-${this.starts.length}`;
		if (this.startGate) await this.startGate;
		const child = new FakeSession(id);
		child.agent = options.agent;
		child.cwd = options.cwd;
		child.slug = options.slug;
		child.shellSandbox = options.shellSandbox;
		this.children.set(child.id, child);
		return child;
	}

	async find(id) {
		const found = this.children.get(id);
		if (!found) throw Object.assign(new Error('not found'), { statusCode: 404 });
		return found;
	}
}

const payloadOf = ({ agentId, task, contextRefs = [], depth = 1 }) => ({ agentId, task, contextRefs, depth });
const agent = { id: 'codex', name: 'Codex', acp: 'codex-acp' };
const parent = (id = 'parent-1', extra = {}) => ({ id, cwd: '/workspace', slug: 'note-a', shellSandbox: false, ...extra });

function setup(options = {}) {
	const store = options.store ?? new MemoryStore();
	const sessions = options.sessions ?? new FakeSessions();
	let id = 0;
	const manager = new DelegationManager({
		sessions,
		store,
		startAgent: options.startAgent ?? (async (target) => ({ agent: target, cwd: '/ignored', env: { RETAINNOTE_NOTES_DIR: '/notes' }, models: null, shellSandbox: false })),
		resolveContextRefs: options.resolveContextRefs,
		wakeSession: options.wakeSession ?? ((childId) => sessions.find(childId)),
		maxChildren: options.maxChildren,
		maxDepth: options.maxDepth,
		startupTiming: options.startupTiming,
		now: () => '2026-11-30T12:00:00.000Z',
		makeId: () => `task-${++id}`,
	});
	return { manager, store, sessions };
}

async function waitFor(check) {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const value = await check();
		if (value) return value;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error('timed out waiting for delegated task');
}

test('start returns a task before child startup completes, then tracks its persisted child result', async () => {
	const { manager, store, sessions } = setup();
	let releaseStart;
	sessions.startGate = new Promise((resolve) => { releaseStart = resolve; });
	const task = await manager.start({ parentSession: parent(), agent, task: 'Review the error handling', idempotencyKey: 'call-1' });
	assert.equal(task.status, 'queued');
	assert.equal(sessions.starts.length, 1);
	assert.equal(sessions.starts[0].cwd, '/workspace');
	assert.equal(sessions.starts[0].slug, 'note-a');
	assert.equal(sessions.starts[0].listed, true);
	releaseStart();
	const child = await waitFor(() => sessions.children.get('child-1'));
	assert.match(child.promptText, /Review the error handling/u);
	assert.match(child.promptText, /看不到父对话的历史/u);
	assert.deepEqual(child.items[0].context, undefined);
	child.complete('已检查异常映射。');
	const completed = await waitFor(async () => {
		const found = await store.get(task.id, 'parent-1');
		return found?.status === 'completed' ? found : null;
	});
	assert.equal(completed.childConversationId, child.id);
	assert.equal(completed.result, '已检查异常映射。');
	assert.equal(completed.depth, 1);
});

test('an unresolved child permission changes the task to blocked and back to running', async () => {
	const { manager, store, sessions } = setup();
	const task = await manager.start({ parentSession: parent(), agent, task: 'Ask before running', idempotencyKey: 'blocked' });
	const child = await waitFor(() => sessions.children.get('child-1'));
	const permission = { kind: 'permission', id: 'permission-1', title: 'Run command?', options: [], chosen: null };
	child.items.push(permission);
	child.emit();
	assert.equal((await waitFor(async () => (await store.get(task.id, 'parent-1'))?.status === 'blocked' ? 'blocked' : null)), 'blocked');
	permission.chosen = 'allow';
	child.items.splice(child.items.indexOf(permission), 1);
	child.emit();
	assert.equal((await waitFor(async () => (await store.get(task.id, 'parent-1'))?.status === 'running' ? 'running' : null)), 'running');
});

test('parallel children use independent ACP sessions and are bounded per parent', async () => {
	const { manager, sessions } = setup({ maxChildren: 2 });
	const first = await manager.start({ parentSession: parent(), agent, task: 'Inspect A', idempotencyKey: 'a' });
	const second = await manager.start({ parentSession: parent(), agent, task: 'Inspect B', idempotencyKey: 'b' });
	assert.notEqual(first.id, second.id);
	await waitFor(() => sessions.children.size === 2);
	await assert.rejects(manager.start({ parentSession: parent(), agent, task: 'Inspect C', idempotencyKey: 'c' }), /最多同时运行/u);
	assert.equal(sessions.starts.length, 2);
});

test('idempotency returns the same task and rejects reusing its key with another payload', async () => {
	const { manager, sessions } = setup();
	const first = await manager.start({ parentSession: parent(), agent, task: 'Inspect A', idempotencyKey: 'retry-1' });
	const retry = await manager.start({ parentSession: parent(), agent, task: 'Inspect A', idempotencyKey: 'retry-1' });
	assert.equal(retry.id, first.id);
	await assert.rejects(manager.start({ parentSession: parent(), agent, task: 'Inspect B', idempotencyKey: 'retry-1' }), /幂等键/u);
	await waitFor(() => sessions.children.size === 1);
	assert.equal(sessions.starts.length, 1);
});

test('status and cancellation are scoped to the parent and cancel only the selected child', async () => {
	const { manager, sessions } = setup();
	const first = await manager.start({ parentSession: parent(), agent, task: 'Inspect A', idempotencyKey: 'a' });
	const second = await manager.start({ parentSession: parent(), agent, task: 'Inspect B', idempotencyKey: 'b' });
	await waitFor(() => sessions.children.size === 2);
	assert.equal(await manager.get(first.id, 'other-parent'), null);
	await assert.rejects(manager.cancel(first.id, 'other-parent'), /没有这个委派任务/u);
	const cancelled = await manager.cancel(first.id, 'parent-1');
	assert.equal(cancelled.status, 'cancelled');
	assert.equal(sessions.children.get('child-1').cancelCalls, 1);
	assert.equal(sessions.children.get('child-2').cancelCalls, 0);
	assert.equal((await manager.get(second.id, 'parent-1')).status, 'running');
});

test('delegation event reads are scoped to the parent and preserve pagination options', async () => {
	const { manager, store } = setup();
	await store.create({
		id: 'task-1', parentConversationId: 'parent-1', childConversationId: null, agentId: 'codex', task: 'Inspect a bounded task event history',
		idempotencyKey: 'events', contextRefs: [], depth: 1, status: 'queued', revision: 1,
		createdAt: '2026-11-30T12:00:00.000Z', updatedAt: '2026-11-30T12:00:00.000Z', startedAt: null, endedAt: null,
	});
	await assert.rejects(manager.listEvents('', 'parent-1'), /缺少委派任务/u);
	assert.deepEqual(await manager.listEvents('task-1', 'parent-1', { beforeId: 7, limit: 20 }), [
		{ id: 'task-1', parentId: 'parent-1', options: { beforeId: 7, limit: 20 } },
	]);
	assert.deepEqual(await manager.listEvents('task-1', 'other-parent'), []);
});

test('cancellation racing child startup prevents the child prompt from being sent', async () => {
	const sessions = new FakeSessions();
	let releaseStart;
	sessions.startGate = new Promise((resolve) => { releaseStart = resolve; });
	const { manager, store } = setup({ sessions });
	const task = await manager.start({ parentSession: parent(), agent, task: 'Cancel during setup', idempotencyKey: 'cancel-race' });
	const cancelled = await manager.cancel(task.id, 'parent-1');
	assert.equal(cancelled.status, 'cancelled');
	releaseStart();
	await waitFor(() => sessions.children.size === 1);
	await new Promise((resolve) => setTimeout(resolve, 10));
	const child = sessions.children.get('child-1');
	assert.equal(child.promptText, undefined);
	assert.equal(child.closed, true);
	assert.equal((await store.get(task.id, 'parent-1')).status, 'cancelled');
});

test('delegated startups share two permits, queue per Agent, and skip cancelled entries', async (t) => {
	const timings = [];
	const { manager, sessions } = setup({ startupTiming: (event) => timings.push(event) });
	t.after(() => manager.close());
	const { promise, resolve } = Promise.withResolvers();
	sessions.startGate = promise;
	const other = { ...agent, id: 'claude' };
	const third = { ...agent, id: 'opencode' };
	const start = (target, key) => manager.start({ parentSession: parent(), agent: target, task: key, idempotencyKey: key });
	const first = await start(agent, 'first');
	const cancelled = await start(agent, 'cancel while waiting');
	const second = await start(other, 'second');
	const thirdTask = await start(third, 'third');
	assert.deepEqual(sessions.starts.map(({ agent }) => agent.id), ['codex', 'claude']);
	assert.equal((await start(agent, 'cancel while waiting')).id, cancelled.id);
	assert.equal((await manager.cancel(cancelled.id, 'parent-1')).status, 'cancelled');
	resolve();
	await waitFor(async () => (await manager.get(thirdTask.id, 'parent-1')).status === 'running');
	assert.deepEqual(sessions.starts.map(({ agent }) => agent.id), ['codex', 'claude', 'opencode']);
	assert.equal((await manager.get(first.id, 'parent-1')).status, 'running');
	assert.equal((await manager.get(second.id, 'parent-1')).status, 'running');
	assert.deepEqual(timings.map(({ agentId, stage, outcome }) => [agentId, stage, outcome]), [
		['codex', 'queue_wait', 'started'], ['claude', 'queue_wait', 'started'], ['codex', 'queue_wait', 'cancelled'], ['opencode', 'queue_wait', 'started'],
	]);
});

test('recovery wakes the original child and never starts a replacement', async () => {
	const store = new MemoryStore();
	const sessions = new FakeSessions();
	const child = new FakeSession('saved-child', { state: 'idle', items: [
		{ kind: 'user', id: 'saved-user', text: 'Review A', turn: { startedAt: 1, endedAt: 2, ended: 'done' } },
		{ kind: 'message', id: 'saved-message', text: 'Recovered result' },
	] });
	sessions.children.set(child.id, child);
	await store.create({
		id: 'persisted-task', parentConversationId: 'parent-1', childConversationId: child.id,
		agentId: 'codex', task: 'Review A', contextRefs: [], depth: 1, status: 'running',
		createdAt: '2026-11-30T11:00:00.000Z', updatedAt: '2026-11-30T11:00:00.000Z', startedAt: '2026-11-30T11:00:00.000Z', endedAt: null,
		idempotencyKey: 'persisted', result: '', error: '', revision: 0,
	});
	const { manager } = setup({ store, sessions });
	await manager.recover();
	assert.equal(sessions.starts.length, 0);
	assert.equal((await store.get('persisted-task', 'parent-1')).status, 'completed');
	assert.equal((await store.get('persisted-task', 'parent-1')).result, 'Recovered result');
});

test('explicit context refs require a resolver and the inherited sandbox cannot be weakened', async () => {
	const noResolver = setup();
	const task = await noResolver.manager.start({ parentSession: parent(), agent, task: 'Read the citation', idempotencyKey: 'ctx', contextRefs: ['note://abc'] });
	const failed = await waitFor(async () => {
		const found = await noResolver.store.get(task.id, 'parent-1');
		return found?.status === 'failed' ? found : null;
	});
	assert.match(failed.error, /上下文解析器/u);
	assert.equal(noResolver.sessions.starts.length, 0);

	const protectedParent = parent('parent-safe', { shellSandbox: true });
	const unsafe = setup({ startAgent: async (target) => ({ agent: target, env: {}, shellSandbox: false }) });
	const denied = await unsafe.manager.start({ parentSession: protectedParent, agent, task: 'Run a script', idempotencyKey: 'sandbox' });
	const blocked = await waitFor(async () => {
		const found = await unsafe.store.get(denied.id, 'parent-safe');
		return found?.status === 'failed' ? found : null;
	});
	assert.match(blocked.error, /命令沙箱/u);
	assert.equal(unsafe.sessions.starts.length, 0);
});

test('delegation nesting is bounded using the durable child-parent relationship', async () => {
	const store = new MemoryStore();
	const sessions = new FakeSessions();
	await store.create({
		id: 'outer-task', parentConversationId: 'root', childConversationId: 'child-parent', agentId: 'codex', task: 'Outer', contextRefs: [], depth: 2, status: 'running',
		createdAt: '2026-11-30T11:00:00.000Z', updatedAt: '2026-11-30T11:00:00.000Z', startedAt: null, endedAt: null,
		idempotencyKey: 'outer', result: '', error: '', revision: 0,
	});
	const { manager } = setup({ store, sessions, maxDepth: 2 });
	await assert.rejects(manager.start({ parentSession: parent('child-parent'), agent, task: 'Nested', idempotencyKey: 'nested' }), /嵌套 2 层/u);
	assert.equal(sessions.starts.length, 0);
});

function taskPayload(record) {
	return { agentId: record.agentId, task: record.task, contextRefs: record.contextRefs ?? [], depth: record.depth ?? 1 };
}
