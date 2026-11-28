import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AppearanceSettings } from '../appearance-settings.mjs';
import { createSettingsCapability } from '../capabilities/settings.mjs';
import { notifyRoutes } from '../routes/notify.mjs';
import { AiMessages } from './ai-messages.mjs';
import { NoticeInbox } from './notice-inbox.mjs';
import { Notifier } from './notifier.mjs';

async function made(t, { at = Date.parse('2026-11-23T12:00:00') } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'notice-inbox-'));
	let now = at;
	const inbox = new NoticeInbox({ file: join(root, 'chats', 'notices.json'), now: () => now, max: 5 });
	const notifier = new Notifier({ settingsFile: join(root, 'settings.json'), sentFile: join(root, 'sent.json'), inbox, now: () => now });
	const got = [];
	let ready = true;
	notifier.addChannel({ name: 'qq', ready: () => ready, send: async (notice) => void got.push(notice) });
	const heard = [];
	inbox.subscribe((event) => heard.push(event));
	t.after(async () => {
		notifier.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { root, inbox, notifier, got, heard, later: (minutes) => (now += minutes * 60_000), unready: () => (ready = false), file: join(root, 'chats', 'notices.json') };
}

test('every notice told is kept in the inbox, whatever became of it: at the Mac, sent, held, nowhere; not a kind off, not one sent before', async (t) => {
	const { inbox, notifier, got, heard, later, unready, file } = await made(t);
	assert.equal(await notifier.send({ kind: 'brief', title: '简报', body: '- 一\n- 二' }), 'here');
	later(30);
	assert.equal(await notifier.send({ kind: 'job', title: '算完了', key: 'job:1:a', page: 'hf' }), 'sent');
	// Sent before (the same key): not again, in QQ or in the inbox.
	assert.equal(await notifier.send({ kind: 'job', title: '算完了', key: 'job:1:a', page: 'hf' }), 'again');
	await notifier.set({ kinds: { found: false } });
	assert.equal(await notifier.send({ kind: 'found', title: '新文章' }), 'off');
	await notifier.set({ quiet: '00:00-23:59' });
	assert.equal(await notifier.send({ kind: 'automation', title: '定时任务：看 arXiv', conversation: 'chat-1' }), 'held');
	await notifier.set({ quiet: '' });
	unready();
	assert.equal(await notifier.send({ kind: 'ai-message', title: 'AI 说', body: '做完了' }), 'nowhere');

	// What the page says by itself at the Mac (a calculation, the AI done): kept, as read.
	later(-31);
	notifier.seen();
	await notifier.set({ always: false });
	assert.equal(await notifier.send({ kind: 'ai-done', title: 'AI 回答完了：甲', key: 'ai-done:c:u' }), 'here');
	const { items, unread } = await inbox.list();
	assert.equal(unread, 4);
	assert.deepEqual([items[0].title, items[0].read], ['AI 回答完了：甲', true]);
	items.shift();
	assert.deepEqual(
		items.map((item) => [item.kind, item.title, item.outcome, item.read]),
		[
			['ai-message', 'AI 说', 'nowhere', false],
			['automation', '定时任务：看 arXiv', 'held', false],
			['job', '算完了', 'sent', false],
			['brief', '简报', 'here', false],
		],
	);
	assert.equal(items[1].conversation, 'chat-1');
	assert.equal(items[2].page, 'hf');
	assert.equal(got.length, 1);
	// Followers told of each (the page: a toast, the count).
	assert.deepEqual(heard.map((event) => [event.type, event.item.title, event.unread]), [['added', '简报', 1], ['added', '算完了', 2], ['added', '定时任务：看 arXiv', 3], ['added', 'AI 说', 4], ['added', 'AI 回答完了：甲', 4]]);
	// Kept on disk, read back by another.
	const again = new NoticeInbox({ file });
	assert.equal((await again.list()).items.length, 5);
});

test('read one, then all; the latest kept; a held one sent later is not kept twice', async (t) => {
	const { inbox, notifier, heard, later } = await made(t);
	for (const n of [1, 2, 3]) await notifier.send({ kind: 'brief', title: `第 ${n} 条` });
	const [newest] = (await inbox.list()).items;
	assert.deepEqual(await inbox.read([newest.id]), { read: [newest.id], unread: 2 });
	assert.deepEqual((await inbox.read()).unread, 0);
	assert.deepEqual(heard.filter((event) => event.type === 'read').map((event) => event.unread), [2, 0]);
	// Nothing left to read: nothing told.
	assert.deepEqual((await inbox.read()).read, []);
	for (const n of [4, 5, 6]) await notifier.send({ kind: 'brief', title: `第 ${n} 条` });
	assert.deepEqual((await inbox.list()).items.map((item) => item.title), ['第 6 条', '第 5 条', '第 4 条', '第 3 条', '第 2 条']);
	// One held for 免打扰 and sent when it ends (as the notifier does then): in the inbox once.
	later(30);
	assert.equal(await notifier.send({ kind: 'found', title: '攒下的', recorded: true }), 'sent');
	assert.equal((await inbox.list()).items[0].title, '第 6 条');
});

test('an AI’s message: kind ai-message through the notifier, said what became of it; one a minute a conversation, 20 a day', async (t) => {
	const { notifier, got, later } = await made(t);
	let now = Date.parse('2026-11-23T09:00:00');
	const messages = new AiMessages({ notifier, now: () => now, perDay: 3 });
	later(30);
	const told = await messages.tell({ title: '优化跑完了\n第二行不要', body: '能垒 12.3 kcal/mol', conversation: 'chat-a' });
	assert.equal(told.result, 'sent');
	assert.match(told.said, /发到了 QQ.*同一个对话每分钟最多一条，一天一共最多 3 条/u);
	assert.deepEqual(got.map((notice) => [notice.kind, notice.title, notice.body, notice.conversation, notice.urgent]), [['ai-message', '优化跑完了', '能垒 12.3 kcal/mol', 'chat-a', false]]);
	// The same conversation within the minute: refused, said why; another conversation: not.
	await assert.rejects(messages.tell({ title: '又一条', conversation: 'chat-a' }), { statusCode: 429, message: /发得太勤了/u });
	assert.equal((await messages.tell({ title: '别的对话', conversation: 'chat-b', urgent: true })).result, 'sent');
	assert.equal(got.at(-1).urgent, true);
	now += 61_000;
	assert.equal((await messages.tell({ title: '过了一分钟', conversation: 'chat-a' })).result, 'sent');
	// Three a day here: the fourth refused, the next day again.
	now += 61_000;
	await assert.rejects(messages.tell({ title: '第四条', conversation: 'chat-a' }), { statusCode: 429, message: /今天已经发了 3 条/u });
	now += 24 * 60 * 60_000;
	assert.equal((await messages.tell({ title: '第二天' })).result, 'sent');
	await assert.rejects(messages.tell({ title: '  ' }), { statusCode: 400 });
	// Turned off by the author: said so.
	await notifier.set({ kinds: { 'ai-message': false } });
	now += 61_000;
	assert.match((await messages.tell({ title: '关掉了' })).said, /关掉了「AI 发来的消息」/u);
	assert.equal(got.length, 4);
});

test('the inbox with no file: kept in memory', async () => {
	const inbox = new NoticeInbox();
	await inbox.add({ kind: 'test', title: '测试' }, 'sent');
	assert.equal((await inbox.list()).unread, 1);
	assert.equal((await inbox.list()).items[0].title, '测试');
});

test('[SET-02] settings undo is local, marks the original notice and follows it across windows', async (t) => {
	const { inbox, notifier, file, heard } = await made(t);
	const setting = await inbox.add({ kind: 'settings-change', key: 'change-1', title: 'Language', body: 'system to zh-CN' }, 'here');
	const other = await inbox.add({ kind: 'test', title: 'Other notice' }, 'here');
	const routes = new Map();
	const api = Object.fromEntries(['get', 'post', 'put'].map((method) => [method, (path, run) => routes.set(`${method} ${path}`, run)]));
	const calls = [];
	const restore = Promise.withResolvers();
	notifyRoutes(api, {
		notifier,
		inbox,
		aiMessages: new AiMessages({ notifier }),
		undoCapabilitySetting: async (key) => {
			calls.push(key);
			if (key === 'change-expired') throw Object.assign(new Error('Expired'), { statusCode: 404 });
			await restore.promise;
			return { undone: true, group: 'locale', changes: [] };
		},
	});
	const list = (headers) => routes.get('get /notices')({ request: { headers } });
	const undo = (id, headers = {}) => routes.get('post /notices/:id/undo-setting')({ request: { headers }, params: { id } });
	assert.equal((await list({})).canUndoSettings, true);
	assert.equal((await list({ 'x-retainnote-remote': '1' })).canUndoSettings, false);
	assert.equal((await list({})).canMarkRead, true);
	assert.equal((await list({ 'x-retainnote-remote': '1' })).canMarkRead, false);
	await assert.rejects(routes.get('post /notices/read')({ request: { headers: { 'x-retainnote-remote': '1' } }, json: async () => ({}) }), { statusCode: 403 });
	await assert.rejects(undo(setting.id, { 'x-retainnote-remote': '1' }), { statusCode: 403 });
	await assert.rejects(undo(other.id), { statusCode: 404 });
	assert.deepEqual(calls, []);

	const first = undo(setting.id);
	const second = undo(setting.id);
	restore.resolve();
	const result = await first;
	assert.deepEqual(await second, result);
	assert.equal(heard.filter(({ type }) => type === 'updated').length, 1);
	assert.deepEqual(result, { item: { ...setting, settingUndo: 'undone', read: true }, unread: 1 });
	assert.deepEqual(heard.at(-1), { type: 'updated', ...result });
	assert.deepEqual(await undo(setting.id), result);
	assert.deepEqual(calls, ['change-1']);
	const restored = await new NoticeInbox({ file }).list();
	assert.deepEqual(restored, { items: [other, result.item], unread: 1 });

	const expired = await inbox.add({ kind: 'settings-change', key: 'change-expired', title: 'Old setting', body: '' }, 'here');
	await assert.rejects(undo(expired.id), { statusCode: 404 });
	assert.equal((await inbox.list()).items[0].settingUndo, 'unavailable');
	await assert.rejects(undo(expired.id), { statusCode: 409 });
	assert.deepEqual(calls, ['change-1', 'change-expired']);
});

test('[SET-03] a failed inbox write leaves no phantom notice and a restart shows undo as unavailable', async (t) => {
	const { root, inbox, notifier, file, heard } = await made(t);
	const settingsFile = join(root, 'settings.json');
	const appearanceSettings = new AppearanceSettings(settingsFile);
	const settings = createSettingsCapability({
		appearanceSettings,
		reportChange: ({ id, title, body }) => inbox.add({ kind: 'settings-change', key: id, title, body }, 'here'),
	});
	await mkdir(file, { recursive: true });
	const before = await settings.capability.operations.set_theme.execute({ theme: 'dark' });
	assert.equal(before.notified, false);
	assert.equal(settings.hasUndo(before.id), true);
	assert.equal((await inbox.list()).items.length, 0);
	assert.deepEqual(heard, []);
	await rm(file, { recursive: true });
	const after = await settings.capability.operations.set_theme.execute({ theme: 'light' });
	assert.equal(after.notified, true);

	const reopenedAppearance = new AppearanceSettings(settingsFile);
	assert.equal((await reopenedAppearance.shown()).theme, 'light');
	const reopened = createSettingsCapability({ appearanceSettings: reopenedAppearance });
	const routes = new Map();
	const api = Object.fromEntries(['get', 'post', 'put'].map((method) => [method, (path, run) => routes.set(path, run)]));
	notifyRoutes(api, {
		notifier,
		inbox: new NoticeInbox({ file }),
		aiMessages: new AiMessages({ notifier }),
		undoCapabilitySetting: reopened.undo,
		hasCapabilitySettingUndo: reopened.hasUndo,
	});
	const list = await routes.get('/notices')({ request: { headers: {} } });
	assert.equal(list.unread, 1);
	assert.equal(list.items.length, 1);
	assert.equal(list.items[0].key, after.id);
	assert.equal(list.items[0].settingUndo, 'unavailable');
});
