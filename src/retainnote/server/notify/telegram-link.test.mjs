import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Assistant } from './assistant.mjs';
import { commandOf, helpText, pieces } from './assistant-messages.mjs';
import { NoticeInbox } from './notice-inbox.mjs';
import { Notifier } from './notifier.mjs';
import { QQLink } from './qq-link.mjs';
import { qqStandIn } from './qq-stand-in.mjs';
import { telegramBase, TelegramBot } from './telegram-bot.mjs';
import { TelegramLink } from './telegram-link.mjs';
import { telegramStandIn } from './telegram-stand-in.mjs';

// Only ever stand-ins on this machine (telegram-stand-in.mjs, qq-stand-in.mjs): never Telegram, QQ or a model.

const until = async (check, what = 'it') => {
	const end = Date.now() + 5000;
	while (Date.now() < end) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	assert.fail(`waited for ${what}`);
};

/** A conversation of the AI panel, as the assistant uses it: told something, it answers 答：<text>. */
class FakeSession {
	constructor(id) {
		this.id = id;
		this.state = 'idle';
		this.items = [];
		this.listeners = new Set();
		this.title = '';
		this.told = [];
	}
	summary() {
		return { id: this.id, title: this.title, state: this.state };
	}
	subscribe(listener) {
		listener({ type: 'all' });
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
	tell() {
		for (const listener of [...this.listeners]) listener({ type: 'session' });
	}
	ready() {
		return Promise.resolve();
	}
	prompt(text, _context = {}, { via = null } = {}) {
		this.told.push(text);
		this.state = 'running';
		this.items.push({ kind: 'user', id: `user-${this.items.length}`, text, ...(via ? { via } : {}) });
		setTimeout(() => {
			this.items.push({ kind: 'message', id: `m-${this.items.length}`, text: `答：${text}` });
			this.state = 'idle';
			this.tell();
		}, 5);
	}
	addItem(item) {
		this.items.push(item);
		this.tell();
	}
	putItem(item) {
		const at = this.items.findIndex((each) => each.id === item.id);
		if (at >= 0) this.items[at] = item;
	}
}

/** One 助手, a Telegram link to the stand-in (and, `qq`, a QQ link to its own): what the server puts together. */
async function made(t, { saved = {}, qq: withQQ = false } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'telegram-link-'));
	const tg = await telegramStandIn();
	const qq = withQQ ? await qqStandIn() : null;
	const settingsFile = join(root, 'settings.json');
	await writeFile(settingsFile, JSON.stringify({
		telegramBot: { apiBase: tg.base, ...(typeof saved === 'function' ? saved(tg) : saved) },
		...(qq ? { qqBot: { on: true, owner: 'qq-owner', tokenBase: qq.base, apiBase: qq.base, appId: qq.appId, secret: qq.secret } } : {}),
	}));
	const inbox = new NoticeInbox();
	const notifier = new Notifier({ settingsFile, inbox });
	const sessions = new Map();
	let count = 0;
	const conversations = {
		async start() {
			const one = new FakeSession(`c${++count}`);
			sessions.set(one.id, one);
			return one;
		},
		get(id) {
			const found = sessions.get(id);
			if (!found) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return found;
		},
		async find(id) {
			return this.get(id);
		},
		async rename(id, title) {
			sessions.get(id).title = title;
		},
		async list() {
			return [...sessions.values()].map((each) => each.summary());
		},
	};
	const panel = { used: () => [], begun: async (agent) => ({ agent }), awake: async (id) => conversations.get(id) };
	const agentSettings = { config: async () => ({ default: 'pi' }) };
	const assistant = new Assistant({ settingsFile, notifier, conversations, panel, agentSettings, inbox });
	const link = new TelegramLink({ settingsFile, assistant, localOnly: true, backoff: [20], pollTimeout: 1 });
	const qqLink = qq ? new QQLink({ settingsFile, assistant, localOnly: true, backoff: [20] }) : null;
	t.after(async () => {
		link.stop();
		qqLink?.stop();
		assistant.stop();
		notifier.stop();
		await tg.close();
		await qq?.close();
		await rm(root, { recursive: true, force: true });
	});
	const settings = async () => JSON.parse(await readFile(settingsFile, 'utf8')).telegramBot;
	return { tg, qq, link, qqLink, assistant, notifier, inbox, sessions, settings, settingsFile };
}

