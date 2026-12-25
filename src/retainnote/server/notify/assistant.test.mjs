import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Assistant, NOTICES_TOLD, untoldNotices } from './assistant.mjs';
import { NoticeInbox } from './notice-inbox.mjs';
import { Notifier } from './notifier.mjs';
import { assistantRoutes } from '../routes/assistant.mjs';

test('a push that did not reach the phone uses none of the day’s: tried again soon after, it is not refused', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'retainnote-assistant-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const results = ['nowhere', 'again', 'refused', 'sent', 'sent'];
	const sent = [];
	const notifier = { addChannel() {}, send: async (notice) => (sent.push(notice), results.shift()) };
	let now = Date.UTC(2026, 11, 4, 8);
	const assistant = new Assistant({ settingsFile: join(directory, 'settings.json'), notifier, conversations: null, panel: null, agentSettings: null, now: () => now });
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'nowhere');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'again');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'refused');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'sent');
	// Sent: the next waits.
	await assert.rejects(assistant.push({ title: '又一个', key: 'found:watch:2' }), { statusCode: 429 });
	now += 5 * 60_000;
	assert.equal(await assistant.push({ title: '又一个', key: 'found:watch:2' }), 'sent');
	assert.equal(sent.length, 5);
	assert.ok(sent.every((notice) => notice.force === true && notice.push === true && notice.kind === 'found'));
});

/** A conversation as the assistant uses it: its items, added to and put. */
class Session {
	constructor(id) {
		this.id = id;
		this.items = [];
		this.title = '';
		this.state = 'idle';
	}
	summary() {
		return { id: this.id, title: this.title, state: this.state };
	}
	addItem(item) {
		this.items.push(item);
	}
	putItem(item) {
		const at = this.items.findIndex((each) => each.id === item.id);
		if (at < 0) throw Object.assign(new Error('没有这一条'), { statusCode: 404 });
		this.items[at] = item;
	}
}

