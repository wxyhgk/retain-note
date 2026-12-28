import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions, titleFrom } from '../agent-sessions.mjs';
import { AgentSession } from '../agent-session.mjs';
import { contextOverflowError, troubleKindOf } from '../trouble-kinds.mjs';
import { ChatStore } from '../chat-store.mjs';
import { TurnCheckpoints } from '../turn-checkpoints.mjs';

const standIn = fileURLToPath(new URL('../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };

test('a host update waits for approvals, queued prompts and a successful save', async () => {
	const session = new AgentSession({ agent, cwd: tmpdir(), slug: null, id: 'chat-20261130-120000' });
	assert.equal(session.canReplaceHost(), false);
	session.setExternalState('idle');
	assert.equal(session.canReplaceHost(), true);
	const asked = session.askAuthor({ title: 'approve' });
	assert.equal(session.canReplaceHost(), false);
	session.answer(session.items.at(-1).id, 'allow');
	assert.equal(await asked, true);
	assert.equal(session.canReplaceHost(), true);
	session.setExternalState('running');
	session.queuePrompt('next');
	session.setExternalState('idle');
	assert.equal(session.canReplaceHost(), false);

	const gate = Promise.withResolvers();
	const store = { save: () => gate.promise };
	const sessions = new AgentSessions({ binFolder: tmpdir(), store });
	const saving = sessions.saveNow(session);
	assert.equal(sessions.canReplaceHost(), false);
	gate.reject(new Error('failed'));
	await assert.rejects(saving, /failed/);
	assert.equal(sessions.canReplaceHost(), false);
	store.save = async () => {};
	await sessions.saveNow(session);
	assert.equal(sessions.canReplaceHost(), true);
	sessions.closeAll();
});

/**
 * A test's folder removed, tried again a few times and never failing: a conversation's record saved a moment after a
 * change may still be being written as the test ends (ENOTEMPTY), and node:test skips a test's cleanups after one that
 * throws (they run in turn), leaving its conversations going.
 */
const removed = (folder) => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${folder}: ${error.message}`));

test('a goal before the first prompt survives a restart, including on a page begun empty', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-goal-'));
	const store = new ChatStore(join(cwd, 'chats'));
	const restart = () => new AgentSessions({ binFolder: cwd, store });
	let sessions = restart();
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const fresh = await sessions.start({ agent, cwd });
	const page = await sessions.start({ agent, cwd });
	await sessions.makePage(page);
	const before = await readFile(store.page(page.id), 'utf8');
	fresh.setGoal({ action: 'set', objective: '写一篇文章' });
	assert.equal(fresh.summary().title, '写一篇文章');
	await sessions.saveNow(fresh);
	assert.equal(await store.hasPage(fresh.id), true);
	page.setGoal({ action: 'set', objective: '继续修改' });
	page.setGoal({ action: 'pause' });
	sessions.closeAll(); // Flush the page's debounced change, including a goal with no user messages.
	sessions = restart();
	assert.equal(await readFile(store.page(page.id), 'utf8'), before);
	const chats = await sessions.list();
	assert.equal(chats.length, 2);
	assert.equal(chats.find((entry) => entry.id === fresh.id)?.title, '写一篇文章');
	assert.equal(chats.find((entry) => entry.id === page.id)?.goal?.status, 'paused');
	const restored = await sessions.find(fresh.id);
	assert.equal(restored.goal.objective, '写一篇文章');
	assert.equal(restored.items.some((item) => item.kind === 'user'), false);
	assert.ok(sessions.live().some((entry) => entry.id === fresh.id));
	restored.setGoal({ action: 'clear' });
	await sessions.saveNow(restored);
	sessions.closeAll();
	sessions = restart();
	assert.deepEqual((await sessions.list()).map((entry) => entry.id), [page.id]);
	assert.equal((await sessions.find(fresh.id)).goal, null);
});

test('a delayed save cannot overwrite a later goal change, clear, or deletion', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-goal-race-'));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: cwd, store });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const chat = await sessions.start({ agent, cwd });
	await sessions.makePage(chat);
	const save = store.save.bind(store);
	const gate = Promise.withResolvers();
	const entered = Promise.withResolvers();
	store.save = async (record) => {
		if (record.goal?.status === 'active') {
			entered.resolve();
			await gate.promise;
		}
		await save(record);
	};
	chat.setGoal({ action: 'set', objective: '写作' });
	const first = sessions.saveNow(chat);
	await entered.promise;
	chat.setGoal({ action: 'pause' });
	const second = sessions.saveNow(chat);
	chat.setGoal({ action: 'clear' });
	const third = sessions.saveNow(chat);
	assert.equal(sessions.canReplaceHost(), false);
	gate.resolve();
	await Promise.all([first, second, third]);
	assert.equal((await store.read(chat.id)).goal, undefined);
	chat.setGoal({ action: 'set', objective: '原目标' });
	await Promise.all([sessions.saveNow(chat), sessions.remove(chat.id)]);
	assert.deepEqual(await store.list(), []);
});

test('an attachment-only prompt reaches ACP and is kept in the transcript', { timeout: 10_000 }, async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-attachment-prompt-'));
	const sessions = new AgentSessions({ binFolder: cwd, store: new ChatStore(join(cwd, 'chats')) });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const session = await sessions.start({ agent, cwd });
	const image = session.keepPicture(await readFile(new URL('../../../tests/e2e/fixtures/plot.png', import.meta.url)), 'image/png');
	assert.throws(() => session.prompt('', {}, { pictures: [join(cwd, 'foreign.png')] }), { statusCode: 400 });
	session.prompt('', {}, { pictures: [image] });
	await new Promise((done) => {
		const stop = session.subscribe((event) => {
			if (event.type !== 'session' || session.state !== 'idle') return;
			stop();
			done();
		});
	});
	assert.deepEqual(session.items.find((item) => item.kind === 'user')?.pictures, [image]);
	assert.match(session.items.find((item) => item.kind === 'message')?.text ?? '', /看到 1 张图/u);
});

test('a conversation keeps its Pi shell sandbox choice in its record and summary', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sandbox-choice-'));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const session = new AgentSession({ agent: { id: 'pi', name: 'pi' }, cwd, slug: null, shellSandbox: true, id: 'chat-20261128-120000' });
	assert.equal(session.summary().shellSandbox, true);
	await store.save(session.record());
	assert.equal((await store.read(session.id)).shellSandbox, true);
	const restored = AgentSession.kept(await store.read(session.id), null);
	assert.equal(restored.summary().shellSandbox, true);
});

test('a shared group host is persisted as a conversation without starting an Agent process', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-group-host-'));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => sessions.closeAll());
	const room = await sessions.startGroupHost({
		agent: { id: 'pi', name: 'pi' }, cwd, members: [{ id: 'pi', name: 'pi' }, { id: 'codex', name: 'Codex' }], maxRounds: 3,
	});
	assert.equal(room.state, 'idle');
	assert.equal(room.groupChat.roomState, 'waiting');
	assert.deepEqual(room.summary().groupChat.members.map(({ id }) => id), ['pi', 'codex']);
	room.addItem({ kind: 'user', id: 'u1', text: 'Compare these approaches' });
	await sessions.saveNow(room);
	const stored = await store.read(room.id);
	assert.deepEqual(stored.groupChat, room.groupChat);
});

test('session updates sent before session/new responds are replayed only for the created session', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-early-session-updates-'));
	t.after(() => removed(cwd));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(() => sessions.closeAll());
	const adapter = fileURLToPath(new URL('./fixtures/early-session-updates-acp.mjs', import.meta.url));
	const session = await sessions.start({
		agent: { id: 'early-updates', name: 'Early updates', acp: `${JSON.stringify(process.execPath)} ${JSON.stringify(adapter)}` },
		cwd,
		env: { PATH: process.env.PATH },
	});

	assert.equal(session.state, 'idle');
	assert.deepEqual(session.commands.map(({ name }) => name), ['early-command']);
});

test('a declared runtime floor is shown as a warning and does not block ACP startup', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-runtime-preflight-'));
	t.after(() => removed(cwd));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({
		agent: { ...agent, nodeRequired: '999.0.0' },
		cwd,
		env: { PATH: process.env.PATH },
	});
	assert.equal(session.state, 'idle');
	assert.ok(session.items.some((item) => item.kind === 'notice' && /node/iu.test(item.description) && /999\.0\.0/u.test(item.description)));
});

test('agents without trusted runtime metadata keep the normal startup behavior', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-runtime-no-preflight-'));
	t.after(() => removed(cwd));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	assert.equal(session.state, 'idle');
	assert.equal(session.items.some((item) => item.kind === 'notice' && item.title === 'Agent 运行环境检查'), false);
});

/** A conversation with the stand-in agent (tests/e2e/fake-agents/fake-acp.mjs), and every event it sends. */
async function conversation(t, startupTiming = null) {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, startupTiming });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const events = [];
	session.subscribe((event) => events.push(event));
	/** Resolves once `test` holds of the session, checked as each event comes. */
	const until = (holds) =>
		new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`等不到：${holds}`)), 5000);
			const check = () => {
				if (!holds(session)) return;
				clearTimeout(timer);
				resolve();
				stop();
			};
			const stop = session.subscribe(check);
		});
	return { sessions, session, events, until };
}

test('reports opt-in ACP startup and first-response stage timings without conversation data', async (t) => {
	const timings = [];
	const { session, until } = await conversation(t, (event) => timings.push(event));
	const stages = timings.map(({ stage }) => stage);
	for (const stage of ['runtime_preflight', 'spawn_and_connect', 'initialize', 'session_new', 'session_configure', 'startup_total']) {
		assert.ok(stages.includes(stage), `missing ${stage}`);
	}
	assert.ok(timings.every((event) => event.agentId === 'claude' && Number.isFinite(event.durationMs) && event.durationMs >= 0));
	assert.ok(timings.every((event) => Object.keys(event).sort().join(',') === 'agentId,durationMs,outcome,stage,traceId'));
	assert.equal(new Set(timings.map(({ traceId }) => traceId)).size, 1);

	session.prompt('你好 private prompt text should not appear in timing events');
	await until((current) => current.state === 'idle' && current.items.some((item) => item.kind === 'user' && item.turn?.endedAt));
	assert.ok(timings.some(({ stage }) => stage === 'first_update'));
	assert.ok(timings.some(({ stage }) => stage === 'first_text'));
	assert.equal(JSON.stringify(timings).includes('private prompt text'), false);
});

test('a conversation: thinking, words, a tool call asking leave, run once allowed, its plan; the options set', async (t) => {
	const { session, events, until } = await conversation(t);
	assert.equal(session.state, 'idle');
	assert.deepEqual(session.configOptions.map((option) => [option.id, option.currentValue]), [['mode', 'default'], ['model', 'small'], ['thought_level', 'medium']]);

	await session.configure('model', 'large');
	assert.equal(session.configOptions.find((option) => option.id === 'model').currentValue, 'large');

	session.prompt('跑一下');
	assert.equal(session.state, 'running');
	await until((s) => s.items.some((item) => item.kind === 'permission'));
	const asked = session.items.find((item) => item.kind === 'permission');
	assert.deepEqual(asked.options.map((option) => option.kind), ['allow_once', 'allow_always', 'reject_once']);
	session.answer(asked.id, 'yes');
	await until((s) => s.state === 'idle');

	const kinds = session.items.map((item) => item.kind);
	assert.deepEqual(kinds, ['user', 'thought', 'message', 'plan', 'tool', 'permission', 'tool', 'message']);
	assert.equal(session.items[1].text, '先看看要做什么。');
	assert.equal(session.items[2].text, '收到（模型 large）。我来运行命令。');
	const run = session.items.find((item) => item.id === 'run-1');
	assert.equal(run.status, 'completed');
	assert.equal(run.toolKind, 'execute');
	assert.equal(run.content[0].content.text, '```console\nhi\n```');
	assert.equal(session.items.find((item) => item.kind === 'permission').chosen, 'yes');
	assert.deepEqual(session.items.find((item) => item.kind === 'plan').entries.map((entry) => entry.status), ['completed', 'completed']);
	assert.equal(session.items.find((item) => item.kind === 'tool' && item.toolKind === 'edit').content[0].newText, '新的一行');
	assert.equal(session.title, '问：跑一下');
	// Words come as pieces added to their item; a follower that came late is told it all at once.
	assert.ok(events.some((event) => event.type === 'append'));
	const late = [];
	session.subscribe((event) => late.push(event));
	assert.equal(late[0].type, 'all');
	assert.deepEqual(late[0].items.map((item) => item.kind), kinds);
	// One thing at a time.
	assert.throws(() => session.answer(asked.id, 'yes'), /回答过了/u);
});

test('next model can be replaced or cancelled and applies before the next queued prompt', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('慢慢');
	await until((current) => current.items.some((item) => item.kind === 'tool' && item.status === 'in_progress'));
	assert.throws(() => session.reserveModel('model', 'foreign', () => {}), { statusCode: 400 });
	let count = 0;
	const apply = async () => {
		count++;
		assert.equal(session.queuedPrompts.length, 1);
		assert.equal(session.summary().pendingModel.applying, true);
		assert.throws(() => session.prompt('早了'), { statusCode: 409 });
		await session.configure('model', 'large');
	};
	session.reserveModel('model', 'large', apply);
	session.reserveModel('model', 'small', apply);
	assert.equal(session.summary().pendingModel, undefined);
	session.reserveModel('model', 'large', () => assert.fail('replaced'));
	session.reserveModel('model', 'large', apply);
	assert.equal(session.summary().pendingModel.value, 'large');
	assert.equal(session.configOptions.find((item) => item.id === 'model').currentValue, 'small');
	session.queuePrompt('整理成一篇笔记：下一条');
	assert.equal(AgentSession.kept(session.record(), null).summary().modelSwitchFailed, true);
	session.steer('继续');
	await until((current) => current.state === 'idle' && !current.queuedPrompts.length);
	assert.equal(count, 1);
	assert.equal(session.summary().pendingModel, undefined);
	assert.equal(session.configOptions.find((item) => item.id === 'model').currentValue, 'large');
});

test('failed model switch pauses the server queue until explicit delivery', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('慢慢');
	await until((current) => current.items.some((item) => item.kind === 'tool' && item.status === 'in_progress'));
	session.reserveModel('model', 'large', async () => { throw new Error('unavailable'); });
	session.queuePrompt('整理成一篇笔记：下一条');
	session.steer('继续');
	await until((current) => current.summary().modelSwitchFailed);
	assert.equal(session.summary().pendingModel, undefined);
	assert.equal(session.queuedPrompts.length, 1);
	assert.equal(AgentSession.kept(session.record(), null).summary().modelSwitchFailed, true);
	assert.match(session.items.at(-1).message, /unavailable/u);
	assert.equal(await session.resumeQueuedPrompts(), true);
	await until((current) => current.state === 'idle' && !current.queuedPrompts.length);
	assert.equal(session.summary().modelSwitchFailed, undefined);
});

test('context exhaustion excludes attachment and throughput limits, even if they mention tokens', () => {
	for (const error of ['413 attachment too large: too many tokens', '429 too many tokens', 'too many tokens per minute', 'inline media limit', '图片过大', '模型限流']) {
		assert.equal(contextOverflowError(error), false, error);
	}
	assert.equal(contextOverflowError('failed', { data: { codexErrorInfo: 'ContextWindowExceeded' } }), true);
	assert.equal(troubleKindOf('上下文长度超过限制'), 'context-overflow');
	assert.equal(troubleKindOf('429 rate limit'), 'rate');
	assert.equal(troubleKindOf('prompt is too long'), 'context-overflow');
});

test('partial output then overflow keeps the question and holds queued work through failed and successful compaction', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('测试超出上下文');
	const original = session.items[0].id;
	session.queuePrompt('你好，下一条');
	await until((current) => current.state === 'idle');
	assert.equal(session.summary().contextOverflow, original);
	assert.ok(session.items.some((entry) => entry.kind === 'message' && entry.text.includes('一部分')));
	for (const command of ['/compact fail-test', '/compact']) {
		session.prompt(command);
		await until((current) => current.state === 'idle');
		assert.equal(session.summary().contextOverflow, original);
		assert.equal(session.queuedPrompts.length, 1);
		assert.equal(session.record().queuePaused, true);
		assert.equal(AgentSession.kept(session.record(), null).summary().contextOverflow, original);
	}
	assert.equal(await session.resumeQueuedPrompts(), true);
	await until((current) => current.state === 'idle');
	assert.equal(session.summary().contextOverflow, undefined);
	assert.equal(session.queuedPrompts.length, 0);
	assert.equal(session.items.filter((item) => item.kind === 'user' && item.text === '测试超出上下文').length, 1);
});

test('edited prompt validates the original version at acceptance and keeps history on invalid input', async (t) => {
	const { sessions, session, until } = await conversation(t);
	session.prompt('你好，第一轮');
	await until((current) => current.state === 'idle');
	const rewind = { item: session.items[0].id, tail: session.items.at(-1).id, version: session.historyVersion };
	const before = session.items.map((item) => item.id);
	session.prepareReplacement(rewind);
	await sessions.wake(session, { agent });
	await assert.rejects(sessions.replacePrompt(session, '  ', {}, {}, rewind), { statusCode: 400 });
	assert.deepEqual(session.items.map((item) => item.id), before);
	session.prompt('你好，另一个窗口');
	await until((current) => current.state === 'idle');
	assert.throws(() => session.prepareReplacement(rewind), { statusCode: 409 });
	await assert.rejects(sessions.replacePrompt(session, '你好，过期版本', {}, {}, rewind), { statusCode: 409 });
	assert.equal(session.items.filter((item) => item.kind === 'user').length, 2);
	const fresh = { ...rewind, tail: session.items.at(-1).id, version: session.historyVersion };
	session.prepareReplacement(fresh);
	await sessions.wake(session, { agent });
	await sessions.replacePrompt(session, '你好，改问', {}, {}, fresh);
	await until((current) => current.state === 'idle');
	assert.deepEqual(session.items.filter((item) => item.kind === 'user').map((item) => item.text), ['你好，改问']);
});

test('a busy conversation queues prompts by ID and sends them in order after the active turn', async (t) => {
	const { session, until } = await conversation(t);
	const promptSources = [];
	const persistedQueueSizes = [];
	session.queuedPromptStarted = (desktop) => promptSources.push(desktop);
	session.prepareQueuedPrompt = async () => persistedQueueSizes.push(session.record().queuedPrompts?.length ?? 0);
	session.prompt('慢慢');
	await until((current) => current.items.some((item) => item.kind === 'tool' && item.status === 'in_progress'));

	const first = session.queuePrompt('整理成一篇笔记：第一条', { article: { title: '计算', slug: 'calc' } }, { quotes: ['引用'] }, { desktop: false });
	const second = session.queuePrompt('整理成一篇笔记：第二条', {}, {}, { desktop: true });
	assert.equal(first.pendingCount, 1);
	assert.equal(second.pendingCount, 2);
	assert.deepEqual(session.summary().queuedPrompts.map(({ id, text }) => [id, text]), [[first.id, '整理成一篇笔记：第一条'], [second.id, '整理成一篇笔记：第二条']]);

	session.steer('继续');
	await until((current) => current.state === 'idle' && current.queuedPrompts.length === 0 && current.items.filter((item) => item.kind === 'user').length === 4);
	assert.deepEqual(session.items.filter((item) => item.kind === 'user').map((item) => item.text), ['慢慢', '继续', '整理成一篇笔记：第一条', '整理成一篇笔记：第二条']);
	assert.equal(session.items.some((item) => item.kind === 'message' && item.text.includes('新页面是《HF 推导笔记》')), true);
	assert.deepEqual(session.items.find((item) => item.kind === 'user' && item.text === '整理成一篇笔记：第一条').quotes, ['引用']);
	assert.deepEqual(promptSources, [false, true]);
	assert.deepEqual(persistedQueueSizes, [2, 1, 1, 0]);
});

test('queued prompts persist across a conversation restore and can be cancelled without delivery', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-prompt-queue-'));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const session = new AgentSession({ agent: { id: 'claude', name: 'Claude' }, cwd, slug: null, id: 'chat-20261130-120000' });
	session.state = 'running';
	const queued = session.queuePrompt('等会儿再做', { cite: true }, { pastes: ['额外资料'] });
	await store.save(session.record());

	const restored = AgentSession.kept(await store.read(session.id), null);
	assert.deepEqual(restored.summary().queuedPrompts, [{ id: queued.id, text: '等会儿再做', createdAt: restored.summary().queuedPrompts[0].createdAt, delivery: 'pending' }]);
	assert.equal(restored.cancelQueuedPrompt(queued.id), true);
	assert.equal(restored.cancelQueuedPrompt(queued.id), false);
	assert.deepEqual(restored.record().queuedPrompts, undefined);
	assert.throws(() => restored.queuePrompt('busy'), { statusCode: 409 });
});

test("a conversation on a service of 设置 › AI › 服务: that service's models shown, the one it was started with chosen, and the service and model kept with it", async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-own-service-'));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => sessions.closeAll());
	const models = { id: 'codex-1234abcd', name: '测试服务', choices: [{ value: 'fake-model-2', name: 'fake-model-2' }, { value: 'fake-model-1', name: 'fake-model-1' }], current: 'fake-model-1' };
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH }, models });
	const shown = session.summary();
	assert.equal(shown.service, '测试服务');
	assert.equal(shown.serviceId, 'codex-1234abcd');
	assert.deepEqual(shown.configOptions.find((option) => option.category === 'model').options, models.choices);
	// The agent's own option names another (Claude Code's `default`): the one it was started with is shown.
	assert.equal(shown.configOptions.find((option) => option.category === 'model').currentValue, 'fake-model-1');
	assert.deepEqual(shown.configOptions.find((option) => option.category === 'mode').options.map((choice) => choice.value), ['default', 'plan'], 'its other options as they are');

	await store.save(session.record());
	const record = await store.read(session.id);
	assert.equal(record.serviceId, 'codex-1234abcd');
	assert.equal(record.serviceModel, 'fake-model-1');
	const restored = AgentSession.kept(record, null);
	assert.equal(restored.summary().serviceId, 'codex-1234abcd');
	assert.equal(restored.models.current, 'fake-model-1');
	assert.equal(restored.summary().service, '测试服务');
	assert.equal(AgentSession.summaryOf(record).serviceId, 'codex-1234abcd');
	// None (an AI's own account): none kept.
	const plain = new AgentSession({ agent: { id: 'codex', name: 'Codex' }, cwd, slug: null, id: 'chat-20261202-120000' });
	assert.equal('serviceId' in plain.record(), false);
});

test('stopping the active turn clears queued prompts instead of unexpectedly starting them', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('慢慢');
	await until((current) => current.items.some((item) => item.kind === 'tool' && item.status === 'in_progress'));
	session.queuePrompt('整理成一篇笔记：不要自动执行');

	session.cancel();
	assert.equal(session.queuedPrompts.length, 0);
	await until((current) => current.state === 'idle');
	assert.equal(session.items.some((item) => item.kind === 'user' && item.text.includes('不要自动执行')), false);
	assert.equal(session.items.some((item) => item.kind === 'notice' && item.title === '排队消息已清除'), true);
});

test('the model tried again: those notices passing (said in _meta, the protocol keeps nothing else of its own)', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('模型没回应');
	await until((s) => s.state === 'idle');
	const notices = session.items.filter((item) => item.kind === 'notice');
	assert.deepEqual(notices.map((item) => [item.title, item.passing]), [['模型没回应，1 秒后再试（第 1/3 次）', true], ['模型没回应，2 秒后再试（第 2/3 次）', true]]);
	assert.equal(session.items.at(-1).text, '这次回应了。');
});

test('a turn gone wrong, gone on with where it broke (重试): what said so taken away, nothing said again', async (t) => {
	const { session, events, until } = await conversation(t);
	assert.throws(() => session.again(), /还没有说过什么/u);
	session.prompt('模型一直没回应');
	await until((s) => s.state === 'idle');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'notice', 'notice', 'notice', 'error']);
	const wrong = session.items.slice(1).map((item) => item.id);
	session.again();
	assert.equal(session.state, 'running');
	assert.throws(() => session.again(), /还在做/u);
	await until((s) => s.state === 'idle');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message']);
	assert.equal(session.items[1].text, '接着做完了');
	// Followers told what was taken away.
	assert.deepEqual(events.find((event) => event.type === 'gone')?.ids, wrong);

	// Stopped: gone on with too (继续).
	session.prompt('慢慢来');
	await until((s) => s.items.some((item) => item.id === 'slow'));
	session.cancel();
	await until((s) => s.state === 'idle');
	assert.equal(session.items.at(-1).kind, 'stop');
	session.again();
	await until((s) => s.state === 'idle');
	assert.deepEqual(session.items.slice(-3).map((item) => item.kind), ['user', 'tool', 'message']);
	assert.equal(session.items.filter((item) => item.kind === 'user').length, 2);
});

test('leave refused, a turn stopped, an agent that exits: each said', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('跑一下');
	await until((s) => s.items.some((item) => item.kind === 'permission'));
	session.answer(session.items.find((item) => item.kind === 'permission').id, 'no');
	await until((s) => s.state === 'idle');
	assert.equal(session.items.at(-1).text, '好，不运行了。');
	assert.equal(session.items.find((item) => item.id === 'run-1').status, 'failed');

	session.prompt('慢慢来');
	assert.throws(() => session.prompt('再来'), /还在做上一件事/u);
	await until((s) => s.items.some((item) => item.id === 'slow'));
	session.cancel();
	await until((s) => s.state === 'idle');
	assert.deepEqual(session.items.at(-1), { kind: 'stop', id: session.items.at(-1).id, reason: 'cancelled' });

	session.prompt('退出');
	await until((s) => s.state === 'failed');
	assert.match(session.items.at(-1).message, /Claude 停了：退出码 3/u);
	assert.throws(() => session.prompt('还在吗'), /已经结束/u);
});

test('an adapter that is not there: the conversation fails, saying so', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	t.after(() => removed(cwd));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none') });
	await assert.rejects(sessions.start({ agent: { ...agent, acp: join(cwd, 'missing-acp') }, cwd, env: { PATH: '/usr/bin:/bin' } }), /Claude 没能启动：.*ENOENT/u);
	// Never spoken to: not in the list.
	assert.deepEqual(await sessions.list(), []);
});

/** Resolves once `holds` of `session`, checked as each event comes. */
function until(session, holds) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`等不到：${holds}`)), 5000);
		const stop = session.subscribe(() => {
			if (!holds(session)) return;
			clearTimeout(timer);
			resolve();
			queueMicrotask(() => stop());
		});
	});
}

test('kept in chats/ as a page; read back after the RetainNote restarts, as it was; gone on with, its agent’s session loaded again', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const restarted = () => {
		const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
		t.after(() => sessions.closeAll());
		return sessions;
	};
	const env = { PATH: process.env.PATH };

	const first = restarted();
	const said = await first.start({ agent, cwd, env });
	assert.match(said.id, /^chat-\d{8}-\d{6}$/u);
	// Begun, not spoken to: nothing kept.
	assert.deepEqual(await store.list(), []);
	said.prompt('几块');
	await until(said, (s) => s.state === 'idle');
	const adapterSession = `fake-session-`;
	// The server stopping: what changed last written at once.
	first.closeAll();
	const page = await readFile(join(cwd, 'chats', said.id, 'index.md'), 'utf8');
	// As the store's page format says (none given: plainPage, the author's words quoted).
	assert.match(page, /^---\ntitle: "几块"\ncreated: \d{4}-\d\d-\d\d\n---\n\n> 几块\n\n能量和质量的关系：\n\n\$\$\nE = mc\^2\n\$\$\n\n- 要点一\n- 要点二\n$/u);
	// The page is the author's to edit: a turn after is added at its end, the edit kept.
	await writeFile(join(cwd, 'chats', said.id, 'index.md'), page.replace('- 要点一', '- 我改的要点'));

	// After a restart: listed, read back as it was, no agent running.
	const second = restarted();
	const listed = await second.list();
	assert.deepEqual(listed.map((entry) => [entry.id, entry.state, entry.title]), [[said.id, 'saved', '几块']]);
	const back = await second.find(said.id);
	assert.equal(back.state, 'saved');
	assert.deepEqual(back.items.map((item) => item.kind), ['user', 'message']);
	// Spoken to: its session of before loaded again, what the adapter tells again of it not added.
	await second.wake(back, { agent, env });
	assert.equal(back.state, 'idle');
	back.prompt('接上了吗');
	await until(back, (s) => s.state === 'idle');
	assert.match(back.items.at(-1).text, new RegExp(`^接上了 ${adapterSession}\\d+$`, 'u'));
	assert.equal(back.items.some((item) => item.text?.includes('重放的历史')), false);
	assert.deepEqual(back.items.map((item) => item.kind), ['user', 'message', 'user', 'message']);
	await until(back, (s) => s.pageThrough === s.items.at(-1).id);
	assert.match(await readFile(join(cwd, 'chats', said.id, 'index.md'), 'utf8'), /\n- 我改的要点\n- 要点二\n\n> 接上了吗\n\n接上了 fake-session-\d+\n$/u);
	second.closeAll();

	// Its session not there any more: a new one, told the gist of what was said (handoff.mjs) and where the whole is.
	const record = JSON.parse(await readFile(join(cwd, 'chats', said.id, 'ai', 'conversation.json'), 'utf8'));
	await writeFile(join(cwd, 'chats', said.id, 'ai', 'conversation.json'), JSON.stringify({ ...record, acpSessionId: 'gone' }));
	const third = restarted();
	const forgot = await third.wake(await third.find(said.id), { agent, env });
	forgot.prompt('上下文');
	await until(forgot, (s) => s.state === 'idle');
	assert.match(forgot.items.at(-1).text, new RegExp(`完整的记录在 chats/${said.id}/index\\.md`, 'u'));
	assert.match(forgot.items.at(-1).text, /- 用户：接上了吗\n {2}AI：接上了 fake-session-\d+/u);
	// Told once: what is said next is as it is.
	forgot.prompt('上下文 再说');
	await until(forgot, (s) => s.state === 'idle');
	assert.doesNotMatch(forgot.items.at(-1).text, /接着之前的对话/u);

	// Gone: its folder too.
	await third.remove(said.id);
	await assert.rejects(stat(join(cwd, 'chats', said.id)), /ENOENT/u);
	assert.deepEqual(await third.list(), []);
});

test('an older conversation record reads back with newer defaults and keeps its imported-session metadata', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const id = 'chat-20261101-120000';
	const created = '2026-11-01T12:00:00.000Z';
	const oldItems = [
		{ kind: 'user', id: 'old-user', text: '旧格式里的问题', quotes: ['保留的引用'] },
		{ kind: 'message', id: 'old-answer', text: '旧格式里的回答' },
	];
	const imported = { from: 'pi', session: 'pi-session', model: 'gpt-5.5' };
	await mkdir(join(cwd, 'chats', id, 'ai'), { recursive: true });
	await writeFile(join(cwd, 'chats', id, 'ai', 'conversation.json'), JSON.stringify({ id, agent, cwd, title: '旧格式', created, items: oldItems, imported }));

	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => sessions.closeAll());
	const restored = await sessions.find(id);
	assert.equal(restored.state, 'saved');
	assert.deepEqual(restored.items, oldItems);

	await store.save(restored.record());
	const saved = await store.read(id);
	assert.equal(saved.updated, created);
	assert.equal(saved.acpSessionId, null);
	assert.equal(saved.slug, null);
	assert.equal(saved.service, null);
	assert.deepEqual(saved.configOptions, []);
	assert.equal(saved.pageThrough, 'old-answer');
	assert.deepEqual(saved.items, oldItems);
	assert.deepEqual(saved.imported, imported);
});

test('renaming an unopened older conversation fills in the current record metadata', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: cwd, store });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const id = 'chat-20261101-120000';
	const created = '2026-11-01T12:00:00.000Z';
	const items = [{ kind: 'user', id: 'u', text: '之前的话' }];
	const folder = join(store.root, id, 'ai');
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, 'conversation.json'), JSON.stringify({ agent: { id: agent.id, name: agent.name }, cwd, title: '旧标题', created, items }));
	await writeFile(store.page(id), '---\ntitle: 旧标题\n---\n\n> 之前的话\n');
	await sessions.rename(id, '新标题');
	assert.deepEqual(await store.read(id), {
		id, agent: { id: agent.id, name: agent.name }, cwd, title: '新标题', named: true, created, updated: created,
		items, acpSessionId: null, slug: null, service: null, configOptions: [], pageThrough: 'u',
	});
	assert.equal(await readFile(store.page(id), 'utf8'), '---\ntitle: "新标题"\n---\n\n> 之前的话\n');
});

/** Where the notes are (the agent works there), with turns kept (turn-checkpoints.mjs) and conversations (chats/). */
async function notes(t) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-turns-')));
	const cwd = join(root, 'blog');
	await mkdir(cwd);
	const sessions = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store: new ChatStore(join(root, 'chats')), checkpoints: new TurnCheckpoints(cwd, join(root, 'cache')) });
	t.after(async () => {
		sessions.closeAll();
		await removed(root);
	});
	const env = { PATH: process.env.PATH };
	const say = async (session, text) => {
		session.prompt(text);
		await until(session, (s) => s.state === 'idle');
		await session.changesListed();
	};
	return { root, cwd, sessions, env, say };
}

test('what a turn changed listed at its end; each file looked at, put back; one changed again since named first', async (t) => {
	const { cwd, sessions, env, say } = await notes(t);
	const session = await sessions.start({ agent, cwd, env });
	await say(session, '写文件 a.md：一');
	const firstListing = session.changesListed();
	// Nothing changed: nothing listed.
	await say(session, '几块');
	assert.deepEqual((await session.changesListed()).files, []);
	assert.equal((await firstListing).files[0].path, 'a.md');
	await say(session, '写文件 a.md：二');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message', 'changes', 'user', 'message', 'user', 'message', 'changes']);
	assert.match(session.items[0].checkpoint, /^[0-9a-f]{40}$/u);
	const [made, changed] = session.items.filter((item) => item.kind === 'changes');
	assert.deepEqual(await session.changesListed(), { from: changed.from, to: changed.to, files: changed.files });
	assert.deepEqual(made.files, [{ path: 'a.md', status: 'added', copied: true, added: 1, removed: 0 }]);
	assert.deepEqual(changed.files, [{ path: 'a.md', status: 'changed', copied: true, added: 1, removed: 1 }]);
	assert.deepEqual(await session.changeOf(changed.id, 'a.md'), { path: 'a.md', before: '一\n', after: '二\n' });

	assert.deepEqual(await session.undo(changed.id), { changedSince: [], restored: ['a.md'], failed: [] });
	assert.equal(await readFile(join(cwd, 'a.md'), 'utf8'), '一\n');
	assert.deepEqual(session.items.at(-1).undone, ['a.md']);

	// Changed by hand since the first turn: named, not put back, unless asked again.
	await writeFile(join(cwd, 'a.md'), '我改的\n');
	assert.deepEqual(await session.undo(made.id, ['a.md']), { changedSince: ['a.md'], restored: [], failed: [] });
	assert.equal(await readFile(join(cwd, 'a.md'), 'utf8'), '我改的\n');
	await session.undo(made.id, ['a.md'], { force: true });
	await assert.rejects(stat(join(cwd, 'a.md')), /ENOENT/u);
	await assert.rejects(session.undo('nothing'), /没有这些改动/u);

	// Spoken to again as soon as a turn is over: what it changed listed at its end all the same, not after what came next.
	session.prompt('写文件 c.md：三');
	await until(session, (s) => s.state === 'idle');
	session.prompt('几块');
	await until(session, (s) => s.state === 'idle');
	await session.changesListed();
	assert.deepEqual(session.items.slice(-5).map((item) => item.kind), ['user', 'message', 'changes', 'user', 'message']);
});

test('working in a folder of its own: what a turn changed there listed with the notes’ (its `workspace`), looked at, put back, gone back to; the notes’ as before', async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-own-folder-')));
	const blog = join(root, 'blog');
	const own = join(root, 'chat-1');
	await mkdir(blog);
	await mkdir(own);
	const ownCheckpoints = new TurnCheckpoints(own, join(root, 'cache-own'));
	const sessions = new AgentSessions({
		binFolder: join(root, 'none'),
		env: process.env,
		store: new ChatStore(join(root, 'chats')),
		checkpoints: new TurnCheckpoints(blog, join(root, 'cache')),
		// Only the conversation's own folder kept (as the RetainNote keeps only those: workspace-checkpoints.mjs).
		workspaceCheckpoints: (cwd) => (cwd === own ? ownCheckpoints : null),
	});
	t.after(async () => {
		sessions.closeAll();
		await removed(root);
	});
	// The stand-in's notes are these (RETAINNOTE_BLOG_DIR); where it works, its own folder.
	const env = { PATH: process.env.PATH, RETAINNOTE_BLOG_DIR: blog };
	const say = async (session, text) => {
		session.prompt(text);
		await until(session, (s) => s.state === 'idle');
		await session.changesListed();
	};
	const session = await sessions.start({ agent, cwd: own, env });
	await say(session, '两处写文件 out/r.txt n.md：一');
	await say(session, '两处写文件 out/r.txt n.md：二');
	const [said] = session.items.filter((item) => item.kind === 'user');
	assert.match(said.workspaceCheckpoint, /^[0-9a-f]{40}$/u);
	const [made, changed] = session.items.filter((item) => item.kind === 'changes');
	// The notes' as they always were; its own folder's beside them.
	assert.deepEqual(made.files, [{ path: 'n.md', status: 'added', copied: true, added: 1, removed: 0 }]);
	assert.deepEqual(made.workspace.files, [{ path: 'out/r.txt', status: 'added', copied: true, added: 1, removed: 0 }]);
	assert.deepEqual(made.workspace.undone, []);
	assert.deepEqual(changed.workspace.files, [{ path: 'out/r.txt', status: 'changed', copied: true, added: 1, removed: 1 }]);
	assert.deepEqual(await session.changeOf(changed.id, 'out/r.txt', { where: 'workspace' }), { path: 'out/r.txt', before: '一\n', after: '二\n' });
	await assert.rejects(session.changeOf(changed.id, 'n.md', { where: 'workspace' }), /没有这些改动/u);
	assert.deepEqual(await session.changeOf(changed.id, 'n.md'), { path: 'n.md', before: '一\n', after: '二\n' });

	// Its own folder's file alone put back: the note's left.
	assert.deepEqual(await session.undo(changed.id, [], { workspace: ['out/r.txt'] }), { changedSince: [], restored: [], failed: [], workspace: { changedSince: [], restored: ['out/r.txt'] } });
	assert.equal(await readFile(join(own, 'out', 'r.txt'), 'utf8'), '一\n');
	assert.equal(await readFile(join(blog, 'n.md'), 'utf8'), '二\n');
	assert.deepEqual(session.items.find((item) => item.id === changed.id).workspace.undone, ['out/r.txt']);
	assert.deepEqual(session.items.find((item) => item.id === changed.id).undone, []);
	// Changed since the first turn (its file by hand, the note by the second turn): named first, each where it is.
	await writeFile(join(own, 'out', 'r.txt'), '我改的\n');
	assert.deepEqual(await session.undo(made.id), { changedSince: ['n.md'], restored: [], failed: [], workspace: { changedSince: ['out/r.txt'], restored: [] } });
	assert.equal(await readFile(join(own, 'out', 'r.txt'), 'utf8'), '我改的\n');

	// Gone back to before the first thing said, its files too: the one it made in its folder taken away, the note's too.
	await writeFile(join(own, 'out', 'r.txt'), '二\n');
	const back = await sessions.rewind(session.id, said.id, { files: true });
	assert.deepEqual(back, { text: '两处写文件 out/r.txt n.md：一', quotes: [], restored: ['n.md'], failed: [], workspace: { restored: ['out/r.txt'] } });
	await assert.rejects(stat(join(own, 'out', 'r.txt')), /ENOENT/u);
	await assert.rejects(stat(join(blog, 'n.md')), /ENOENT/u);
	assert.deepEqual(session.items, []);
});

test('gone back to before something said (回退): it and what came after taken out, its files put back, the agent told only what is left; another conversation from a turn (另开对话); found by its words', async (t) => {
	const { root, cwd, sessions, env, say } = await notes(t);
	const session = await sessions.start({ agent, cwd, env });
	await say(session, '写文件 a.md：一');
	await say(session, '写文件 b.md：二');
	await say(session, '几块');
	await until(session, (s) => s.pageThrough === s.items.at(-1).id);
	const [, second] = session.items.filter((item) => item.kind === 'user');

	// Another from the second turn: through its end (what it changed too), this one left as it is.
	const answer = session.items.find((item) => item.kind === 'message' && item.text.includes('b.md'));
	// Asked beside that answer (问问): kept with it, in its record, not said in it.
	session.keepAside({ id: 'aside-1', item: answer.id, selected: 'b.md', created: '2026-11-20T00:00:00.000Z', turns: [{ question: '这是什么', answer: '一个文件' }] });
	const fork = await sessions.fork(session.id, answer.id);
	assert.notEqual(fork.id, session.id);
	assert.match(fork.title, /（分支）$/u);
	assert.deepEqual(fork.forkOrigin, { conversationId: session.id, itemId: answer.id });
	const forked = await sessions.find(fork.id);
	assert.deepEqual(forked.summary().forkOrigin, fork.forkOrigin);
	assert.deepEqual(forked.items.map((item) => item.kind), ['user', 'message', 'changes', 'user', 'message', 'changes']);
	assert.equal(forked.state, 'saved');
	assert.equal((await readFile(join(root, 'chats', fork.id, 'index.md'), 'utf8')).match(/^> /gmu).length, 2);
	assert.deepEqual(forked.asides.map((aside) => aside.id), ['aside-1']);
	assert.equal(JSON.parse(await readFile(join(root, 'chats', fork.id, 'ai', 'conversation.json'), 'utf8')).asides[0].turns[0].answer, '一个文件');
	assert.doesNotMatch(await readFile(join(root, 'chats', fork.id, 'index.md'), 'utf8'), /一个文件/u);
	assert.equal(session.items.length, 8);

	// Back to before the second thing said, its file put back (b.md, made then, taken away; a.md left).
	const back = await sessions.rewind(session.id, second.id, { files: true });
	assert.deepEqual(back, { text: '写文件 b.md：二', quotes: [], restored: ['b.md'], failed: [] });
	await assert.rejects(stat(join(cwd, 'b.md')), /ENOENT/u);
	assert.equal(await readFile(join(cwd, 'a.md'), 'utf8'), '一\n');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message', 'changes']);
	// What was asked beside the answer taken out goes with it.
	assert.deepEqual(session.asides, []);
	const page = await readFile(join(root, 'chats', session.id, 'index.md'), 'utf8');
	assert.equal(page.match(/^> /gmu).length, 1);
	assert.doesNotMatch(page, /几块/u);
	// Its agent let go: spoken to, it begins anew, told the gist of what is left only.
	assert.equal(session.state, 'saved');
	await sessions.wake(session, { agent, env });
	await say(session, '上下文');
	assert.match(session.items.at(-1).text, /用户：写文件 a\.md：一/u);
	assert.doesNotMatch(session.items.at(-1).text, /b\.md|几块/u);
	await assert.rejects(sessions.rewind(session.id, 'nothing'), /没有这句话/u);

	// Found by their words, any case: the latest first, with where.
	assert.deepEqual((await sessions.search('B.MD')).map((found) => found.id), [fork.id]);
	const both = await sessions.search('写文件 a.md');
	assert.deepEqual(both.map((found) => found.id).sort(), [session.id, fork.id].sort());
	assert.deepEqual(both.find((found) => found.id === fork.id).hits[0], { kind: 'user', text: '写文件 a.md：一' });
	assert.deepEqual(await sessions.search('  '), []);
});

test('what goes with what is said is told as the host’s tell says; none given, plainly', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	t.after(() => removed(cwd));
	const where = { article: { title: '方法', path: 'method/index.md', brief: null }, selection: { start: 3, end: 4, text: '两行' } };
	const told = async (sessions) => {
		t.after(() => sessions.closeAll());
		const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
		session.prompt('上下文', where);
		await until(session, (s) => s.state === 'idle');
		return { text: session.items.at(-1).text, user: session.items.findLast((item) => item.kind === 'user') };
	};
	// The host's: each part asked of it, as it says it.
	const asked = [];
	const tell = {
		context: (context, part) => {
			asked.push(part);
			return context.article ? `[${part}: ${context.article.path}, ${context.selection?.start ?? '-'}]` : '';
		},
		untold: (text) => text.split('[')[0],
		editing: (article) => `edit ${article.path}`,
	};
	const hosted = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, tell });
	assert.equal(hosted.tell, tell);
	const hostedResult = await told(hosted);
	assert.match(hostedResult.text, /~~~~~~text\n上下文\n\n\[all: method\/index\.md, 3\]\n~~~~~~/u);
	assert.equal(hostedResult.user.context.selection, '第 3–4 行');
	assert.equal(hostedResult.user.context.selectionText, '两行');
	assert.deepEqual(asked, ['all']);
	// None given: plainly, marked <context>, no host's conventions.
	const plain = await told(new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env }));
	assert.match(plain.text, /~~~~~~text\n上下文\n\n<context>\n打开的文件：method\/index\.md\n选中的是它的第 3–4 行：\n```\n两行\n```\n<\/context>\n~~~~~~/u);
	assert.equal(plain.user.context.selectionText, '两行');
	assert.doesNotMatch(plain.text, /《|retainnote-context|brief/u);
});

test('the page open but not given is told an agent that keeps its session once, again when another is open', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const method = { slug: 'method', title: '方法', path: 'method/index.md' };
	const result = { slug: 'result', title: '结果', path: 'result/index.md' };
	const said = async (text, where) => {
		session.prompt(text, where);
		await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'message' && s.items.at(-1).text.includes(text));
		return session.items.at(-1).text;
	};
	const line = /作者正开着的页面：method\/index\.md（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）/u;
	assert.match(await said('上下文一', { open: method }), line);
	// The same page still open: not again.
	assert.doesNotMatch(await said('上下文二', { open: method }), /作者正开着的页面/u);
	// Another: told.
	assert.match(await said('上下文三', { open: result }), /作者正开着的页面：result\/index\.md/u);
	// Given (its chip clicked): the file given, not the open line too; then only open again, not told again.
	const given = await said('上下文四', { article: { ...result, brief: null }, open: result });
	assert.match(given, /打开的文件：result\/index\.md/u);
	assert.doesNotMatch(given, /作者正开着的页面/u);
	assert.doesNotMatch(await said('上下文五', { open: result }), /<context>/u);
	// None open, then the same one again: told (it may have been closed meanwhile).
	assert.doesNotMatch(await said('上下文六', {}), /<context>/u);
	assert.match(await said('上下文七', { open: result }), /作者正开着的页面：result\/index\.md/u);
	// What the author said shows no open page (not given).
	assert.equal(session.items.findLast((item) => item.kind === 'user').context.article, null);
});

test('one made ready is taken by the next begun with the same (no adapter started then); the idle beyond the latest few are put to sleep, woken when spoken to', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const log = join(cwd, 'adapters.log');
	const started = async () => (await readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).length;
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store: new ChatStore(join(cwd, 'chats')) });
	t.after(() => sessions.closeAll());
	const env = { PATH: process.env.PATH, FAKE_ACP_LOG: log };
	sessions.prepare({ agent, cwd, env });
	for (let waited = 0; (await started()) < 1 && waited < 5000; waited += 50) await new Promise((done) => setTimeout(done, 50));
	assert.equal(await started(), 1);
	// Not listed while made ready.
	assert.deepEqual(await sessions.list(), []);
	const first = await sessions.start({ agent, cwd, env });
	assert.equal(first.state, 'idle');
	assert.equal(await started(), 1, 'the one made ready, no other started');
	// For another service: not that one.
	const other = await sessions.start({ agent, cwd, env: { ...env, OTHER: '1' } });
	assert.equal(await started(), 2);

	// Spoken in one after the other: of those idle, beyond the latest three, the oldest put to sleep.
	const spoken = [first, other];
	for (let more = 0; more < 3; more += 1) {
		for (const session of spoken) {
			if (session.items.length || session.state !== 'idle') continue;
			session.prompt('几块');
			await until(session, (s) => s.state === 'idle');
		}
		if (more < 2) spoken.push(await sessions.start({ agent, cwd, env }));
	}
	await sessions.start({ agent, cwd, env });
	assert.deepEqual(spoken.map((session) => session.state), ['saved', 'saved', 'idle', 'idle']);
	// Spoken to again: woken, its session loaded again.
	await sessions.wake(first, { agent, env });
	first.prompt('接上了吗');
	await until(first, (s) => s.state === 'idle');
	assert.match(first.items.at(-1).text, /^接上了 fake-session-\d+$/u);
	assert.equal(first.items.some((item) => item.kind === 'error'), false, 'put to sleep is not a failure');
});

test('two Harnesses can prewarm independently with exact sandbox and article scope', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-spares-')));
	const sessions = new AgentSessions({ binFolder: cwd, processes: async () => [] });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const log = join(cwd, 'starts.log');
	const count = async () => (await readFile(log, 'utf8')).trim().split('\n').length;
	const env = { PATH: process.env.PATH, FAKE_ACP_LOG: log };
	const first = { agent, cwd, env, shellSandbox: true, slug: 'method' };
	const second = { agent: { ...agent, id: 'alternate' }, cwd, env };
	sessions.prepare(first);
	sessions.prepare(second);
	const alternate = await sessions.start(second);
	const scoped = await sessions.start({ ...first, shellSandbox: false, slug: 'results' });
	const original = await sessions.start(first);
	assert.equal(await count(), 3, 'two prewarmed adapters and one scope mismatch');
	assert.equal(original.shellSandbox, true);
	assert.equal(original.slug, 'method');
	assert.equal(scoped.shellSandbox, false);
	assert.equal(scoped.slug, 'results');
	assert.equal(alternate.agent.id, 'alternate');
	const fourth = await sessions.start(first);
	assert.equal([original, scoped].filter((session) => session.state === 'saved').length, 1, 'a duplicate is evicted before the other Harness');
	assert.equal(alternate.state, 'idle');
	assert.equal(fourth.state, 'idle');
});

test('a spare that expires before initialization cannot start an adapter', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-spare-expiry-')));
	const sessions = new AgentSessions({ binFolder: cwd });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const log = join(cwd, 'starts.log');
	const options = { agent, cwd, env: { PATH: process.env.PATH, FAKE_ACP_LOG: log } };
	t.mock.timers.enable({ apis: ['setTimeout'] });
	sessions.prepare(options);
	t.mock.timers.tick(90_000);
	t.mock.timers.reset();
	const session = await sessions.start(options);
	assert.equal(session.state, 'idle');
	assert.equal((await readFile(log, 'utf8')).trim().split('\n').length, 1);
});

async function waitForProcessExit(pid) {
	for (let waited = 0; waited < 3000; waited += 25) {
		try {
			process.kill(pid, 0);
		} catch (error) {
			if (error.code === 'ESRCH') return;
			throw error;
		}
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	assert.fail('the ACP process should have exited');
}

test('spare RSS over budget is reclaimed and the next request can cold start', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-spare-budget-')));
	const log = join(cwd, 'starts.log');
	const sessions = new AgentSessions({
		binFolder: cwd,
		processes: async () => {
			const pid = Number((await readFile(log, 'utf8')).trim());
			return [{ pid, ppid: process.pid, pgid: pid, command: 'node', rssKiB: 600 * 1024 }];
		},
	});
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const options = { agent, cwd, env: { PATH: process.env.PATH, FAKE_ACP_LOG: log } };
	sessions.prepare(options);
	let pid = 0;
	for (let waited = 0; waited < 5000 && !pid; waited += 25) {
		pid = Number((await readFile(log, 'utf8').catch(() => '')).trim());
		if (!pid) await new Promise((resolve) => setTimeout(resolve, 25));
	}
	assert.ok(pid);
	await waitForProcessExit(pid);
	assert.equal((await sessions.start(options)).state, 'idle');
	assert.equal((await readFile(log, 'utf8')).trim().split('\n').length, 2);
});

test('a startup cancelled during ACP initialize closes the adapter promptly', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-start-abort-')));
	const sessions = new AgentSessions({ binFolder: cwd });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const log = join(cwd, 'starts.log');
	const abort = new AbortController();
	const ready = sessions.start({ agent, cwd, env: { PATH: process.env.PATH, FAKE_ACP_LOG: log, FAKE_ACP_INITIALIZE_DELAY_MS: '10000' }, signal: abort.signal });
	const rejected = assert.rejects(ready, { name: 'AbortError' });
	let pid = 0;
	for (let waited = 0; waited < 5000 && !pid; waited += 25) {
		pid = Number((await readFile(log, 'utf8').catch(() => '')).trim());
		if (!pid) await new Promise((resolve) => setTimeout(resolve, 25));
	}
	assert.ok(pid, 'the adapter received initialize');
	abort.abort();
	await rejected;
	assert.deepEqual(sessions.live(), []);
	await waitForProcessExit(pid);
});

test('sleep force-stops an ACP process group when a descendant ignores SIGTERM', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-child-cleanup-')));
	t.after(() => removed(cwd));
	const pidFile = join(cwd, 'stubborn.pid');
	const wrapper = join(cwd, 'adapter.mjs');
	const fakeAcp = new URL('../../../tests/e2e/fake-agents/fake-acp.mjs', import.meta.url).href;
	await writeFile(wrapper, [
		"import { spawn } from 'node:child_process';",
		"import { writeFileSync } from 'node:fs';",
		"const child = spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);\"], { stdio: 'ignore' });",
		`writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
		`await import(${JSON.stringify(fakeAcp)});`,
	].join('\n'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({
		agent: { id: 'stubborn-acp', name: 'Stubborn ACP', acp: `${JSON.stringify(process.execPath)} ${JSON.stringify(wrapper)}` },
		cwd,
		env: { PATH: process.env.PATH, FAKE_STUBBORN_PID: pidFile },
	});
	const alive = (pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	const waitUntilGone = async (pid) => {
		for (let waited = 0; alive(pid) && waited < 3000; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25));
		assert.equal(alive(pid), false, 'the stubborn child process should be gone after the grace period');
	};
	session.stopWait = 150;
	const sleptPid = Number(await readFile(pidFile, 'utf8'));
	assert.ok(sleptPid > 0);
	session.sleep();
	await waitUntilGone(sleptPid);

	await sessions.wake(session, {
		agent: { id: 'stubborn-acp', name: 'Stubborn ACP', acp: `${JSON.stringify(process.execPath)} ${JSON.stringify(wrapper)}` },
		env: { PATH: process.env.PATH, FAKE_STUBBORN_PID: pidFile },
	});
	const closedPid = Number(await readFile(pidFile, 'utf8'));
	assert.ok(closedPid > 0 && closedPid !== sleptPid);
	session.close();
	await waitUntilGone(closedPid);
});