/** Polling, bound to the chat 42, the notices sent at the Mac too. */
async function bound(t, options = {}) {
	const made_ = await made(t, { ...options, saved: (tg) => ({ on: true, token: tg.token, owner: '42' }) });
	await made_.link.start();
	await until(() => made_.link.channel().ready(), 'ready');
	await made_.notifier.set({ always: true });
	return made_;
}

test('the bot: getMe checked, connected at once, a message heard, the offset kept; a wrong token said and not tried again', async (t) => {
	const tg = await telegramStandIn();
	t.after(() => tg.close());
	const heard = [];
	const bot = new TelegramBot({ token: tg.token, apiBase: tg.base, localOnly: true, pollTimeout: 1, onMessage: (message) => heard.push(message) });
	t.after(() => bot.stop());
	bot.start();
	await until(() => bot.state === 'connected', 'connected');
	assert.equal(bot.username, 'RetainNoteTestBot');
	tg.say(7, '你好');
	await until(() => heard.length === 1, 'the message');
	assert.equal(heard[0].text, '你好');
	assert.equal(heard[0].chat.id, 7);
	tg.say(7, '再来');
	await until(() => heard.length === 2, 'the second');
	// Each update once.
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.deepEqual(heard.map((each) => each.text), ['你好', '再来']);

	const wrong = new TelegramBot({ token: '1:wrong', apiBase: tg.base, localOnly: true });
	wrong.start();
	await until(() => wrong.state === 'error', 'refused');
	assert.match(wrong.error, /不认这个 token/u);
	assert.equal(wrong.error.includes('1:wrong'), false);
	const getMe = tg.state.calls.getMe;
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(tg.state.calls.getMe, getMe);

	// A 409 (a webhook set, or another program polling): said, tried again.
	const other = new TelegramBot({ token: tg.token, apiBase: tg.base, localOnly: true, pollTimeout: 1, backoff: [30] });
	t.after(() => other.stop());
	tg.fail('getUpdates', 409, { description: "Conflict: can't use getUpdates method while webhook is active" });
	other.start();
	await until(() => other.state === 'error', 'the conflict');
	assert.match(other.error, /同一个机器人只能接一处/u);
	await until(() => other.state === 'connected', 'connected after');
});

test('Telegram itself never on a test server; the address must be https (or of this machine)', async () => {
	let asked = 0;
	const bot = new TelegramBot({ token: '123:abc', localOnly: true, fetch: async () => (asked += 1, new Response('{}')) });
	await assert.rejects(bot.call('getMe'), /测试服务器只连本机/u);
	bot.start();
	await until(() => bot.state === 'error', 'refused');
	assert.equal(asked, 0);
	bot.stop();
	assert.equal(telegramBase('https://tg.example.org/proxy/'), 'https://tg.example.org/proxy');
	assert.equal(telegramBase('http://127.0.0.1:8081'), 'http://127.0.0.1:8081');
	assert.equal(telegramBase('http://tg.example.org'), null);
	assert.equal(telegramBase('https://user:pass@tg.example.org'), null);
	assert.equal(telegramBase('ftp://tg.example.org'), null);
});

test('pairing: /start <code> (the deep link) or 绑定 <code> binds that chat; strangers told once; groups not listened to; the token never shown', async (t) => {
	const { tg, link, settings } = await made(t);
	assert.equal((await link.shown()).state, 'unset');
	await assert.rejects(link.set({ token: 'not a token' }), { statusCode: 400 });
	await link.set({ token: tg.token });
	await until(async () => (await link.shown()).state === 'connected', 'connected');
	const shown = await link.shown();
	assert.equal(shown.on, true);
	assert.equal(shown.tokenSet, true);
	assert.equal(shown.username, 'RetainNoteTestBot');
	assert.equal(JSON.stringify(shown).includes(tg.token), false);
	assert.equal(JSON.stringify(shown).includes(tg.token.split(':')[1]), false);
	assert.equal(link.channel().ready(), false);

	const { pairing } = await link.pair();
	assert.match(pairing.code, /^\d{6}$/u);
	const wrong = pairing.code === '000000' ? '111111' : '000000';
	tg.say(5, `/start ${wrong}`);
	await until(() => tg.state.sent.length === 1, 'refused');
	assert.match(tg.state.sent[0].text, /绑定码不对/u);
	// A group: nothing, whatever is said.
	tg.say(6, `/start ${pairing.code}`, { chat: 'group' });
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(tg.state.sent.length, 1);
	tg.say(42, `/start ${pairing.code}`);
	await until(() => tg.state.sent.length === 2, 'bound');
	assert.equal(tg.state.sent[1].chat_id, '42');
	assert.match(tg.state.sent[1].text, /绑定好了/u);
	assert.match(tg.state.sent[1].text, /\/new/u);
	// Plain text: no parse mode, no Markdown marks.
	assert.equal(tg.state.sent[1].parse_mode, undefined);
	assert.equal(tg.state.sent[1].text.includes('**'), false);
	assert.equal((await settings()).owner, '42');
	assert.equal((await link.shown()).owner, true);
	assert.equal(link.channel().ready(), true);

	tg.say(9, '你是谁');
	await until(() => tg.state.sent.length === 3, 'told');
	assert.equal(tg.state.sent[2].chat_id, '9');
	assert.match(tg.state.sent[2].text, /只为主人服务/u);
	tg.say(9, '在吗');
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(tg.state.sent.length, 3);

	await link.unbind();
	assert.equal((await settings()).owner, null);
	assert.equal(link.channel().ready(), false);
	// 绑定 <code> as on QQ.
	const again = (await link.pair()).pairing.code;
	tg.say(43, `绑定 ${again}`);
	await until(async () => (await settings()).owner === '43', 'bound again');

	// Another token: another bot, bound again.
	await link.set({ token: '987654321:another-token-BBBBBBBBBBBBBBBBBBBB' });
	assert.equal((await settings()).owner, null);
	// Off: stopped.
	await link.set({ token: tg.token, on: false });
	assert.equal((await link.shown()).state, 'off');
});