/** The assistant with the inbox, a notifier recording there, conversations kept in memory, the chat library's marks. */
async function made(t, { settings = {}, placed = {}, inbox = new NoticeInbox() } = {}) {
	const directory = await mkdtemp(join(tmpdir(), 'retainnote-assistant-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const settingsFile = join(directory, 'settings.json');
	await writeFile(settingsFile, JSON.stringify(settings));
	const notifier = new Notifier({ settingsFile, inbox });
	t.after(() => notifier.stop());
	const sessions = new Map();
	let count = 0;
	const conversations = {
		async start() {
			const session = new Session(`c${++count}`);
			sessions.set(session.id, session);
			return session;
		},
		async find(id) {
			const found = sessions.get(id);
			if (!found) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return found;
		},
		async rename(id, title) {
			(await this.find(id)).title = title;
		},
	};
	const chatLibrary = {
		placed: async (id) => placed[id] ?? {},
		note: async (id, fields) => {
			const next = { ...(placed[id] ?? {}) };
			for (const [key, value] of Object.entries(fields)) value === null ? delete next[key] : (next[key] = value);
			placed[id] = next;
		},
		place: async (ids, change) => ids.forEach((id) => (placed[id] = { ...(placed[id] ?? {}), ...change })),
	};
	const panel = { used: () => [], begun: async (agent) => ({ agent }), awake: async (id) => conversations.find(id) };
	const agentSettings = { config: async () => ({ default: 'pi' }) };
	const assistant = new Assistant({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary, inbox });
	t.after(() => assistant.stop());
	return { assistant, inbox, notifier, sessions, conversations, placed, settingsFile };
}

/** What came to 消息 put by the assistant: it reads the settings for its conversation first, which a busy machine (the
 * whole suite at once) can take longer than any fixed wait to do. */
const settle = (assistant) => assistant.settled();
const notifiedIn = (session) => session.items.filter((item) => item.kind === 'notified');

test('every notice kept in 消息 is put in the conversation once, with its inbox item and what became of it; kept for it till it is made', async (t) => {
	const { assistant, inbox, notifier, sessions, placed } = await made(t);
	// No conversation yet: kept for it.
	assert.equal(await notifier.send({ kind: 'job', title: '计算完成：opt', body: '用时 2 分', key: 'job:1', page: 'hf' }), 'here');
	await settle(assistant);
	assert.equal(sessions.size, 0);
	// Opened: made, marked, what was kept put in it.
	const id = await assistant.open();
	const session = sessions.get(id);
	assert.equal(session.title, '助手');
	assert.equal(placed[id].channel, 'assistant');
	assert.equal(placed[id].pinned, undefined);
	const [first] = notifiedIn(session);
	const [kept] = (await inbox.list()).items;
	assert.deepEqual({ ...first, id: '' }, { kind: 'notified', id: '', notice: 'job', title: '计算完成：opt', body: '用时 2 分', at: kept.at, inbox: kept.id, outcome: 'here', conversation: null, page: 'hf' });
	assert.equal(notifiedIn(session).length, 1);

	// Opened again: the same one, nothing put twice.
	assert.equal(await assistant.open(), id);
	assert.equal(notifiedIn(session).length, 1);

	// One that comes now: put as it comes, its outcome as the notifier had it.
	await notifier.set({ always: true });
	await notifier.send({ kind: 'ai-message', title: 'AI 说', conversation: 'other', key: 'm:1' });
	await settle(assistant);
	const [, second] = notifiedIn(session);
	assert.equal(second.notice, 'ai-message');
	assert.equal(second.outcome, 'nowhere');
	assert.equal(second.conversation, 'other');
	assert.equal(second.inbox, (await inbox.list()).items[0].id);
	// The same key again: not kept again in 消息, not put again.
	await notifier.send({ kind: 'ai-message', title: 'AI 说', conversation: 'other', key: 'm:1' });
	await settle(assistant);
	assert.equal(notifiedIn(session).length, 2);
	// One about the assistant's conversation itself (its own turn over): kept in 消息, not put in it.
	await notifier.send({ kind: 'ai-done', title: 'AI 回答完了：助手', conversation: id, key: `ai-done:${id}:u` });
	await settle(assistant);
	assert.equal((await inbox.list()).items.length, 3);
	assert.equal(notifiedIn(session).length, 2);
	// A settings change kept by the RetainNote itself: put too.
	await inbox.add({ kind: 'settings-change', title: '正文字号', body: '16 → 18', key: 'change:1' }, 'here');
	await settle(assistant);
	assert.equal(notifiedIn(session).at(-1).notice, 'settings-change');
	assert.deepEqual(await assistant.shown(), { conversation: id, channels: [] });
});

test('a new conversation begins with the latest of 消息 it has not had, told its AI already', async (t) => {
	// Kept before the assistant followed the inbox (another run of the server).
	const inbox = new NoticeInbox();
	for (let at = 0; at < 25; at += 1) await inbox.add({ kind: 'job', title: `计算 ${at}`, key: `job:${at}` }, 'here');
	const { assistant, notifier, sessions } = await made(t, { inbox });
	// One come since, with no conversation yet: kept for it.
	await notifier.send({ kind: 'brief', title: '今天的简报', key: 'brief:1' });
	await settle(assistant);
	const id = await assistant.open();
	const notices = notifiedIn(sessions.get(id));
	// The latest 20 (UNPUT_MAX), the oldest first; each once.
	assert.equal(notices.length, 20);
	assert.equal(notices[0].title, '计算 6');
	assert.equal(notices.at(-2).title, '计算 24');
	assert.equal(notices.at(-1).title, '今天的简报');
	assert.equal(new Set(notices.map((item) => item.inbox)).size, 20);
	// Those of before it: not told its AI again; the one kept for it, told next time.
	assert.ok(notices.slice(0, -1).every((item) => item.told === true));
	assert.equal(notices.at(-1).told, undefined);
});

test('the AI is told at most the latest 10 notices not told yet; the older ones marked told without being given', () => {
	const session = new Session('c');
	for (let at = 0; at < 14; at += 1) session.addItem({ kind: 'notified', id: `n${at}`, notice: 'job', title: `计算 ${at}`, body: '', at, inbox: `i${at}`, outcome: at % 2 ? 'sent' : 'here' });
	session.addItem({ kind: 'notified', id: 'old', notice: 'job', title: '早就说过', body: '', at: 0, told: true });
	session.addItem({ kind: 'notified', id: 'done', notice: 'ai-done', title: 'AI 做完了：另一条对话', body: '任务完成', at: 14, conversation: 'other' });
	const { notices } = untoldNotices(session);
	assert.equal(notices.length, NOTICES_TOLD);
	assert.deepEqual(notices.map((notice) => notice.title), Array.from({ length: 10 }, (_, at) => `计算 ${at + 4}`));
	assert.equal(notices[1].outcome, 'sent');
	assert.ok(session.items.every((item) => item.told === true));
	assert.deepEqual(untoldNotices(session), {});
});

test('AI turn-end cards stay in the timeline without being sent as prompt context', () => {
	const session = new Session('c');
	const done = { kind: 'notified', id: 'done', notice: 'ai-done', title: 'AI 回答完了：另一条对话', body: '回答摘要', at: 1, conversation: 'other' };
	session.addItem(done);
	assert.deepEqual(untoldNotices(session), {});
	assert.deepEqual(session.items, [{ ...done, told: true }]);
});

test('a conversation marked as QQ’s (before 2026-12-04) is the assistant’s: marked anew, 「QQ 上的对话」 renamed 「助手」', async (t) => {
	// What was in 消息 before: one sent to QQ (put in the conversation then, with no inbox item), two not.
	const inbox = new NoticeInbox();
	await inbox.add({ kind: 'found', title: '帮你留意到的发现', key: 'found:1' }, 'sent');
	await inbox.add({ kind: 'job', title: '计算完成：opt', key: 'job:1' }, 'here');
	await inbox.add({ kind: 'ai-done', title: 'AI 回答了', key: 'ai-done:1' }, 'here');
	const { assistant, sessions, placed } = await made(t, { settings: { qqBot: { conversation: 'c0' } }, placed: { c0: { channel: 'qq', pinned: true } }, inbox });
	const old = new Session('c0');
	old.title = 'QQ 上的对话';
	const [, , sentBefore] = (await inbox.list()).items;
	old.addItem({ kind: 'notified', id: 'n0', notice: 'found', title: '帮你留意到的发现', body: '', at: sentBefore.at + 2000 });
	sessions.set('c0', old);
	assert.equal(await assistant.open(), 'c0');
	assert.equal(placed.c0.channel, 'assistant');
	assert.equal(old.title, '助手');
	assert.equal(sessions.size, 1);
	// 消息 is in it now: those not in it yet put at its end, oldest first, as told its AI; the one sent to QQ not twice.
	const put = () => old.items.filter((item) => item.kind === 'notified').map((item) => [item.title, item.told === true]);
	assert.deepEqual(put(), [['帮你留意到的发现', false], ['计算完成：opt', true], ['AI 回答了', true]]);
	assert.equal(await assistant.open(), 'c0');
	assert.equal(put().length, 3);
	// One the author renamed: kept as they named it.
	const { assistant: second, sessions: others } = await made(t, { settings: { assistant: { conversation: 'c9' } }, placed: { c9: { channel: 'qq' } } });
	const named = new Session('c9');
	named.title = '我的手机助手';
	others.set('c9', named);
	assert.equal(await second.open(), 'c9');
	assert.equal(named.title, '我的手机助手');
});

test('the routes: the conversation and channels shown; opened, made once', async (t) => {
	const { assistant, sessions } = await made(t);
	const routes = new Map();
	const api = Object.fromEntries(['get', 'put', 'post', 'delete'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	assistantRoutes(api, { assistant });
	assistant.addChannel({ name: 'qq', ready: () => false, send: async () => {} });
	assert.deepEqual(await routes.get('get /assistant')(), { conversation: null, channels: [{ name: 'qq', ready: false }] });
	const { conversation } = await routes.get('post /assistant/open')();
	assert.equal(conversation, [...sessions.keys()][0]);
	assert.deepEqual(await routes.get('post /assistant/open')(), { conversation });
	assert.equal(sessions.size, 1);
	assert.equal((await routes.get('get /assistant')()).conversation, conversation);
	// Not ready yet: said so.
	const none = new Map();
	assistantRoutes(Object.fromEntries(['get', 'post'].map((method) => [method, (path, run) => none.set(`${method} ${path}`, run)])), { assistant: null });
	await assert.rejects(none.get('get /assistant')(), { statusCode: 503 });
});

test('missing assistant references are forgotten without losing unrelated settings or creating a new conversation', async (t) => {
	const settings = { assistant: { conversation: 'c0', other: true }, qqBot: { conversation: 'c0', enabled: false } };
	const { assistant, settingsFile, sessions } = await made(t, { settings });
	assert.equal((await assistant.shown()).conversation, null);
	assert.equal(sessions.size, 0);
	assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), { assistant: { other: true }, qqBot: { enabled: false } });
	assert.equal(await assistant.open(), 'c1');
	assert.equal((await assistant.shown()).conversation, 'c1');
});

test('an unreadable assistant conversation is not deleted or silently replaced', async (t) => {
	const { assistant, conversations } = await made(t, { settings: { assistant: { conversation: 'c0' } } });
	conversations.find = async () => { throw Object.assign(new Error('busy'), { statusCode: 503 }); };
	await assert.rejects(assistant.open(), { statusCode: 503 });
	assert.equal(await assistant.conversationId(), 'c0');
});