test('a step still going when its turn is over is cut off, not left turning: its end not told, a turn stopped by force, the RetainNote gone', async (t) => {
	const { session, until } = await conversation(t);
	session.prompt('漏掉');
	await until((s) => s.state === 'idle');
	assert.equal(session.items.find((item) => item.id === 'lost').status, 'interrupted');

	// Told to stop, it does not: stopped by force a while later, said so; spoken to again, it goes on.
	session.stopWait = 200;
	session.prompt('卡住');
	await until((s) => s.items.some((item) => item.id === 'stuck'));
	session.cancel();
	await until((s) => s.state === 'saved');
	assert.equal(session.items.find((item) => item.id === 'stuck').status, 'interrupted');
	assert.match(session.items.at(-1).title, /停不下来，已经强制停下/u);
});

test('read back after the RetainNote went mid-turn: what was going is cut off, a subagent too', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	session.prompt('子代理');
	await new Promise((resolve) => {
		const stop = session.subscribe(() => session.items.some((item) => item.subagents?.some((agent) => agent.status === 'running')) && (stop(), resolve()));
	});
	// Gone as it worked: what it was is what was last written.
	await store.save(session.record());
	const back = await new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store }).find(session.id);
	const call = back.items.find((item) => item.subagents);
	assert.equal(call.status, 'interrupted');
	assert.ok(call.subagents.every((agent) => agent.status !== 'running' && agent.status !== 'waiting'));
	assert.ok(call.subagents.some((agent) => agent.status === 'interrupted'));
});

