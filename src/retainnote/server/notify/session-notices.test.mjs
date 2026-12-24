import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { Notifier } from './notifier.mjs';
import { permissionBody, questionBody, SessionNotices } from './session-notices.mjs';

// The browser tests' stand-in for Claude Code's adapter (tests/e2e/fake-agents): never a real AI.
const standIn = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };

/** Conversations whose turns and questions are told to a notifier sending to a channel of the test's (always: at the Mac too). */
async function setUp(t) {
	const folder = await mkdtemp(join(tmpdir(), 'session-notices-'));
	const settingsFile = join(folder, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify({ notify: { always: true } }));
	const notifier = new Notifier({ settingsFile });
	const got = [];
	notifier.addChannel({ name: 'test', ready: () => true, send: async (notice) => void got.push(notice) });
	const automating = new Set();
	const notices = new SessionNotices({ notifier, automating, waitBefore: 60 });
	const sessions = new AgentSessions({ binFolder: join(folder, 'none'), env: process.env, turnOver: (session) => notices.turnOver(session), changed: (session, event) => notices.changed(session, event) });
	t.after(async () => {
		sessions.closeAll();
		notices.stop();
		notifier.stop();
		// Windows can still be releasing the stand-in's working directory after closeAll().
		await rm(folder, { recursive: true, force: true, maxRetries: 15, retryDelay: 50 });
	});
	const start = (options = {}) => sessions.start({ agent, cwd: folder, env: { PATH: process.env.PATH }, ...options });
	return { got, automating, start };
}

/** Once `check` holds of the conversation (told of each change), or fails after a while. */
function until(session, check, what) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`等不到：${what}`)), 5000);
		const stop = session.subscribe(() => {
			if (!check()) return;
			clearTimeout(timer);
			setImmediate(() => {
				stop();
				resolve();
			});
		});
	});
}

const idle = (session) => until(session, () => session.state === 'idle', 'this turn to end');
/** A little longer than the notices wait for what is asked to be answered, and for a send to be done. */
const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Once `count` notices have come, and a little after (one more that should not come, seen): a notice is sent after the
 * notifier has read its settings and what it sent before from disk, which a busy machine (the whole suite at once) can
 * take longer than any fixed wait to do.
 */
async function told(got, count) {
	const until = Date.now() + 5000;
	while (got.length < count) {
		if (Date.now() > until) throw new Error(`等不到第 ${count} 条通知：只有 ${got.map((notice) => notice.kind).join('、') || '没有'}`);
		await settle(20);
	}
	await settle();
}

test('a turn over: ai-done with the conversation, the start of its answer, keyed by the user item that began it', async (t) => {
	const { got, start } = await setUp(t);
	const session = await start();
	session.prompt('你好');
	await idle(session);
	await told(got, 1);
	const asked = session.items.find((item) => item.kind === 'user');
	assert.equal(got.length, 1);
	assert.equal(got[0].kind, 'ai-done');
	assert.equal(got[0].key, `ai-done:${session.id}:${asked.id}`);
	assert.equal(got[0].conversation, session.id);
	assert.equal(got[0].body, '你好。');
	assert.match(got[0].title, /AI 回答完了/u);
});

test('leave asked: ai-waiting, urgent, what it asks with its options numbered; answered, the turn over told too', async (t) => {
	const { got, start } = await setUp(t);
	const session = await start();
	session.prompt('跑个命令');
	await until(session, () => session.items.some((item) => item.kind === 'permission'), 'leave asked');
	await told(got, 1);
	const permission = session.items.find((item) => item.kind === 'permission');
	assert.equal(got.length, 1);
	assert.equal(got[0].kind, 'ai-waiting');
	assert.equal(got[0].urgent, true);
	assert.equal(got[0].key, `ai-waiting:${session.id}:${permission.id}`);
	assert.match(got[0].body, /echo hi/u);
	assert.match(got[0].body, /1 允许 \/ 2 总是允许 \/ 3 拒绝/u);
	session.answer(permission.id, 'yes');
	await idle(session);
	await told(got, 2);
	assert.deepEqual(got.map((notice) => notice.kind), ['ai-waiting', 'ai-done']);
	assert.match(got[1].body, /hi/u);
});