test('the owner’s words go to the 助手 from Telegram, the answer back to Telegram only; QQ’s answered on QQ only', async (t) => {
	const { tg, qq, qqLink, sessions, assistant } = await bound(t, { qq: true });
	await qqLink.start();
	await until(() => qqLink.channel().ready(), 'QQ ready');
	assert.deepEqual(assistant.channels(), [{ name: 'telegram', ready: true }, { name: 'qq', ready: true }]);

	tg.say(42, '算一下 1+1');
	await until(() => tg.state.sent.some((each) => /答：算一下 1\+1/u.test(each.text)), 'the answer on Telegram');
	const conversation = [...sessions.values()][0];
	assert.equal(conversation.title, '助手');
	assert.equal(conversation.items[0].via, 'telegram');
	assert.equal(tg.state.sent.at(-1).chat_id, '42');
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(qq.state.sent.length, 0);

	const before = tg.state.sent.length;
	qq.say('qq-owner', '再算 2+2');
	await until(() => qq.state.sent.some((each) => /答：再算 2\+2/u.test(each.text)), 'the answer on QQ');
	assert.equal(conversation.items.at(-2).via, 'qq');
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(tg.state.sent.length, before);

	// Commands, Telegram's way.
	tg.say(42, '/help');
	await until(() => tg.state.sent.length === before + 1, 'help');
	assert.match(tg.state.sent.at(-1).text, /在 Telegram 里用 RetainNote/u);
	tg.say(42, '/status@RetainNoteTestBot');
	await until(() => tg.state.sent.length === before + 2, 'status');
	assert.match(tg.state.sent.at(-1).text, /没有对话在做事/u);
	tg.say(42, '/new 写首诗');
	await until(() => sessions.size === 2 && [...sessions.values()][1].told.length === 1, 'the new one');
	assert.deepEqual([...sessions.values()][1].told, ['写首诗']);
	await until(() => tg.state.sent.some((each) => /答：写首诗/u.test(each.text)), 'its answer');
	// Not words: said so.
	const now = tg.state.sent.length;
	tg.say(42, null);
	await until(() => tg.state.sent.slice(now).some((each) => /只认文字/u.test(each.text)), 'told');
});

test('AI completion reminders on Telegram and QQ carry only the title', async (t) => {
	const { tg, qq, qqLink, notifier, inbox, sessions } = await bound(t, { qq: true });
	await qqLink.start();
	await until(() => qqLink.channel().ready(), 'QQ ready');
	const notice = { kind: 'ai-done', title: 'AI 做完了：查资料', body: '回答摘要', key: 'ai-done:c1:u1', conversation: 'c1' };
	assert.equal(await notifier.send(notice), 'sent');
	assert.deepEqual(tg.state.sent.map(({ chat_id, text }) => [chat_id, text]), [['42', notice.title]]);
	assert.deepEqual(qq.state.sent.map(({ openid, text }) => [openid, text]), [['qq-owner', notice.title]]);
	assert.equal(sessions.size, 0);
	assert.deepEqual((await inbox.list()).items[0].channels, ['telegram', 'qq']);

	await notifier.set({ kinds: { 'ai-done': false } });
	assert.equal(await notifier.send({ ...notice, key: 'ai-done:c1:u2' }), 'off');
	assert.equal(tg.state.sent.length, 1);
	assert.equal(qq.state.sent.length, 1);
});