test('a file’s change kept as the change and a few lines around it, not the whole file twice', async () => {
	const { trimmedDiff } = await import('../agent-sessions.mjs');
	const lines = Array.from({ length: 1000 }, (_, at) => `第 ${at + 1} 行`);
	const changed = lines.map((line, at) => (at === 499 ? '改过的第 500 行' : line));
	const kept = trimmedDiff({ type: 'diff', path: '/a/index.md', oldText: lines.join('\n'), newText: changed.join('\n') });
	assert.equal(kept.oldText, '第 497 行\n第 498 行\n第 499 行\n第 500 行\n第 501 行\n第 502 行\n第 503 行');
	assert.equal(kept.newText, '第 497 行\n第 498 行\n第 499 行\n改过的第 500 行\n第 501 行\n第 502 行\n第 503 行');
	assert.equal(kept.line, 497);
	// A small one, a new file, what is not a diff: as they are.
	const small = { type: 'diff', path: '/a/b.md', oldText: 'a\nb', newText: 'a\nc' };
	assert.equal(trimmedDiff(small), small);
	const made = trimmedDiff({ type: 'diff', path: '/a/new.py', oldText: null, newText: lines.join('\n') });
	assert.equal(made.oldText, null);
	assert.equal(made.newText.split('\n').length, 401);
	assert.match(made.newText, /…（还有 600 行）$/u);
	const text = { type: 'content', content: { type: 'text', text: 'x' } };
	assert.equal(trimmedDiff(text), text);
});