test('a question asked: ai-waiting with its choices; leave answered at once (by a rule, the page): not said', async (t) => {
	const { got, start } = await setUp(t);
	const session = await start();
	session.prompt('问我');
	await until(session, () => session.items.some((item) => item.kind === 'question'), 'the question');
	await told(got, 1);
	const question = session.items.find((item) => item.kind === 'question');
	assert.equal(got[0].kind, 'ai-waiting');
	assert.equal(got[0].key, `ai-waiting:${session.id}:${question.id}`);
	assert.match(got[0].body, /用哪个基组？\n基组：1 def2-SVP \/ 2 def2-TZVP/u);
	assert.doesNotMatch(got[0].body, /Other/u);
	session.reply(question.id, { action: 'accept', content: { question_0: 'def2-SVP' } });
	await idle(session);
	await told(got, 2);

	got.length = 0;
	const unsub = session.subscribe((event) => {
		if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) setImmediate(() => session.answer(event.item.id, 'yes'));
	});
	session.prompt('再跑一个');
	await idle(session);
	unsub();
	await told(got, 1);
	assert.deepEqual(got.map((notice) => notice.kind), ['ai-done']);
});

test('a turn that failed: said so with why, under a key of its own; tried again, its answer told', async (t) => {
	const { got, start } = await setUp(t);
	const session = await start();
	session.prompt('出错');
	await idle(session);
	await told(got, 1);
	const error = session.items.find((item) => item.kind === 'error');
	assert.equal(got.length, 1);
	assert.equal(got[0].kind, 'ai-done');
	assert.match(got[0].title, /AI 出错了/u);
	assert.equal(got[0].body, error.message);
	assert.equal(got[0].key, `ai-failed:${session.id}:${error.id}`);
	session.again();
	await idle(session);
	await told(got, 2);
	const asked = session.items.find((item) => item.kind === 'user');
	assert.equal(got.length, 2);
	assert.equal(got[1].key, `ai-done:${session.id}:${asked.id}`);
	assert.equal(got[1].body, '接着做完了');
});

test('not told: a turn the author stopped, a side session (问问, the editor\'s AI), a scheduled task\'s run', async (t) => {
	const { got, automating, start } = await setUp(t);
	const session = await start();
	session.prompt('慢慢来');
	await until(session, () => session.items.some((item) => item.kind === 'tool'), 'it at work');
	session.cancel();
	await idle(session);

	const aside = await start({ listed: false });
	aside.prompt('你好');
	await idle(aside);

	const automated = await start();
	automating.add(automated.id);
	automated.prompt('你好');
	await idle(automated);
	await settle();
	assert.deepEqual(got, []);
});

test('what a permission and a question say, numbered', () => {
	const permission = { title: 'Edit note.md', options: [{ optionId: 'y', name: 'Yes', kind: 'allow_once' }, { optionId: 'n', name: 'No', kind: 'reject_once' }, { optionId: 'x', name: 'Maybe', kind: 'other' }] };
	assert.equal(permissionBody(permission), 'Edit note.md\n1 允许 / 2 拒绝 / 3 Maybe');
	assert.equal(permissionBody({ ...permission, title: 'Terminal' }, { rawInput: { command: 'rm -rf build' } }), 'Terminal\n`rm -rf build`\n1 允许 / 2 拒绝 / 3 Maybe');
	const question = { message: '要哪些？', schema: { type: 'object', properties: { pick: { type: 'array', title: '方法', items: { anyOf: [{ const: 'b3lyp' }, { const: 'pbe0', title: 'PBE0' }] } }, note: { type: 'string', title: '备注' } } } };
	assert.equal(questionBody(question), '要哪些？\n方法：1 b3lyp / 2 PBE0\n备注：直接写');
});
