import assert from 'node:assert/strict';
import test from 'node:test';

import { GroupChatRunner } from '../group-chat-runner.mjs';
import { GroupChatScheduler } from '../group-chat-scheduler.mjs';
import { READ_ONLY_ENV } from '../inline-ai.mjs';

class FakeAgentSession {
	constructor(agent, { reply = 'Reply', wait = false } = {}) {
		this.agent = agent;
		this.state = 'idle';
		this.items = [];
		this.listeners = new Set();
		this.configOptions = [{ id: 'mode', category: 'mode', type: 'select', currentValue: 'default', options: [
			{ value: 'default', name: 'Default' },
			{ value: 'read-only', name: 'Read only' },
		] }];
		this.replyText = reply;
		this.wait = wait;
		this.promptText = '';
		this.configured = [];
		this.cancelled = false;
		this.closed = false;
	}

	subscribe(listener) {
		this.listeners.add(listener);
		listener({ type: 'all' });
		return () => this.listeners.delete(listener);
	}

	emit() {
		for (const listener of [...this.listeners]) listener({ type: 'session' });
	}

	configure(id, value) {
		this.configured.push([id, value]);
		this.configOptions[0].currentValue = value;
		return Promise.resolve();
	}

	prompt(text) {
		this.promptText = text;
		const user = { kind: 'user', id: `user-${this.agent.id}`, text, turn: { startedAt: Date.now() } };
		this.items.push(user);
		this.state = 'running';
		this.emit();
		if (!this.wait) queueMicrotask(() => this.complete(user, this.replyText));
	}

	complete(user, text) {
		user.turn = { ...user.turn, endedAt: Date.now(), ended: 'done' };
		if (text) this.items.push({ kind: 'message', id: `message-${this.agent.id}`, text });
		this.state = 'idle';
		this.emit();
	}

	answer(id, option) {
		const item = this.items.find((entry) => entry.id === id);
		item.chosen = option ?? 'cancelled';
		this.emit();
	}

	cancel() {
		this.cancelled = true;
		const user = this.items.findLast((item) => item.kind === 'user');
		if (user?.turn && !user.turn.endedAt) user.turn = { ...user.turn, endedAt: Date.now(), ended: 'stopped' };
		this.state = 'idle';
		this.emit();
	}

	close() {
		this.closed = true;
	}
}

function setup({ replies = {}, failures = {}, waitForReply = false, noReadOnlyMode = false, scheduler, turnTimeoutMs = 1000, startSession } = {}) {
	const agents = new Map(['a', 'b', 'c'].map((id) => [id, { id, name: id.toUpperCase() }]));
	const parent = {
		id: 'parent-chat',
		groupChat: { members: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], maxRounds: 1, round: 0, currentAgentId: null, roomState: 'waiting' },
		items: [],
		states: [],
		addItem(item) { this.items.push(item); },
		setGroupChat(groupChat) { this.groupChat = groupChat; },
		setExternalState(state) { this.states.push(state); },
	};
	const sessions = [];
	const launchOptions = [];
	const runner = new GroupChatRunner({
		scheduler: scheduler ?? new GroupChatScheduler(['a', 'b'], { maxRounds: 1 }),
		parentSession: parent,
		resolveAgent: (id) => {
			if (failures[id] === 'resolve') throw new Error(`resolve ${id}`);
			return agents.get(id);
		},
		startSession: startSession ?? ((agent, options) => {
			launchOptions.push(options);
			if (failures[agent.id] === 'start') throw new Error(`start ${agent.id}`);
			const session = new FakeAgentSession(agent, { reply: replies[agent.id] ?? `Answer from ${agent.id}`, wait: waitForReply && agent.id === 'a' });
			if (noReadOnlyMode) session.configOptions = [];
			sessions.push(session);
			if (agent.id === 'a' && failures[agent.id] === 'permission') {
				session.prompt = (text) => {
					session.promptText = text;
					const user = { kind: 'user', id: 'user-a', text, turn: { startedAt: Date.now() } };
					session.items.push(user, { kind: 'permission', id: 'permission-a', title: 'Run a command?', options: [], chosen: null });
					session.state = 'running';
					session.emit();
					queueMicrotask(() => session.complete(user, 'Read-only reply'));
				};
			}
			return session;
		}),
		turnTimeoutMs,
	});
	return { runner, parent, sessions, launchOptions };
}

async function waitFor(check) {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const value = check();
		if (value) return value;
		await new Promise((resolve) => setTimeout(resolve, 2));
	}
	throw new Error('timed out waiting for group chat');
}

test('runs an unlisted child per member sequentially and gives each the accumulated room transcript read-only', async () => {
	const { runner, parent, sessions, launchOptions } = setup({ replies: { a: 'First reply', b: 'Second reply' } });
	const result = await runner.run('Discuss the result');
	assert.equal(result.state.stopReason, 'max-rounds');
	assert.deepEqual(result.replies.map((reply) => reply.agentId), ['a', 'b']);
	assert.deepEqual(parent.items.filter((item) => item.kind === 'message').map(({ speaker, text }) => [speaker.id, speaker.name, text]), [
		['a', 'A', 'First reply'], ['b', 'B', 'Second reply'],
	]);
	assert.deepEqual(parent.items.find((item) => item.kind === 'user').text, 'Discuss the result');
	assert.match(sessions[0].promptText, /作者:\nDiscuss the result/u);
	assert.match(sessions[1].promptText, /A:\nFirst reply/u);
	assert.deepEqual(launchOptions.map((options) => [options.listed, options.readOnly, options.env[READ_ONLY_ENV]]), [
		[false, true, '1'], [false, true, '1'],
	]);
	assert.deepEqual(sessions.map((session) => session.configured), [[['mode', 'read-only']], [['mode', 'read-only']]]);
	assert.equal(sessions.every((session) => session.closed), true);
	assert.deepEqual(parent.states, ['running', 'idle']);
});