test('a conversation titled by its first words, not a formula selected or quoted: the formula\'s words when it is all', () => {
	assert.equal(titleFrom('\\begin{array}{l} \\mathcal {H} _ {elec} \\Phi\n\n这一步为什么能分开？'), '这一步为什么能分开？');
	assert.equal(titleFrom('> 引用的一段\n就没有研究不使用 slater 行列式的吗?'), '引用的一段');
	assert.equal(titleFrom('$$\n\\mathcal{H}_{elec}\\Phi = E\\Phi\n$$'), 'H elec = E');
	assert.equal(titleFrom('把这一页的要点记进笔记'), '把这一页的要点记进笔记');
	// A formula of a letter or two: no title.
	assert.equal(titleFrom('$$\n\\mathcal{H}\n$$'), '');
	assert.equal(titleFrom('很长'.repeat(30)).length, 41);
});

test('spoken to while its agent is being started again (another model just chosen): it waits for it, then is told', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const env = { PATH: process.env.PATH };
	const session = await sessions.start({ agent, cwd, env });
	session.sleep();
	assert.equal(session.state, 'saved');
	const waking = sessions.wake(session, { agent, env });
	assert.equal(session.state, 'starting');
	assert.equal(await session.ready(), session);
	assert.equal(session.state, 'idle');
	await waking;
	session.prompt('几块');
	await until(session, (s) => s.state === 'idle' && s.items.length > 1);
	assert.equal(session.items.at(-1).kind, 'message');
	assert.equal(await session.ready(), session);
});

