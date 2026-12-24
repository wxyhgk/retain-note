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

	prompt(text, context, options) {
		this.promptText = text;
		this.promptOptions = options;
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

	answer(id, option) {
		const item = this.items.find((entry) => entry.id === id);
		item.chosen = option ?? 'cancelled';
		this.answered = [...(this.answered ?? []), [id, option]];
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
		child.readOnly = options.env?.RETAINNOTE_READ_ONLY === '1';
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
		maxActive: options.maxActive,
		maxTokens: options.maxTokens,
		askFirst: options.askFirst,
		canHandoff: options.canHandoff,
		allDone: options.allDone,
		startupTiming: options.startupTiming,
		now: () => '2026-11-30T12:00:00.000Z',
		makeId: () => `task-${++id}`,
	});
	return { manager, store, sessions };
}

async function waitFor(check) {
	for (let attempt = 0; attempt < 350; attempt += 1) {
		const value = await check();
		if (value) return value;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error('timed out waiting for delegated task');
}

test('the local author can schedule one bounded handoff, merging simultaneous reports without polling the model', async (t) => {
	const { sessions, manager } = setup({ canHandoff: () => true });
	t.after(() => manager.close());
	const user = new FakeSession('owner');
	user.prompt('Compare both');
	sessions.children.set(user.id, user);
	const first = await manager.start({ parentSession: user, agent, task: 'Evidence', idempotencyKey: 'a' });
	const second = await manager.start({ parentSession: user, agent, task: 'Alternatives', idempotencyKey: 'b' });
	const markers = await Promise.all([first, second].map((task) => manager.handoff.request(task.id, user.id, true)));
	assert.equal(markers[0].id, markers[1].id);
	await waitFor(() => sessions.children.get('child-2')?.state === 'running');
	sessions.children.get('child-1').complete('Answer one ' + 'x'.repeat(5000));
	sessions.children.get('child-2').complete('Answer two ' + 'y'.repeat(5000));
	await new Promise((resolve) => setTimeout(resolve, 400));
	assert.equal(user.promptText, 'Compare both');
	user.complete('Main answer');
	await waitFor(async () => (await manager.get(first.id, user.id)).handoff === 'sent');
	assert.equal(user.promptOptions.via, 'delegation-summary');
	const [report] = user.promptOptions.pastes;
	assert.match(report, /Answer one/u);
	assert.match(report, /Answer two/u);
	assert.ok(report.length < 9000);
	assert.equal((await manager.handoff.request(second.id, user.id, true)).handoff, 'sent');
	assert.equal(user.items.filter((item) => item.kind === 'user').length, 2);
});

test('summary stays opt-in, cancellation and user queue take precedence, restart does not replay', async (t) => {
	const { sessions, manager, store } = setup({ canHandoff: () => true });
	t.after(() => manager.close());
	const user = new FakeSession('owner');
	user.prompt('Inspect');
	user.complete();
	sessions.children.set(user.id, user);
	const task = await manager.start({ parentSession: user, agent, task: 'Check', idempotencyKey: 'a' });
	await waitFor(() => sessions.children.get('child-1')?.state === 'running');
	sessions.children.get('child-1').complete('Done');
	await waitFor(async () => (await manager.get(task.id, user.id)).status === 'completed');
	assert.equal((await manager.get(task.id, user.id)).handoff, undefined);
	await assert.rejects(manager.handoff.request(task.id, 'wrong', true), { statusCode: 404 });
	await manager.handoff.request(task.id, user.id, true);
	assert.equal((await manager.handoff.request(task.id, user.id, false)).handoff, 'cancelled');
	user.queuedPrompts = [{ text: 'Next question' }];
	await manager.handoff.request(task.id, user.id, true);
	await waitFor(async () => (await manager.get(task.id, user.id)).handoff === 'paused');
	user.queuedPrompts = [];
	await manager.handoff.request(task.id, user.id, true);
	manager.close();
	const next = setup({ sessions, store, canHandoff: () => true }).manager;
	t.after(() => next.close());
	await next.recover();
	assert.equal((await next.get(task.id, user.id)).handoff, 'paused');
	await store.update(task.id, user.id, { handoff: 'sending' });
	await next.recover();
	assert.equal((await next.handoff.request(task.id, user.id, true)).handoff, 'uncertain');
	assert.equal(user.promptText, 'Inspect');
});

test('a follow-up reuses only the same child and stays read-only, even when retried', async (t) => {
	const { sessions, manager } = setup();
	t.after(() => manager.close());
	const user = parent('owner', { items: [{ kind: 'user', id: 'turn' }] });
	const original = await manager.start({ parentSession: user, agent, task: 'List sources', readOnly: true, idempotencyKey: 'a' });
	await waitFor(() => sessions.children.get('child-1')?.state === 'running');
	const child = sessions.children.get('child-1');
	child.items.at(-1).turn.usage = { input: 123, output: 42 };
	child.complete('Source A');
	await waitFor(async () => (await manager.get(original.id, user.id)).status === 'completed');
	await assert.rejects(manager.followUp(original.id, parent('other'), agent, 'More', 'next'), { statusCode: 404 });
	const question = () => manager.followUp(original.id, user, agent, 'Explain source A', 'next');
	const [next, same] = await Promise.all([question(), question()]);
	assert.equal(next.id, same.id);
	assert.equal(next.readOnly, true);
	await waitFor(() => child.state === 'running');
	await assert.rejects(manager.followUp(original.id, user, agent, 'Duplicate', 'third'), { statusCode: 409 });
	assert.match(child.promptText, /这次只读/u);
	assert.match(child.promptText, /Explain source A/u);
	assert.equal(sessions.starts.length, 1);
	child.items.at(-1).turn.usage = { input: 11, output: 4 };
	child.complete('Explanation');
	await waitFor(async () => (await manager.get(next.id, user.id)).status === 'completed');
	assert.equal((await manager.get(next.id, user.id)).result, 'Explanation');
	assert.equal((await manager.get(next.id, user.id)).usage.input, 11);
	assert.equal((await manager.get(original.id, user.id)).usage.input, 123);
	assert.equal((await manager.get(original.id, user.id)).result, 'Source A');
});

test('an explicit retry of a stopped follow-up reuses the same child and a silent turn never repeats its previous answer', async (t) => {
	const { sessions, manager } = setup();
	t.after(() => manager.close());
	const user = parent('owner', { items: [{ kind: 'user', id: 'turn' }] });
	const original = await manager.start({ parentSession: user, agent, task: 'List sources', readOnly: true, idempotencyKey: 'a' });
	await waitFor(() => sessions.children.get('child-1')?.state === 'running');
	const child = sessions.children.get('child-1');
	child.complete('Original answer');
	await waitFor(async () => (await manager.get(original.id, user.id)).status === 'completed');
	const followUp = await manager.followUp(original.id, user, agent, 'Explain source A', 'next');
	await waitFor(() => child.state === 'running');
	await manager.cancel(followUp.id, user.id);
	const retry = await manager.retry(followUp.id, user.id, { parentSession: user, agent });
	await waitFor(() => child.state === 'running');
	assert.equal(child.delegatedFrom.delegationId, retry.id);
	assert.equal(sessions.starts.length, 1);
	child.items.at(-1).turn = { endedAt: Date.now(), ended: 'done' };
	child.state = 'idle';
	child.emit();
	await waitFor(async () => (await manager.get(retry.id, user.id)).status === 'completed');
	assert.equal((await manager.get(retry.id, user.id)).result, '');
});

test('a follow-up rejects a changed child or a lost read-only guard without sending a question', async (t) => {
	const { sessions, manager } = setup();
	t.after(() => manager.close());
	const user = parent('owner', { items: [{ kind: 'user', id: 'turn' }] });
	const original = await manager.start({ parentSession: user, agent, task: 'List sources', readOnly: true, idempotencyKey: 'a' });
	await waitFor(() => sessions.children.get('child-1')?.state === 'running');
	const child = sessions.children.get('child-1');
	child.complete('Source A');
	await waitFor(async () => (await manager.get(original.id, user.id)).status === 'completed');
	child.readOnly = false;
	const unsafe = await manager.followUp(original.id, user, agent, 'More', 'next');
	await waitFor(async () => (await manager.get(unsafe.id, user.id)).status === 'failed');
	assert.equal(child.items.length, 2);
	child.readOnly = true;
	child.prompt('Independent author turn');
	child.complete('Private answer');
	const changed = await manager.followUp(original.id, user, agent, 'More', 'different');
	await waitFor(async () => (await manager.get(changed.id, user.id)).status === 'failed');
	assert.equal(child.items.length, 4);
});

test('cancelling a branch also clears its waiting paid grandchildren but never a sibling', async (t) => {
	const { sessions, manager } = setup({ askFirst: (target) => target.id === 'paid' });
	t.after(() => manager.close());
	const root = parent();
	const first = await manager.start({ parentSession: root, agent, task: 'Check section one', idempotencyKey: 'a' });
	const sibling = await manager.start({ parentSession: root, agent, task: 'Collect data', idempotencyKey: 'b' });
	await waitFor(() => sessions.children.get('child-1')?.state === 'running');
	const parentSession = sessions.children.get('child-1');
	const nested = await manager.start({ parentSession, agent: { id: 'paid' }, task: 'Verify citations', idempotencyKey: 'nested' });
	assert.equal(nested.approval, 'waiting');
	await manager.cancel(first.id, root.id);
	assert.equal((await manager.approve(nested.id, parentSession.id)).status, 'cancelled');
	assert.equal((await manager.get(sibling.id, root.id)).status, 'running');
	assert.equal(sessions.starts.length, 2);
});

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
	for (const changes of [{ model: { value: 'other' } }, { readOnly: true }, { role: 'inspect units' }]) {
		await assert.rejects(manager.start({ parentSession: parent(), agent, task: 'Inspect A', idempotencyKey: 'retry-1', ...changes }), { statusCode: 409 });
	}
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
	await assert.rejects(manager.start({ parentSession: parent('child-parent'), agent, task: 'Nested', idempotencyKey: 'nested' }), /最多 2 层/u);
	assert.equal(sessions.starts.length, 0);
});