test('a test from the settings goes to Telegram only; notices say where they went', async (t) => {
	const { tg, qq, qqLink, notifier, inbox, sessions } = await bound(t, { qq: true });
	await qqLink.start();
	await until(() => qqLink.channel().ready(), 'QQ ready');
	assert.equal(await notifier.send({ kind: 'test', title: '测试', only: 'telegram' }), 'sent');
	assert.equal(tg.state.sent.length, 1);
	assert.equal(qq.state.sent.length, 0);
	assert.deepEqual((await inbox.list()).items[0].channels, ['telegram']);
	// Meant for the phone: to both.
	assert.equal(await notifier.send({ kind: 'found', title: '帮你留意到的发现', push: true, force: true }), 'sent');
	await until(() => qq.state.sent.length === 1, 'QQ');
	assert.equal(tg.state.sent.length, 2);
	assert.deepEqual((await inbox.list()).items[0].channels, ['telegram', 'qq']);
	// Kept in the 助手's conversation with where it went.
	tg.say(42, '你好');
	await until(() => sessions.size === 1, 'the conversation');
	const mine = [...sessions.values()][0];
	await until(() => mine.items.some((item) => item.kind === 'notified' && item.title === '帮你留意到的发现'), 'put in it');
	assert.deepEqual(mine.items.find((item) => item.kind === 'notified' && item.title === '帮你留意到的发现').channels, ['telegram', 'qq']);
});

test('sending: long text in pieces of at most 4096; a plain refusal marked refused; 429 waited for once', async (t) => {
	const { tg, notifier } = await bound(t);
	const long = Array.from({ length: 30 }, (_, index) => `第 ${index} 段：${'字'.repeat(290)}`).join('\n\n');
	// The assistant's channel cuts a notice for the phone; the bot itself splits what it is given.
	const bot = new TelegramBot({ token: tg.token, apiBase: tg.base, localOnly: true });
	assert.equal(await bot.send('42', long), 3);
	assert.ok(tg.state.sent.every((each) => each.text.length <= 4096));
	assert.equal(tg.state.sent.map((each) => each.text).join('\n\n'), long);

	// 403 (the author blocked the bot): refused, the key free again to try later.
	tg.fail('sendMessage', 403, { description: 'Forbidden: bot was blocked by the user' });
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:1', push: true, force: true }), 'refused');
	// 500: failed (it may have got there).
	tg.fail('sendMessage', 500, { description: 'Internal Server Error' });
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:2', push: true, force: true }), 'failed');
	// 429: waited for (retry_after) once, then sent.
	tg.state.sent.length = 0;
	tg.fail('sendMessage', 429, { description: 'Too Many Requests: retry after 1', retryAfter: 1 });
	const began = Date.now();
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:1', push: true, force: true }), 'sent');
	assert.ok(Date.now() - began >= 900);
	assert.equal(tg.state.sent.length, 1);
	// 429 twice: not again.
	tg.fail('sendMessage', 429, { retryAfter: 1, count: 2 });
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:3', push: true, force: true }), 'failed');
});

test('words: Telegram’s commands, help, pieces', () => {
	assert.deepEqual(commandOf('/start 123456'), { name: 'bind', code: '123456' });
	assert.deepEqual(commandOf('/start'), { name: 'help' });
	assert.deepEqual(commandOf('/help@SomeBot'), { name: 'help' });
	assert.deepEqual(commandOf('/stop'), { name: 'stop' });
	assert.deepEqual(commandOf('/new 你好'), { name: 'new', text: '你好' });
	assert.equal(commandOf('/status')?.name, 'status');
	assert.equal(commandOf('/starting'), null);
	assert.equal(commandOf('停一下这个计算'), null);
	assert.match(helpText('qq'), /在 QQ 里用/u);
	assert.match(helpText('telegram'), /\/status/u);
	assert.deepEqual(pieces('a'.repeat(10), 4), ['aaaa', 'aaaa', 'aa']);
	assert.deepEqual(pieces('one two\n\nthree four', 12), ['one two', 'three four']);
	// Never inside a surrogate pair.
	const emoji = pieces('ab😀cd', 3);
	assert.equal(emoji.join(''), 'ab😀cd');
	assert.ok(emoji.every((each) => !/[\uD800-\uDBFF]$/u.test(each)));
});