test('woken after it was put to sleep: the model and effort chosen before, not its agent’s own defaults', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const env = { PATH: process.env.PATH };
	const session = await sessions.start({ agent, cwd, env });
	await session.configure('model', 'large');
	await session.configure('thought_level', 'high');
	// As ten minutes idle does: its agent stopped; started again, it has its own defaults (small, medium) till told.
	session.sleep();
	await sessions.wake(session, { agent, env });
	const chosen = () => session.configOptions.map((option) => [option.id, option.currentValue]);
	assert.deepEqual(chosen(), [['mode', 'default'], ['model', 'large'], ['thought_level', 'high']]);
	// A value its agent no longer offers is left as it has it.
	session.configOptions = session.configOptions.map((option) => (option.id === 'model' ? { ...option, currentValue: 'gone' } : option));
	session.sleep();
	await sessions.wake(session, { agent, env });
	assert.deepEqual(chosen(), [['mode', 'default'], ['model', 'small'], ['thought_level', 'high']]);
});

test('woken twice at once (a word said just as another model is chosen): one agent started, both given it', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const env = { PATH: process.env.PATH };
	const session = await sessions.start({ agent, cwd, env });
	session.sleep();
	const states = [];
	session.subscribe((event) => event.type === 'session' && states.push(event.session.state));
	// Each given it once it can be spoken to, not while it is still starting.
	const whenGiven = (woken) => woken.then((given) => [given, given.state]);
	const [first, second] = await Promise.all([whenGiven(sessions.wake(session, { agent, env })), whenGiven(sessions.wake(session, { agent, env }))]);
	assert.deepEqual(first, [session, 'idle']);
	assert.deepEqual(second, [session, 'idle']);
	assert.equal(session.state, 'idle');
	// Started once: one `starting`, then `idle`.
	assert.equal(states.filter((state) => state === 'starting').length, 1);
});

