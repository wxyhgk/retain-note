import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { splitQuiet } from '@blog/agents/quiet.mjs';
import { AgentSettings } from '../ai/agent-settings.mjs';
import { agentDispatch } from '../ai/automation-dispatch.mjs';
import { Automations } from '../ai/automations.mjs';
import { AiServices } from '../ai/ai-services.mjs';
import { panelConversations } from '../ai/panel-conversations.mjs';
import { retainnoteTell } from '../ai/retainnote-agents.mjs';
import { automationNotice } from './automation-notices.mjs';
import { Notifier } from './notifier.mjs';
import { SessionNotices } from './session-notices.mjs';

/** Scheduled tasks told the AI panel's stand-in agent, their runs and turns told a notifier (always: at the Mac too). */
async function setUp(t) {
	const root = await mkdtemp(join(tmpdir(), 'automation-notices-'));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify({ notify: { always: true } }));
	const notifier = new Notifier({ settingsFile });
	const got = [];
	notifier.addChannel({ name: 'test', ready: () => true, send: async (notice) => void got.push(notice) });
	const automating = new Set();
	const notices = new SessionNotices({ notifier, automating });
	// The browser tests' stand-ins only (tests/e2e/fake-agents): never a real AI.
	const standIns = fileURLToPath(new URL('../../../../tests/e2e/fake-agents', import.meta.url));
	const agentSettings = new AgentSettings(settingsFile, { env: { RETAINNOTE_TERMINAL_AGENT_DIR: standIns, RETAINNOTE_AGENTS_ON: 'claude' } });
	const conversations = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store: new ChatStore(join(root, 'chats')), tell: retainnoteTell, turnOver: (session) => notices.turnOver(session), changed: (session, event) => notices.changed(session, event) });
	// Its conversations closed before their folder is removed: removed while one still wrote there, the removal failed
	// (ENOTEMPTY), node:test skipped the cleanups after it, and the stand-in agent left running kept the file's process,
	// and the whole run of the server's tests, from ending.
	t.after(async () => {
		conversations.closeAll();
		notices.stop();
		notifier.stop();
		await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`));
	});
	const panel = panelConversations({ blogRoot, conversations, agentSettings, aiServices: new AiServices(settingsFile), drive: { root: async () => null }, programEnv: () => ({ PATH: process.env.PATH ?? '' }) });
	const sending = [];
	const automations = new Automations({
		file: join(root, 'chats', 'automations.json'),
		dispatch: agentDispatch({ panel, conversations, running: automating }),
		ended: (task, run, outcome) => {
			const notice = automationNotice(task, run, outcome);
			if (notice) sending.push(notifier.send(notice));
		},
	});
	/** A run of `task` now, once it is over and what it told is sent. */
	const run = async (task) => {
		await automations.runNow(task.id);
		await automations.settled();
		await Promise.all(sending);
		await new Promise((resolve) => setTimeout(resolve, 100));
		return (await automations.get(task.id)).runs[0];
	};
	return { got, automations, conversations, run };
}

const rule = { unit: 'daily', hour: 8, minute: 0 };

test('a run with nothing new ([quiet]): no notice, its answer marked quiet in the conversation; the AI was told how', async (t) => {
	const { got, automations, conversations, run } = await setUp(t);
	const task = await automations.create({ name: '晨读论文', prompt: '看看有没有新的论文', agent: 'claude', rule });
	const done = await run(task);
	assert.equal(done.status, 'succeeded');
	assert.equal(done.quiet, true);
	assert.deepEqual(got, []);
	const session = await conversations.find(done.conversationId);
	const answer = session.items.findLast((item) => item.kind === 'message');
	assert.equal(splitQuiet(answer.text).quiet, true);
	assert.equal(typeof answer.quiet, 'number');
	// What the author sees of what they asked: the task's words only, not what the RetainNote told with them.
	assert.equal(session.items.find((item) => item.kind === 'user').text, '看看有没有新的论文');
});

test('a run that found something: an automation notice with the task and what it said; the turn not told as the AI done', async (t) => {
	const { got, automations, conversations, run } = await setUp(t);
	const task = await automations.create({ name: '晨读论文', prompt: '上下文：看看新论文', agent: 'claude', rule });
	const done = await run(task);
	assert.equal(done.status, 'succeeded');
	assert.equal(done.quiet, undefined);
	assert.equal(got.length, 1);
	assert.equal(got[0].kind, 'automation');
	assert.equal(got[0].key, `automation:${task.id}:${done.id}`);
	assert.equal(got[0].conversation, done.conversationId);
	assert.match(got[0].title, /晨读论文/u);
	// The stand-in says back what it was told: the rule of [quiet] with it.
	assert.match(got[0].body, /^收到的是/u);
	const session = await conversations.find(done.conversationId);
	assert.match(session.items.findLast((item) => item.kind === 'message').text, /\[quiet\] 开头/u);

	// Spoken to by the author afterwards, in the same conversation: an AI done as any other.
	session.prompt('你好');
	await new Promise((resolve) => {
		const stop = session.subscribe(() => session.state === 'idle' && setImmediate(() => (stop(), resolve())));
	});
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.deepEqual(got.map((notice) => notice.kind), ['automation', 'ai-done']);
});

test('a run that failed: said so, with why', async (t) => {
	const { got, automations, run } = await setUp(t);
	const task = await automations.create({ name: '晨读论文', prompt: '看看有没有新的论文', agent: 'nobody', rule });
	const done = await run(task);
	assert.equal(done.status, 'failed');
	assert.equal(got.length, 1);
	assert.equal(got[0].kind, 'automation');
	assert.match(got[0].title, /没做成/u);
	assert.match(got[0].body, /nobody/u);
});

test('the marker read as OpenMuse reads it: at the start, any case, what follows kept', () => {
	assert.deepEqual(splitQuiet('[quiet] 都看过了'), { quiet: true, text: '都看过了' });
	assert.deepEqual(splitQuiet('\n  [QUIET]：没有新的'), { quiet: true, text: '没有新的' });
	assert.deepEqual(splitQuiet('有新的 [quiet]'), { quiet: false, text: '有新的 [quiet]' });
	assert.equal(automationNotice({ id: 'a', name: 'x' }, { id: 'r' }, { status: 'succeeded', quiet: true, answer: '' }), null);
	assert.equal(automationNotice({ id: 'a', name: 'x' }, { id: 'r' }, { status: 'stopped' }), null);
	assert.equal(automationNotice({ id: 'a', name: 'x' }, { id: 'r' }, { status: 'skipped' }), null);
});
