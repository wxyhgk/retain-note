import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { AgentSettings } from './agent-settings.mjs';
import { agentDispatch } from './automation-dispatch.mjs';
import { Automations } from './automations.mjs';
import { AiServices } from './ai-services.mjs';
import { panelConversations } from './panel-conversations.mjs';

/** A time on this machine's clock. */
const at = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'automations-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	return root;
}

/** A clock the test moves. */
function clock(start) {
	const time = { now: start };
	return { time, now: () => time.now };
}

/** A dispatch that tells what it was given and ends as `outcome` says (a promise never settled: still running). */
function recorder(outcome = () => Promise.resolve({ status: 'succeeded' })) {
	const told = [];
	const dispatch = async (task, run, started) => {
		told.push({ task: task.id, prompt: task.prompt, run: run.id });
		await started(`chat-${told.length}`);
		return outcome(task, run);
	};
	return { told, dispatch };
}

const daily = { name: '晨读论文', prompt: '看看 ChemRxiv 上新的论文', agent: 'pi', rule: { unit: 'daily', hour: 8, minute: 0 } };

test('a task made: its next run the next 08:00; changed, paused, resumed, removed', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const { time, now } = clock(at(2026, 11, 22, 7, 0));
	const automations = new Automations({ file, now, dispatch: recorder().dispatch });
	const made = await automations.create({ ...daily, options: { model: 'deepseek/deepseek-flash', bad: 3 } });
	assert.equal(made.nextRunAt, at(2026, 11, 22, 8, 0));
	assert.equal(made.reuse, true);
	assert.deepEqual(made.options, { model: 'deepseek/deepseek-flash' });
	assert.deepEqual(made.runs, []);

	time.now = at(2026, 11, 22, 9, 0);
	const changed = await automations.update(made.id, { rule: { unit: 'weekly', hour: 8, minute: 0, weekdays: [1] } });
	assert.equal(changed.nextRunAt, at(2026, 11, 23, 8, 0));
	assert.equal(changed.name, '晨读论文');

	const paused = await automations.pause(made.id);
	assert.equal(paused.enabled, false);
	assert.equal(paused.nextRunAt, null);
	// Paused over its time: not run then, nor when resumed.
	time.now = at(2026, 11, 24, 12, 0);
	assert.deepEqual(await automations.tick(), []);
	const resumed = await automations.pause(made.id, false);
	assert.equal(resumed.nextRunAt, at(2026, 11, 30, 8, 0));

	await assert.rejects(automations.create({ ...daily, name: ' ' }), (error) => error.statusCode === 400);
	await assert.rejects(automations.create({ ...daily, rule: { unit: 'weekly', weekdays: [] } }), (error) => error.statusCode === 400);

	await automations.remove(made.id);
	assert.deepEqual((await automations.list()).tasks, []);
	await assert.rejects(automations.get(made.id), (error) => error.statusCode === 404);
});

test('claimed before it is dispatched: two servers looking at once dispatch its run once', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const { time, now } = clock(at(2026, 11, 22, 7, 0));
	const first = recorder();
	const second = recorder();
	const one = new Automations({ file, now, dispatch: first.dispatch });
	const other = new Automations({ file, now, dispatch: second.dispatch });
	const task = await one.create({ ...daily, rule: { unit: 'minute', interval: 5 } });
	assert.equal(task.nextRunAt, at(2026, 11, 22, 7, 5));

	time.now = at(2026, 11, 22, 7, 5) + 1000;
	const [a, b] = await Promise.all([one.tick(), other.tick()]);
	await Promise.all([one.settled(), other.settled()]);
	assert.equal(a.length + b.length, 1);
	assert.equal(first.told.length + second.told.length, 1);
	const shown = await one.get(task.id);
	assert.equal(shown.runs.length, 1);
	assert.equal(shown.runs[0].status, 'succeeded');
	assert.equal(shown.runs[0].trigger, 'schedule');
	assert.equal(shown.runs[0].missed, false);
	assert.equal(shown.runs[0].conversationId, 'chat-1');
	// Its conversation kept: the next run goes on in it.
	assert.equal(shown.conversationId, 'chat-1');
	assert.equal(shown.nextRunAt, at(2026, 11, 22, 7, 10));
	// Looked at again in the same minute: nothing due.
	assert.deepEqual(await one.tick(), []);
	assert.deepEqual(await other.tick(), []);
});

test('missed while the RetainNote was closed: run once when it starts, not once for every time missed', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const { time, now } = clock(at(2026, 11, 20, 7, 0));
	const before = new Automations({ file, now, dispatch: recorder().dispatch });
	const task = await before.create(daily);
	// Closed for five days (five 08:00s), opened at noon.
	time.now = at(2026, 11, 25, 12, 0);
	const { told, dispatch } = recorder();
	const after = new Automations({ file, now, dispatch, pollEvery: 60 * 60_000 });
	t.after(() => after.stop());
	await after.start();
	await after.settled();
	assert.equal(told.length, 1);
	const shown = await after.get(task.id);
	assert.equal(shown.runs.length, 1);
	assert.equal(shown.runs[0].missed, true);
	assert.equal(shown.runs[0].due, at(2026, 11, 20, 8, 0));
	assert.equal(shown.nextRunAt, at(2026, 11, 26, 8, 0));
});