test('what each turn used, as its agent says it, noted for 用量: its tokens with its answer, what its cost grew by; nothing made up', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	const noted = [];
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, usage: { record: (entry) => noted.push(entry) } });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const idle = () => new Promise((resolve) => {
		const stop = session.subscribe(() => {
			if (session.state !== 'idle') return;
			queueMicrotask(() => stop());
			resolve();
		});
	});
	session.prompt('用量');
	await idle();
	assert.deepEqual(noted, [
		{ conversation: session.id, agent: 'claude', agentName: 'Claude', model: 'Small', cost: 0.42, currency: 'USD' },
		{ conversation: session.id, agent: 'claude', agentName: 'Claude', model: 'Small', input: 1200, output: 300, cacheRead: 5000, cacheWrite: 0, turn: true },
	]);
	// The whole of it said again, grown: what it grew by.
	noted.length = 0;
	session.prompt('用量');
	await idle();
	assert.equal(noted[0].cost.toFixed(2), '0.42');
	// A turn its agent says nothing of: nothing noted.
	noted.length = 0;
	session.prompt('你好');
	await idle();
	assert.deepEqual(noted, []);
});

test('the host’s before and after each turn: what it tells with it (the memory told once to an agent that keeps its session, again when it changes), told of each turn over however it ended', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	t.after(() => removed(cwd));
	let key = 'k1';
	const over = [];
	const tell = {
		context: (context) => (context.memory ? `[memory ${context.memory.key}]` : ''),
		untold: (text) => text.split('[')[0],
		editing: (article) => `edit ${article.path}`,
	};
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, tell, beforeTurn: async () => ({ memory: { folder: '.agents/memory', index: '', preferences: '', key } }), turnOver: (session) => over.push(session.items.at(-1).kind) });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const said = async (text) => {
		session.prompt(text);
		await until(session, (s) => s.state === 'idle');
		return session.items.at(-1).text;
	};
	assert.match(await said('上下文 一'), /\[memory k1\]/u);
	assert.doesNotMatch(await said('上下文 二'), /\[memory/u);
	key = 'k2';
	assert.match(await said('上下文 三'), /\[memory k2\]/u);
	// Gone wrong too.
	session.prompt('出错');
	await until(session, (s) => s.state === 'idle');
	assert.equal(over.length, 4);
	assert.equal(over.at(-1), 'error');
});