test('each change of a task is told to those following, and what its child used is written back to it', async () => {
	const { manager, sessions } = setup();
	const seen = [];
	const stop = manager.subscribe((record) => seen.push(record));
	const parentSession = parent('parent-1', { items: [{ kind: 'user', id: 'asked-1', text: '分头查' }] });
	const task = await manager.start({ parentSession, agent, task: 'Inspect usage', idempotencyKey: 'usage' });
	const child = await waitFor(() => sessions.children.get('child-1'));
	await waitFor(() => seen.some((record) => record.status === 'running'));
	const user = child.items.findLast((item) => item.kind === 'user');
	user.turn.usage = { input: 1200, output: 300, cacheRead: 5000, cacheWrite: 0, cost: { amount: 0.42, currency: 'USD' } };
	child.complete('查完了');
	const done = await waitFor(() => seen.find((record) => record.status === 'completed'));
	stop();
	assert.deepEqual(seen.map((record) => record.status).filter((status, at, all) => status !== all[at - 1]), ['queued', 'running', 'completed']);
	assert.equal(done.id, task.id);
	assert.equal(done.parentItemId, 'asked-1');
	assert.equal(done.origin, 'agent');
	assert.equal(done.agentName, 'Codex');
	assert.deepEqual(done.usage, { input: 1200, output: 300, cacheRead: 5000, cacheWrite: 0, cost: { amount: 0.42, currency: 'USD' } });
	assert.match(done.sent, /ai\/delegations\/task-1\//u);
	assert.deepEqual(child.delegatedFrom, { conversationId: 'parent-1', delegationId: task.id });
});

test('a read-only task only reads: its agent told so, what it asks leave for refused, never blocked', async () => {
	const { manager, store, sessions } = setup();
	const task = await manager.start({ parentSession: parent(), agent, task: 'Look only', idempotencyKey: 'look', origin: 'author', readOnly: true });
	const child = await waitFor(() => sessions.children.get('child-1')?.promptText && sessions.children.get('child-1'));
	assert.equal(sessions.starts[0].env.RETAINNOTE_READ_ONLY, '1');
	assert.match(child.promptText, /这次只读/u);
	child.items.push({ kind: 'permission', id: 'leave-1', title: 'rm -rf', options: [], chosen: null });
	child.emit();
	await waitFor(() => child.answered?.length === 1);
	assert.deepEqual(child.answered, [['leave-1', null]]);
	assert.equal((await store.get(task.id, 'parent-1')).status, 'running');
	assert.equal((await store.get(task.id, 'parent-1')).origin, 'author');
});

test('no more than so many tasks run at once across all parents', async () => {
	const { manager, sessions } = setup({ maxActive: 2 });
	await manager.start({ parentSession: parent('p1'), agent, task: 'A', idempotencyKey: 'a' });
	await manager.start({ parentSession: parent('p2'), agent: { ...agent, id: 'claude' }, task: 'B', idempotencyKey: 'b' });
	await assert.rejects(manager.start({ parentSession: parent('p3'), agent, task: 'C', idempotencyKey: 'c' }), (error) => error.statusCode === 429);
	await waitFor(() => sessions.children.size === 2);
});

test('a task past its token limit is stopped and said why', async () => {
	const { manager, store, sessions } = setup({ maxTokens: 1000 });
	const task = await manager.start({ parentSession: parent(), agent, task: 'Use a lot', idempotencyKey: 'lot' });
	const child = await waitFor(() => sessions.children.get('child-1'));
	child.usage = { used: 5000, size: 200000, cost: null };
	child.emit();
	const failed = await waitFor(async () => {
		const found = await store.get(task.id, 'parent-1');
		return found?.status === 'failed' ? found : null;
	});
	assert.match(failed.error, /超过一个子任务的上限/u);
	assert.equal(failed.usage.context, 5000);
	assert.equal(child.cancelCalls, 1);
});

test('a paid AI an AI delegated to waits for the author before it starts; the author’s own do not', async () => {
	const { manager, store, sessions } = setup({ askFirst: async (target) => target.id === 'codex' });
	const task = await manager.start({ parentSession: parent(), agent, task: 'Costs money', idempotencyKey: 'paid' });
	assert.equal(task.approval, 'waiting');
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(sessions.starts.length, 0);
	assert.equal((await manager.start({ parentSession: parent(), agent, task: 'Costs money', idempotencyKey: 'paid' })).id, task.id);
	const approved = await manager.approve(task.id, 'parent-1');
	assert.equal(approved.approval, 'approved');
	await waitFor(async () => (await store.get(task.id, 'parent-1')).status === 'running');
	const mine = await manager.start({ parentSession: parent(), agent, task: 'Asked by the author', idempotencyKey: 'mine', origin: 'author' });
	assert.equal(mine.approval, undefined);
});

test('a status check can wait for a task to be over, and says at once when one is', async () => {
	const { manager, sessions } = setup();
	const task = await manager.start({ parentSession: parent(), agent, task: 'Wait for me', idempotencyKey: 'wait' });
	const child = await waitFor(() => sessions.children.get('child-1'));
	await waitFor(async () => (await manager.get(task.id, 'parent-1')).status === 'running');
	const quick = await manager.wait([task.id], 'parent-1', undefined);
	assert.equal(quick[0].status, 'running');
	const began = Date.now();
	const waiting = manager.wait([task.id], 'parent-1', 5000);
	setTimeout(() => child.complete('好了'), 30);
	const [over] = await waiting;
	assert.equal(over.status, 'completed');
	assert.ok(Date.now() - began < 2000);
});

test('once all tasks of a turn are over, the host is told once', async () => {
	const told = [];
	const { manager, sessions } = setup({ allDone: (parentId, turn, records) => told.push([parentId, turn, records.map((record) => record.status)]) });
	const parentSession = parent('parent-1', { items: [{ kind: 'user', id: 'asked-2', text: '比一比' }] });
	await manager.start({ parentSession, agent, task: 'One', idempotencyKey: 'one' });
	await manager.start({ parentSession, agent: { ...agent, id: 'claude' }, task: 'Two', idempotencyKey: 'two' });
	await waitFor(() => sessions.children.size === 2);
	await waitFor(() => [...sessions.children.values()].every((child) => child.promptText));
	sessions.children.get('child-1').complete('一');
	await new Promise((resolve) => setTimeout(resolve, 30));
	assert.equal(told.length, 0);
	sessions.children.get('child-2').complete('二');
	await waitFor(() => told.length === 1);
	assert.deepEqual(told, [['parent-1', 'asked-2', ['completed', 'completed']]]);
});

function taskPayload(record) {
	return { agentId: record.agentId, task: record.task, contextRefs: record.contextRefs ?? [], depth: record.depth ?? 1 };
}

/** A child's turn gone wrong, as its agent said it. */
function failTurn(child, message) {
	const user = child.items.findLast((item) => item.kind === 'user');
	user.turn = { ...user.turn, endedAt: Date.now(), ended: 'failed' };
	child.items.push({ kind: 'error', id: `error-${child.id}`, message });
	child.state = 'idle';
	child.emit();
}

const ended = (store, id, parentId = 'parent-1') => waitFor(async () => {
	const found = await store.get(id, parentId);
	return found && !['queued', 'running', 'blocked'].includes(found.status) ? found : null;
});

const claude = { id: 'claude', name: 'Claude', acp: 'claude-agent-acp' };
const pi = { id: 'pi', name: 'pi', acp: 'pi-acp' };

test('any AI delegates to any other, or to its own kind side by side; a 子 AI does not hand work back up its chain', async () => {
	const { manager, store, sessions } = setup({ maxDepth: 3 });
	const root = parent('parent-1', { agent: { id: 'claude', name: 'Claude' } });
	// Claude → two Claude side by side, and Codex.
	const twin = await manager.start({ parentSession: root, agent: claude, task: '查 A 部分的文献', idempotencyKey: 'twin-a' });
	await manager.start({ parentSession: root, agent: claude, task: '查 B 部分的文献', idempotencyKey: 'twin-b' });
	const codexTask = await manager.start({ parentSession: root, agent, task: '写一个解析 Gaussian 输出的脚本', idempotencyKey: 'codex' });
	assert.equal(twin.parentAgentId, 'claude');
	await waitFor(() => sessions.children.size === 3);
	const codexChild = await waitFor(async () => {
		const found = await store.get(codexTask.id, 'parent-1');
		return found?.childConversationId ? sessions.children.get(found.childConversationId) : null;
	});

	// Codex (a 子 AI) back to Claude, which delegated to it: refused; to its own kind: refused; to pi: on.
	await assert.rejects(manager.start({ parentSession: codexChild, agent: claude, task: '帮我检查脚本', idempotencyKey: 'back' }), (error) => error.code === 'delegation-cycle' && error.statusCode === 409);
	await assert.rejects(manager.start({ parentSession: codexChild, agent, task: '帮我检查脚本', idempotencyKey: 'self' }), (error) => error.code === 'delegation-cycle');
	// Its own task passed on as it is: refused.
	await assert.rejects(manager.start({ parentSession: codexChild, agent: pi, task: '写一个解析 Gaussian 输出的脚本。', idempotencyKey: 'pass-on' }), (error) => error.code === 'delegation-same-task');
	const down = await manager.start({ parentSession: codexChild, agent: pi, task: '找三篇 Gaussian 输出格式的说明', idempotencyKey: 'down' });
	assert.equal(down.depth, 2);
	assert.equal(down.parentAgentId, 'codex');
	const piChild = await waitFor(async () => {
		const found = await store.get(down.id, codexChild.id);
		return found?.childConversationId ? sessions.children.get(found.childConversationId) : null;
	});
	// Further down, none above it again (Claude at the top, Codex between).
	await assert.rejects(manager.start({ parentSession: piChild, agent: claude, task: '读一篇说明', idempotencyKey: 'up-two' }), (error) => error.code === 'delegation-cycle');
});

test('the same task given twice to one AI while the first goes on is refused; to another AI (a cross-check) it is not', async () => {
	const { manager } = setup();
	const first = await manager.start({ parentSession: parent(), agent, task: '核对 TS 的虚频是不是只有一个', idempotencyKey: 'one' });
	await assert.rejects(manager.start({ parentSession: parent(), agent, task: '核对TS的虚频是不是只有一个！', idempotencyKey: 'two' }), (error) => error.code === 'delegation-repeat' && error.message.includes(first.id));
	const other = await manager.start({ parentSession: parent(), agent: claude, task: '核对 TS 的虚频是不是只有一个', idempotencyKey: 'three' });
	assert.equal(other.agentId, 'claude');
});

test('at the deepest a 子 AI is told it cannot delegate, and refused when it tries', async () => {
	const { manager, store, sessions } = setup({ maxDepth: 2 });
	const outer = await manager.start({ parentSession: parent('parent-1', { agent: { id: 'claude' } }), agent, task: '外层任务：分头查', idempotencyKey: 'outer' });
	const first = await waitFor(async () => {
		const found = await store.get(outer.id, 'parent-1');
		return found?.childConversationId ? sessions.children.get(found.childConversationId) : null;
	});
	assert.match(first.promptText, /不要派回给派你来的 AI/u);
	const inner = await manager.start({ parentSession: first, agent: pi, task: '内层任务：查一篇', idempotencyKey: 'inner' });
	const second = await waitFor(async () => {
		const found = await store.get(inner.id, first.id);
		return found?.childConversationId ? sessions.children.get(found.childConversationId) : null;
	});
	assert.match(second.promptText, /最深一层：不能再把任务派给别的 AI/u);
	await assert.rejects(manager.start({ parentSession: second, agent: { id: 'opencode', name: 'OpenCode' }, task: '再往下一层', idempotencyKey: 'deeper' }), (error) => error.code === 'delegation-depth' && /第 2 层/u.test(error.message));
});

test('one that only reads delegates only reading: a read-only task’s child, or a read-only parent session', async () => {
	const { manager, store, sessions } = setup();
	const asked = await manager.start({ parentSession: parent('parent-1', { agent: { id: 'claude' } }), agent, task: '只看看这段推导', idempotencyKey: 'look', origin: 'author', readOnly: true });
	const child = await waitFor(async () => {
		const found = await store.get(asked.id, 'parent-1');
		return found?.childConversationId ? sessions.children.get(found.childConversationId) : null;
	});
	const below = await manager.start({ parentSession: child, agent: pi, task: '查一下符号约定', idempotencyKey: 'below' });
	assert.equal(below.readOnly, true);
	await waitFor(() => sessions.starts.length === 2);
	assert.equal(sessions.starts[1].env.RETAINNOTE_READ_ONLY, '1');
	const fromAside = await manager.start({ parentSession: parent('aside-1', { readOnly: true }), agent, task: '看一眼', idempotencyKey: 'aside' });
	assert.equal(fromAside.readOnly, true);
});

test('why a task failed is told apart: its child never started, its model’s service, a limit, stopped, something else', async () => {
	// Never started: no program, or too long to start (meanwhile said to be starting, not failed).
	const broken = setup({ startAgent: async () => { throw new Error('找不到 qwen：没有安装'); } });
	const noProgram = await broken.manager.start({ parentSession: parent(), agent, task: '起不来', idempotencyKey: 'no-program' });
	const failedStart = await ended(broken.store, noProgram.id);
	assert.equal(failedStart.status, 'failed');
	assert.equal(failedStart.errorKind, 'start');
	assert.match(failedStart.error, /找不到 qwen/u);

	class SlowSessions extends FakeSessions {
		async start(options) {
			this.starts.push(options);
			await new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
		}
	}
	const slow = setup({ sessions: new SlowSessions() });
	slow.manager.startupTimeout = 1000;
	const slowTask = await slow.manager.start({ parentSession: parent(), agent, task: '起得很慢', idempotencyKey: 'slow' });
	await waitFor(async () => (await slow.store.get(slowTask.id, 'parent-1'))?.phase === 'starting');
	assert.equal((await slow.store.get(slowTask.id, 'parent-1')).status, 'queued');
	await new Promise((resolve) => setTimeout(resolve, 1000));
	const timedOut = await ended(slow.store, slowTask.id);
	assert.equal(timedOut.status, 'failed');
	assert.equal(timedOut.errorKind, 'start');
	assert.equal(timedOut.phase, null);
	assert.match(timedOut.error, /Codex 启动了 1 秒还没好，没起来/u);

	// Its model's service went wrong mid-turn (pi's 「Request timed out.」); something else.
	const { manager, store, sessions } = setup();
	const model = await manager.start({ parentSession: parent(), agent, task: '算一下能量', idempotencyKey: 'model' });
	const other = await manager.start({ parentSession: parent(), agent: claude, task: '画一张图', idempotencyKey: 'other' });
	await waitFor(() => sessions.children.size === 2 && [...sessions.children.values()].every((child) => child.promptText));
	failTurn(sessions.children.get('child-1'), 'Request timed out.');
	failTurn(sessions.children.get('child-2'), 'tool crashed: unexpected token');
	const modelFailed = await ended(store, model.id);
	assert.equal(modelFailed.errorKind, 'model');
	assert.equal(modelFailed.error, 'Request timed out.');
	assert.equal((await ended(store, other.id)).errorKind, 'other');
	const running = await manager.start({ parentSession: parent(), agent: pi, task: '慢慢做', idempotencyKey: 'stop' });
	await waitFor(async () => (await store.get(running.id, 'parent-1'))?.status === 'running');
	assert.equal((await manager.cancel(running.id, 'parent-1')).errorKind, 'cancelled');

	// Past its token limit.
	const limited = setup({ maxTokens: 10 });
	const big = await limited.manager.start({ parentSession: parent(), agent, task: '用很多', idempotencyKey: 'big' });
	const bigChild = await waitFor(() => limited.sessions.children.get('child-1'));
	bigChild.usage = { used: 5000, size: 200000, cost: null };
	bigChild.emit();
	assert.equal((await ended(limited.store, big.id)).errorKind, 'limit');
});

test('author review is idempotent, never falls back to a different model and preserves its sources on retry', async () => {
	const { manager, store, sessions } = setup();
	const root = parent('parent-1', { agent: { id: 'claude' }, items: [{ kind: 'user', id: 'first', text: '复核' }] });
	const request = { parentSession: root, agent, origin: 'author', readOnly: true, reviewOf: ['a', 'b'], parentItemId: 'first', task: 'Review the conclusions', model: { value: 'unavailable' }, idempotencyKey: 'review' };
	const [first, duplicate] = await Promise.all([manager.start(request), manager.start(request)]);
	assert.equal(first.id, duplicate.id);
	assert.equal((await ended(store, first.id)).status, 'failed');
	assert.equal(sessions.starts.length, 1);
	assert.ok(!sessions.children.get('child-1').promptText);
	const retry = await manager.retry(first.id, root.id, { parentSession: root, agent });
	assert.deepEqual(retry.reviewOf, ['a', 'b']);
	assert.equal(retry.readOnly, true);
	assert.equal(retry.model, 'unavailable');
	assert.equal(retry.parentItemId, 'first');
	await ended(store, retry.id);
});

test('retry: the same task again as a new one, linked both ways; asked twice, the same; again after it fails too', async () => {
	const { manager, store, sessions } = setup();
	const root = parent('parent-1', { agent: { id: 'claude' }, items: [{ kind: 'user', id: 'asked-1', text: '分头查' }] });
	const first = await manager.start({ parentSession: root, agent, task: '算一下 H2 的键长', role: '检查单位', idempotencyKey: 'first', model: { value: 'large', name: 'Large' } });
	await waitFor(() => sessions.children.get('child-1')?.promptText);
	await assert.rejects(manager.retry(first.id, 'parent-1', { parentSession: root, agent }), (error) => error.statusCode === 409);
	failTurn(sessions.children.get('child-1'), 'Request timed out.');
	await ended(store, first.id);

	// A later turn of the parent: the retry stays in the first one's.
	root.items.push({ kind: 'user', id: 'asked-2', text: '别的事' });
	const again = await manager.retry(first.id, 'parent-1', { parentSession: root, agent });
	assert.notEqual(again.id, first.id);
	assert.equal(again.retryOf, first.id);
	assert.equal(again.task, first.task);
	assert.equal(again.role, '检查单位');
	assert.equal(again.model, 'large');
	assert.equal(again.parentItemId, 'asked-1');
	assert.equal((await store.get(first.id, 'parent-1')).retriedBy, again.id);
	assert.equal((await manager.retry(first.id, 'parent-1', { parentSession: root, agent })).id, again.id);

	// The retry fails too: tried again from it, a chain.
	await waitFor(() => sessions.children.get('child-2')?.promptText);
	failTurn(sessions.children.get('child-2'), 'overloaded_error');
	assert.equal((await ended(store, again.id)).errorKind, 'model');
	const third = await manager.retry(again.id, 'parent-1', { parentSession: root, agent });
	assert.equal(third.retryOf, again.id);
	assert.equal((await store.get(again.id, 'parent-1')).retriedBy, third.id);
});

test('a retry keeps to the limits and to the author’s yes for a paid AI', async () => {
	const { manager, store, sessions } = setup({ maxActive: 1, askFirst: async (target) => target.id === 'codex' });
	const paid = await manager.start({ parentSession: parent(), agent, task: '按量计费的任务', idempotencyKey: 'paid' });
	assert.equal(paid.approval, 'waiting');
	await manager.cancel(paid.id, 'parent-1');
	const busy = await manager.start({ parentSession: parent(), agent: claude, task: '占着位置', idempotencyKey: 'busy' });
	await assert.rejects(manager.retry(paid.id, 'parent-1', { parentSession: parent(), agent }), (error) => error.statusCode === 429);
	await waitFor(async () => (await store.get(busy.id, 'parent-1'))?.status === 'running');
	await manager.cancel(busy.id, 'parent-1');
	const again = await manager.retry(paid.id, 'parent-1', { parentSession: parent(), agent });
	assert.equal(again.approval, 'waiting');
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(sessions.starts.filter((options) => options.agent.id === 'codex').length, 0);
});