test('a server started again: the runs the one before left running are stopped; another running server\'s are not', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const { now } = clock(at(2026, 11, 22, 7, 0));
	// Never over: still running when its server goes.
	const before = new Automations({ file, now, dispatch: recorder(() => new Promise(() => {})).dispatch });
	const task = await before.create(daily);
	await before.runNow(task.id);
	// Run now while it runs: refused.
	await assert.rejects(before.runNow(task.id), (error) => error.statusCode === 409);
	// One of another server, still running (its process there).
	const data = JSON.parse(await readFile(file, 'utf8'));
	data.runs.push({ ...data.runs[0], id: 'run-other', owner: 'other', pid: 999_999 });
	await writeFile(file, JSON.stringify(data));

	const after = new Automations({ file, now, dispatch: recorder().dispatch, alive: (pid) => pid === 999_999, pollEvery: 60 * 60_000 });
	t.after(() => after.stop());
	await after.start();
	const runs = (await after.get(task.id)).runs;
	assert.deepEqual(
		runs.map((run) => [run.id === 'run-other' ? 'other' : 'before', run.status]),
		[
			['other', 'running'],
			['before', 'stopped'],
		],
	);
	assert.match(runs[1].error, /关掉/u);
	// Its owner and process are the server's own business, not shown.
	assert.equal('owner' in runs[0], false);
});

test('due again while its run still goes: skipped, said so, not dispatched twice', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const { time, now } = clock(at(2026, 11, 22, 7, 0));
	let finish;
	const { told, dispatch } = recorder(() => new Promise((resolve) => (finish = resolve)));
	const automations = new Automations({ file, now, dispatch });
	const task = await automations.create({ ...daily, rule: { unit: 'minute', interval: 1 } });
	time.now = at(2026, 11, 22, 7, 1);
	await automations.tick();
	time.now = at(2026, 11, 22, 7, 2);
	await automations.tick();
	assert.equal(told.length, 1);
	assert.deepEqual((await automations.get(task.id)).runs.map((run) => run.status), ['skipped', 'running']);
	await new Promise((resolve) => setTimeout(resolve, 20));
	finish({ status: 'failed', error: '模型用不了' });
	await automations.settled();
	const runs = (await automations.get(task.id)).runs;
	assert.deepEqual(runs.map((run) => run.status), ['skipped', 'failed']);
	assert.equal(runs[1].error, '模型用不了');
	assert.equal(runs[1].ended, at(2026, 11, 22, 7, 2));
});

test('a file the author broke is not written over', async (t) => {
	const file = join(await folder(t), 'automations.json');
	await writeFile(file, '{ broken');
	const automations = new Automations({ file, dispatch: recorder().dispatch });
	await assert.rejects(automations.create(daily), (error) => error.statusCode === 500);
	assert.equal(await readFile(file, 'utf8'), '{ broken');
});

test('dispatched to the AI panel (the stand-in agent): the prompt told it, each run in the task\'s one conversation, or a new one each run', async (t) => {
	// Node runs after hooks in registration order. Close the agents before
	// removing their working directories, which Windows locks until exit.
	let conversations;
	t.after(() => conversations?.closeAll());
	const root = await folder(t);
	const blogRoot = join(root, 'blog');
	const { mkdir } = await import('node:fs/promises');
	await mkdir(blogRoot);
	const settingsFile = join(root, '.retainnote-settings.json');
	// The browser tests' stand-ins only (tests/e2e/fake-agents): never a real AI.
	const standIns = fileURLToPath(new URL('../../../../tests/e2e/fake-agents', import.meta.url));
	const agentSettings = new AgentSettings(settingsFile, { env: { RETAINNOTE_TERMINAL_AGENT_DIR: standIns, RETAINNOTE_AGENTS_ON: 'claude' } });
	conversations = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store: new ChatStore(join(root, 'chats')) });
	const panel = panelConversations({ blogRoot, conversations, agentSettings, aiServices: new AiServices(settingsFile), drive: { root: async () => null }, programEnv: () => ({ PATH: process.env.PATH ?? '' }) });
	const automations = new Automations({ file: join(root, 'chats', 'automations.json'), dispatch: agentDispatch({ panel, conversations }) });

	const task = await automations.create({ name: '晨读论文', prompt: '上下文：看看新论文', agent: 'claude', options: { model: 'large' }, rule: { unit: 'daily', hour: 8, minute: 0 } });
	await automations.runNow(task.id);
	await automations.settled();
	let shown = await automations.get(task.id);
	assert.equal(shown.runs[0].status, 'succeeded');
	const id = shown.conversationId;
	assert.ok(id);
	const session = await conversations.find(id);
	assert.equal(session.title, '晨读论文');
	assert.equal(session.configOptions.find((option) => option.id === 'model').currentValue, 'large');
	const answers = () => session.items.filter((item) => item.kind === 'message').map((item) => item.text);
	assert.match(answers()[0], /看看新论文/u);
	// Begun by the task, not the author: said so in the list (progress.mjs), so the page leaves it to the task's notice.
	assert.equal(session.items.find((item) => item.kind === 'user').via, 'automation');
	assert.equal(session.summary().lastTurn.automated, true);
	assert.equal(session.summary().lastTurn.quiet, undefined);

	// Again: the same conversation goes on.
	await automations.runNow(task.id);
	await automations.settled();
	shown = await automations.get(task.id);
	assert.deepEqual(shown.runs.map((run) => [run.status, run.conversationId]), [['succeeded', id], ['succeeded', id]]);
	assert.equal(session.items.filter((item) => item.kind === 'user').length, 2);

	// A new conversation each run.
	await automations.update(task.id, { reuse: false });
	await automations.runNow(task.id);
	await automations.settled();
	shown = await automations.get(task.id);
	assert.equal(shown.runs[0].status, 'succeeded');
	assert.notEqual(shown.runs[0].conversationId, id);
	assert.equal(shown.conversationId, null);

	// An AI the panel has not: failed, said why.
	await automations.update(task.id, { agent: 'nobody' });
	await automations.runNow(task.id);
	await automations.settled();
	shown = await automations.get(task.id);
	assert.equal(shown.runs[0].status, 'failed');
	assert.match(shown.runs[0].error, /nobody/u);
});