test('how to cite the notes is told once to an agent that keeps its session, not with each thing said', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-sessions-'));
	t.after(() => removed(cwd));
	const tell = {
		context: (context) => (context.cite ? '[cite]' : ''),
		untold: (text) => text.split('[')[0],
		editing: (article) => `edit ${article.path}`,
	};
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, tell });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const said = async (text) => {
		session.prompt(text, { cite: true });
		await until(session, (s) => s.state === 'idle');
		return session.items.at(-1).text;
	};
	assert.match(await said('上下文 一'), /\[cite\]/u);
	assert.doesNotMatch(await said('上下文 二'), /\[cite\]/u);
});

test('opened, woken, its model chosen: when it was last spoken in stays as it was (the list keeps its order); spoken to: now', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const env = { PATH: process.env.PATH };
	const first = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	const said = await first.start({ agent, cwd, env });
	said.prompt('几块');
	await until(said, (s) => s.state === 'idle');
	first.closeAll();
	// Spoken in a month ago.
	const file = join(cwd, 'chats', said.id, 'ai', 'conversation.json');
	const old = '2026-10-01T08:00:00.000Z';
	await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), updated: old }));

	const second = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => second.closeAll());
	const back = await second.find(said.id);
	await second.wake(back, { agent, env });
	await back.configure('model', 'large');
	await new Promise((resolve) => setTimeout(resolve, 900));
	assert.equal(back.updated, old);
	assert.equal(back.summary().updated, old);
	assert.equal(JSON.parse(await readFile(file, 'utf8')).updated, old);

	back.prompt('接上了吗');
	await until(back, (s) => s.state === 'idle');
	await new Promise((resolve) => setTimeout(resolve, 900));
	assert.ok(Date.parse(JSON.parse(await readFile(file, 'utf8')).updated) > Date.now() - 60_000);
});