test('a child that cannot resolve, start, or answer is skipped and the next member still gets the room', async () => {
	const { runner, parent, sessions } = setup({ failures: { a: 'start' } });
	const result = await runner.run('Continue after a startup failure');
	assert.deepEqual(result.replies, [
		{ agentId: 'a', error: 'start a' },
		{ agentId: 'b', text: 'Answer from b' },
	]);
	assert.deepEqual(parent.items.filter((item) => item.kind === 'message').map((item) => item.speaker.id), ['b']);
	assert.equal(sessions.length, 1);
	assert.equal(result.state.stopReason, 'max-rounds');
	runner.close();
	assert.equal(sessions[0].closed, true);
});

test('a child permission request is refused before its reply is added to the shared room', async () => {
	const { runner, sessions, parent } = setup({ failures: { a: 'permission' } });
	await runner.run('Read only, please');
	assert.equal(sessions[0].items.find((item) => item.kind === 'permission').chosen, 'cancelled');
	assert.equal(parent.items.find((item) => item.kind === 'message')?.text, 'Read-only reply');
});

test('members without an advertised read-only mode are skipped', async () => {
	const { runner, parent, sessions } = setup({ noReadOnlyMode: true });
	const result = await runner.run('Only discuss, without making changes');
	assert.deepEqual(result.replies.map(({ error }) => error), ['Agent does not expose a read-only mode', 'Agent does not expose a read-only mode']);
	assert.equal(parent.items.some((item) => item.kind === 'message'), false);
	assert.equal(sessions.every((session) => session.closed), true);
});

test('cancel stops the active child and scheduler, then marks the parent idle', async () => {
	const { runner, parent, sessions } = setup({ waitForReply: true });
	const running = runner.run('Keep waiting');
	await waitFor(() => sessions[0]);
	assert.equal(runner.cancel(), true);
	const result = await running;
	assert.equal(sessions[0].cancelled, true);
	assert.equal(result.state.stopReason, 'manual');
	assert.deepEqual(parent.states, ['running', 'idle']);
	assert.deepEqual(parent.items.map((item) => item.kind), ['user']);
});

test('cancel during child startup does not wait for the launcher and closes a late session', async () => {
	let release;
	let started = false;
	const launch = new Promise((resolve) => { release = resolve; });
	const { runner, sessions } = setup({ startSession: () => { started = true; return launch; } });
	const running = runner.run('Cancel while starting');
	await waitFor(() => started);
	assert.equal(runner.cancel(), true);
	const result = await running;
	assert.equal(result.state.stopReason, 'manual');
	const late = new FakeAgentSession({ id: 'a', name: 'A' });
	release(late);
	await waitFor(() => late.closed);
	assert.deepEqual(sessions, []);
});

test('close cancels an active child and prevents future runs', async () => {
	const { runner, sessions } = setup({ waitForReply: true });
	const running = runner.run('Close this group');
	await waitFor(() => sessions[0]);
	runner.close();
	await running;
	assert.equal(sessions[0].closed, true);
	await assert.rejects(runner.run('Another turn'), /closed/u);
});

test('concurrent run calls do not start duplicate room cycles', async () => {
	const { runner, sessions } = setup({ waitForReply: true });
	const first = runner.run('Only one cycle');
	const second = runner.run('A concurrent message');
	assert.equal(first, second);
	await waitFor(() => sessions[0]);
	runner.cancel();
	await first;
});

test('an author message added during a turn is visible to the next speaker', async () => {
	let release;
	let didPrompt = false;
	const promptTexts = [];
	const firstReply = new Promise((resolve) => { release = resolve; });
	const { runner, parent } = setup({ startSession: (agent) => ({
		agent,
		state: 'idle',
		items: [],
		listeners: new Set(),
		configOptions: [{ id: 'mode', category: 'mode', type: 'select', currentValue: 'read-only', options: [{ value: 'read-only', name: 'Read only' }] }],
		subscribe(listener) { this.listeners.add(listener); listener({ type: 'all' }); return () => this.listeners.delete(listener); },
		prompt(text) {
			didPrompt = true;
			promptTexts.push(text);
			this.promptText = text;
			this.state = 'running';
			this.user = { kind: 'user', id: `u-${agent.id}`, text, turn: { startedAt: Date.now() } };
			this.items.push(this.user);
			for (const listener of this.listeners) listener({ type: 'session' });
			if (agent.id === 'a') void firstReply.then((answer) => this.finish(answer));
			else queueMicrotask(() => this.finish('Second answer'));
		},
		finish(text) {
			this.user.turn = { ...this.user.turn, endedAt: Date.now(), ended: 'done' };
			this.items.push({ kind: 'message', id: `m-${agent.id}`, text });
			this.state = 'idle';
			for (const listener of this.listeners) listener({ type: 'session' });
		},
		configure: async () => {}, cancel() { this.state = 'idle'; }, close() {},
	}) });
	const running = runner.run('Initial question');
	await waitFor(() => didPrompt);
	runner.enqueue('One more point to consider');
	release('First answer');
	await running;
	assert.match(promptTexts[1], /One more point/u);
	runner.close();
});