test('listed while one is read back (opened just then): it is in the list, once', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const env = { PATH: process.env.PATH };
	const first = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	const said = await first.start({ agent, cwd, env });
	said.prompt('几块');
	await until(said, (s) => s.state === 'idle');
	first.closeAll();
	const second = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => second.closeAll());
	for (let round = 0; round < 5; round += 1) {
		const listing = second.list();
		await second.find(said.id);
		assert.deepEqual((await listing).map((entry) => entry.id), [said.id]);
	}
});

test('each turn kept with what was said to begin it: when, by which AI and model, how it ended, what it used as its agent said it; kept in chats/ and read back; a conversation of before, none', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'agent-sessions-')));
	t.after(() => removed(cwd));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const turnOf = (text) => session.items.findLast((item) => item.kind === 'user' && item.text === text).turn;

	// Its tokens with its answer, what it cost said apart (as Claude Code says it): both the turn's.
	const before = Date.now();
	session.prompt('用量');
	assert.equal(turnOf('用量').endedAt, undefined);
	await until(session, (s) => s.state === 'idle');
	const used = turnOf('用量');
	assert.ok(used.startedAt >= before && used.endedAt >= used.startedAt);
	assert.deepEqual({ ...used, startedAt: 0, endedAt: 0 }, {
		startedAt: 0,
		endedAt: 0,
		ended: 'done',
		agent: { id: 'claude', name: 'Claude' },
		model: { value: 'small', name: 'Small' },
		usage: { input: 1200, output: 300, cacheRead: 5000, cacheWrite: 0, cacheReported: true, tokens: true, cost: { amount: 0.42, currency: 'USD' } },
	});
	// Another model chosen: the next turn's.
	await session.configure('model', 'large');
	// A turn its agent says nothing of: when, and how it ended, only.
	session.prompt('你好');
	await until(session, (s) => s.state === 'idle');
	assert.equal(turnOf('你好').ended, 'done');
	assert.deepEqual(turnOf('你好').model, { value: 'large', name: 'Large' });
	assert.equal(turnOf('你好').usage, undefined);
	// Stopped: so; gone on with (继续): begun again, ended again.
	session.prompt('慢慢来');
	await until(session, (s) => s.items.some((item) => item.id === 'slow'));
	session.cancel();
	await until(session, (s) => s.state === 'idle');
	assert.equal(turnOf('慢慢来').ended, 'stopped');
	const stopped = turnOf('慢慢来').endedAt;
	session.again();
	assert.equal(turnOf('慢慢来').ended, undefined);
	await until(session, (s) => s.state === 'idle');
	assert.equal(turnOf('慢慢来').ended, 'done');
	assert.ok(turnOf('慢慢来').startedAt >= stopped);
	// Words in between (插话) begin no turn.
	assert.ok(session.items.filter((item) => item.kind === 'user').every((item) => item.turn));

	// Kept, and read back as it was.
	sessions.closeAll();
	const record = JSON.parse(await readFile(join(cwd, 'chats', session.id, 'ai', 'conversation.json'), 'utf8'));
	assert.equal(record.items.find((item) => item.kind === 'user' && item.text === '用量').turn.usage.cost.amount, 0.42);
	const again = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store });
	t.after(() => again.closeAll());
	const back = await again.find(session.id);
	assert.deepEqual(back.items.find((item) => item.kind === 'user' && item.text === '用量').turn, used);

	// A conversation kept before turns were: read back as it was, without them.
	const old = { ...record, id: 'chat-20261101-120000', items: record.items.map(({ turn: _turn, ...item }) => item) };
	await mkdir(join(cwd, 'chats', old.id, 'ai'), { recursive: true });
	await writeFile(join(cwd, 'chats', old.id, 'ai', 'conversation.json'), JSON.stringify(old));
	await writeFile(join(cwd, 'chats', old.id, 'index.md'), '---\ntitle: 旧的\n---\n');
	const read = await again.find(old.id);
	assert.ok(read.items.length > 0 && read.items.every((item) => !('turn' in item)));
});

test('an answer that never pauses is written as it comes, not only once it is over', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'agent-steady-'));
	const store = new ChatStore(join(cwd, 'chats'));
	const sessions = new AgentSessions({ binFolder: cwd, store });
	t.after(async () => {
		sessions.closeAll();
		await removed(cwd);
	});
	const session = await sessions.start({ agent, cwd });
	const saved = [];
	const save = store.save.bind(store);
	store.save = (record, options) => {
		saved.push({ at: performance.now(), running: session.state === 'running', words: JSON.stringify(record.items).length });
		return save(record, options);
	};
	const from = performance.now();
	// Words every 15 ms for some seconds, never 400 ms apart.
	const turn = session.prompt('压测');
	await new Promise((resolve) => setTimeout(resolve, 5000));
	assert.equal(session.state, 'running');
	const during = saved.filter(({ running }) => running);
	// The first within two seconds or so, then again; not at every word.
	assert.ok(during.length >= 2 && during.length <= 4, JSON.stringify(saved));
	assert.ok(during[0].at - from < 3000, JSON.stringify(saved));
	assert.ok(during.at(-1).words > during[0].words);
	assert.match(await readFile(join(cwd, 'chats', session.id, 'ai', 'conversation.json'), 'utf8'), /第 1 步/u);
	await session.cancel();
	await turn;
});
