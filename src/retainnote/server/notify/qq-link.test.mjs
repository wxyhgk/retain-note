import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { KINDS, Notifier } from './notifier.mjs';
import { QQBot } from './qq-bot.mjs';
import { QQLink } from './qq-link.mjs';
import { NoticeInbox } from './notice-inbox.mjs';
import { answerOf, commandOf, cut, noticeText, waitingOf } from './assistant-messages.mjs';
import { qqStandIn } from './qq-stand-in.mjs';

// Only ever the stand-in on this machine (qq-stand-in.mjs): never QQ, never a model.

const until = async (check, what = 'it') => {
	const end = Date.now() + 5000;
	while (Date.now() < end) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	assert.fail(`waited for ${what}`);
};

/** A conversation of the AI panel, as the link uses it: told something, it answers `reply` (or asks leave first). */
class FakeSession {
	constructor(id, { answer = (text) => `答：${text}`, ask = null, delay = 5 } = {}) {
		this.delay = delay;
		this.id = id;
		this.state = 'idle';
		this.items = [];
		this.listeners = new Set();
		this.answerWith = answer;
		this.ask = ask;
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
		if (this.ask) {
			this.items.push({ kind: 'permission', id: 'leave', title: this.ask, options: [{ optionId: 'yes', name: '允许', kind: 'allow_once' }, { optionId: 'no', name: '拒绝', kind: 'reject_once' }], chosen: null });
			this.tell();
			return;
		}
		setTimeout(() => this.finish(this.answerWith(text)), this.delay);
	}
	addItem(item) {
		this.items.push(item);
		this.tell();
	}
	putItem(item) {
		const at = this.items.findIndex((each) => each.id === item.id);
		if (at < 0) throw Object.assign(new Error('没有这一条'), { statusCode: 404 });
		this.items[at] = item;
	}
	finish(text) {
		this.items.push({ kind: 'tool', id: `tool-${this.items.length}`, title: 'read' }, { kind: 'message', id: `m-${this.items.length}`, text });
		this.state = 'idle';
		this.tell();
	}
	answer(id, optionId) {
		const item = this.items.find((each) => each.id === id);
		item.chosen = optionId;
		this.ask = null;
		setTimeout(() => this.finish(optionId === 'yes' ? '做好了' : '没做'), 5);
	}
	cancel() {
		this.state = 'idle';
		this.items.push({ kind: 'stop', id: 'stop', reason: 'cancelled' });
		this.tell();
	}
}

async function made(t, { standIn = {}, saved = {}, session = {} } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'qq-link-'));
	const qq = await qqStandIn(standIn);
	const settingsFile = join(root, 'settings.json');
	await writeFile(settingsFile, JSON.stringify({ qqBot: { tokenBase: qq.base, apiBase: qq.base, portalBase: qq.base, appId: qq.appId, secret: qq.secret, ...saved } }));
	const inbox = new NoticeInbox();
	const notifier = new Notifier({ settingsFile, inbox, now: () => Date.now() });
	const sessions = new Map();
	let made = 0;
	const conversations = {
		started: [],
		async start(begun) {
			const one = new FakeSession(`c${++made}`, session);
			sessions.set(one.id, one);
			this.started.push(begun);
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
	// The chat library: where the 助手's conversation is marked (listed apart in the left column).
	const placed = {};
	const chatLibrary = {
		placed: async (id) => placed[id] ?? {},
		note: async (id, fields) => {
			const next = { ...(placed[id] ?? {}) };
			for (const [key, value] of Object.entries(fields)) value === null ? delete next[key] : (next[key] = value);
			placed[id] = next;
		},
		place: async (ids, change) => ids.forEach((id) => (placed[id] = { ...(placed[id] ?? {}), ...change })),
	};
	const link = new QQLink({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary, inbox, localOnly: true, backoff: [20], pollEvery: 10 });
	t.after(async () => {
		link.stop();
		notifier.stop();
		await qq.close();
		await rm(root, { recursive: true, force: true });
	});
	return { qq, link, notifier, inbox, sessions, conversations, placed, settingsFile, settings: async () => {
		const kept = JSON.parse(await readFile(settingsFile, 'utf8'));
		// The assistant's conversation kept apart from the bot's settings (assistant.mjs).
		return { ...kept.qqBot, ...(kept.assistant ? { conversation: kept.assistant.conversation } : {}) };
	} };
}

test('the bot: a token asked once and again before it ends; identified, heartbeats acked, a message heard', async (t) => {
	// Heartbeats often, but not so often that a busy machine (the whole suite at once) is late with an ack: the bot takes
	// a heartbeat not acked by the next for a dead line and connects again, and a message said meanwhile is lost.
	const qq = await qqStandIn({ heartbeat: 250, expiresIn: 61 });
	t.after(() => qq.close());
	const heard = [];
	let now = Date.now();
	const bot = new QQBot({ appId: qq.appId, secret: qq.secret, tokenBase: qq.base, apiBases: [qq.base], localOnly: true, now: () => now, onMessage: (message) => heard.push(message) });
	t.after(() => bot.stop());
	assert.equal(await bot.token(), 'token-1');
	assert.equal(await bot.token(), 'token-1');
	// A minute before it ends (61 s): asked again.
	now += 2000;
	assert.equal(await bot.token(), 'token-2');
	bot.start();
	await until(() => bot.state === 'connected', 'connected');
	assert.equal(qq.state.identified.length, 1);
	assert.equal(qq.state.identified[0].intents, 1 << 25);
	assert.match(qq.state.identified[0].token, /^QQBot token-\d+$/u);
	await until(() => qq.state.heartbeats >= 2, 'heartbeats');
	qq.say('someone', ' 你好 ');
	await until(() => heard.length === 1, 'the message');
	assert.deepEqual({ ...heard[0], timestamp: '' }, { openid: 'someone', content: '你好', id: 'message-1', timestamp: '' });
	// Dropped by QQ: connected again, the session resumed.
	qq.drop(4000);
	await until(() => qq.state.resumed === 1 && bot.state === 'connected', 'resumed');
});

test('a local file is delivered only to the account bound in QQ settings', async (t) => {
	const { qq, link, settingsFile } = await made(t);
	const file = { name: 'demo.pdf', bytes: Buffer.from('%PDF-1.4\n') };
	await assert.rejects(link.sendFile(file), { statusCode: 409 });
	await writeFile(settingsFile, JSON.stringify({ qqBot: { on: true, appId: qq.appId, secret: qq.secret, owner: 'owner', tokenBase: qq.base, apiBase: qq.base } }));
	await link.start();
	await until(async () => (await link.shown()).state === 'connected', 'connected');
	qq.state.proactive = false;
	await assert.rejects(link.sendFile(file), { code: 40034025 });
	assert.equal(qq.state.sent.length, 0);
	const message = qq.say('owner', '帮助');
	await until(() => qq.state.sent.length === 1, 'reply to the owner');
	const sent = await link.sendFile(file);
	assert.equal(sent.id, 'sent-2');
	assert.equal(qq.state.sent[1].msg_type, 7);
	assert.equal(qq.state.sent[1].msg_id, message);
	assert.equal(qq.state.sent[1].msg_seq, qq.state.sent[0].msg_seq + 1);
	assert.deepEqual(qq.state.sent[1].file, { openid: 'owner', ...file });
});

test('file delivery switches to proactive on a definite reply expiry and never repeats an uncertain send', async (t) => {
	const qq = await qqStandIn();
	t.after(() => qq.close());
	const bot = new QQBot({ appId: qq.appId, secret: qq.secret, tokenBase: qq.base, apiBases: [qq.base], localOnly: true });
	const file = { name: 'demo.pdf', bytes: Buffer.from('%PDF-1.4\n') };
	bot.heard('owner', 'expired');
	qq.state.expireFileReplies = true;
	assert.equal((await bot.sendFile('owner', file)).id, 'sent-1');
	assert.equal(qq.state.sent[0].msg_id, undefined);

	bot.heard('owner', 'recent');
	qq.state.expireFileReplies = false;
	qq.state.dropFileReceipt = true;
	await assert.rejects(bot.sendFile('owner', file));
	assert.equal(qq.state.sent.length, 2);
	assert.equal(qq.state.sent[1].msg_id, 'recent');
});

test('the bot: a wrong secret said, not tried again and again; Markdown refused, text from then on; QQ itself never on a test server', async (t) => {
	const qq = await qqStandIn({ markdown: false });
	t.after(() => qq.close());
	const wrong = new QQBot({ appId: qq.appId, secret: 'wrong', tokenBase: qq.base, apiBases: [qq.base], localOnly: true });
	wrong.start();
	await until(() => wrong.state === 'error', 'the error');
	assert.match(wrong.error, /AppID 或 AppSecret/u);
	assert.equal(qq.state.tokens, 0);

	const bot = new QQBot({ appId: qq.appId, secret: qq.secret, tokenBase: qq.base, apiBases: [qq.base], localOnly: true });
	await bot.send('owner', '**标题**\n正文');
	await bot.send('owner', '**又一条**');
	assert.equal(qq.state.refused.length, 1);
	assert.deepEqual(qq.state.sent.map((each) => [each.msg_type, each.text]), [[0, '标题\n正文'], [0, '又一条']]);
	// A reply to the author's message while it can be one: its id, each reply its own seq.
	bot.heard('owner', 'their-message');
	await bot.send('owner', 'a');
	await bot.send('owner', 'b');
	assert.deepEqual(qq.state.sent.slice(-2).map((each) => [each.msg_id, each.msg_seq]), [['their-message', 1], ['their-message', 2]]);
	// The author turned 允许主动发送 off: said so.
	qq.state.proactive = false;
	await assert.rejects(bot.send('someone-else', 'c'), /允许主动发送/u);

	// QQ's own addresses on a test server: refused before anything is sent.
	let asked = 0;
	const real = new QQBot({ appId: '1', secret: 's', localOnly: true, fetch: async () => (asked += 1, new Response('{}')) });
	await assert.rejects(real.token(), /测试服务器只连本机/u);
	real.start();
	await until(() => real.state === 'error', 'refused');
	assert.equal(asked, 0);
	real.stop();
});

test('扫码登录: a code to scan; scanned, the bot kept and connected, who scanned its owner; QQ itself never on a test server', async (t) => {
	const { qq, link, settings } = await made(t, { saved: { appId: '', secret: '' } });
	assert.equal((await link.shown()).state, 'unset');
	const { login } = await link.login();
	assert.equal(login.state, 'waiting');
	assert.equal(login.code, 'https://q.qq.com/qqbot/openclaw/connect.html?task_id=task-1&source=retainnote&_wv=2');
	await until(() => qq.state.polls >= 2, 'polled');
	// The code expired: a new one.
	qq.expire();
	await until(async () => (await link.shown()).login?.code.includes('task-2'), 'a new code');
	qq.scan('scanner');
	await until(async () => (await link.shown()).state === 'connected', 'connected');
	const shown = await link.shown();
	assert.equal(shown.login.state, 'done');
	assert.equal(shown.owner, true);
	assert.equal(JSON.stringify(shown).includes(qq.secret), false);
	assert.deepEqual(await settings(), { ...(await settings()), on: true, appId: qq.appId, secret: qq.secret, owner: 'scanner' });
	assert.equal(link.channel().ready(), true);

	// QQ's own portal on a test server: not asked.
	await writeFile(link.settingsFile, JSON.stringify({ qqBot: {} }));
	const refused = (await link.login()).login;
	assert.equal(refused.state, 'error');
	assert.match(refused.error, /测试服务器只连本机/u);
});

test('pairing: the code from the settings binds who sent it; a stranger is told once whom the bot is for, then nothing', async (t) => {
	const { qq, link, settings } = await made(t, { saved: { on: true } });
	await link.set({ appId: qq.appId, secret: qq.secret });
	await until(async () => (await link.shown()).state === 'connected', 'connected');
	const shown = await link.shown();
	assert.equal(shown.secretSet, true);
	assert.equal('secret' in shown, false);
	assert.equal(JSON.stringify(shown).includes(qq.secret), false);
	assert.equal(link.channel().ready(), false);

	const { pairing } = await link.pair();
	assert.match(pairing.code, /^\d{6}$/u);
	qq.say('stranger', '绑定 000000'.replace('000000', pairing.code === '000000' ? '111111' : '000000'));
	await until(() => qq.state.sent.length === 1, 'refused');
	assert.match(qq.state.sent[0].text, /绑定码不对/u);
	qq.say('owner', `绑定 ${pairing.code}`);
	await until(() => qq.state.sent.length === 2, 'bound');
	assert.match(qq.state.sent[1].text, /绑定好了/u);
	assert.equal((await settings()).owner, 'owner');
	assert.equal((await link.shown()).owner, true);
	assert.equal(link.channel().ready(), true);

	qq.say('stranger', '你是谁');
	await until(() => qq.state.sent.length === 3, 'told');
	assert.equal(qq.state.sent[2].openid, 'stranger');
	assert.match(qq.state.sent[2].text, /只为主人服务/u);
	qq.say('stranger', '在吗');
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(qq.state.sent.length, 3);

	await link.unbind();
	assert.equal((await settings()).owner, null);
	assert.equal(link.channel().ready(), false);
});

test('words from QQ go to the 助手’s conversation; the answer comes back once, with the key the turn-over notices have', async (t) => {
	const { qq, link, notifier, sessions, conversations, settings } = await made(t, { saved: { on: true, owner: 'owner' } });
	await link.start();
	await until(() => link.channel().ready(), 'ready');
	const sent = [];
	const send = notifier.send.bind(notifier);
	notifier.send = async (notice) => (sent.push(notice), send(notice));

	qq.say('owner', '算一下 1+1');
	await until(() => qq.state.sent.length === 1, 'the answer');
	const conversation = [...sessions.values()][0];
	assert.equal(conversation.title, '助手');
	// Kept as said from the phone's QQ.
	assert.equal(conversation.items[0].via, 'qq');
	assert.deepEqual(conversations.started, [{ agent: 'pi' }]);
	assert.equal((await settings()).conversation, conversation.id);
	assert.equal(sent[0].key, `ai-done:${conversation.id}:user-0`);
	assert.equal(sent[0].force, true);
	assert.match(qq.state.sent[0].text, /答：算一下 1\+1/u);
	assert.match(qq.state.sent[0].text, /对话：助手/u);
	// A passive reply to what the author wrote.
	assert.equal(qq.state.sent[0].msg_id, 'message-1');
	// The same turn told over by the RetainNote too (another notice of it): not sent again.
	assert.equal(await notifier.send({ kind: 'ai-done', key: sent[0].key, conversation: conversation.id, title: '做完了', force: true }), 'nowhere');

	// Said again: the same conversation goes on.
	qq.say('owner', '再算 2+2');
	await until(() => qq.state.sent.length === 2, 'the second answer');
	assert.equal(sessions.size, 1);
	assert.deepEqual(conversation.told, ['算一下 1+1', '再算 2+2']);

	// 新对话: one of its own.
	qq.say('owner', '新对话 写首诗');
	await until(() => qq.state.sent.length === 3, 'the new one');
	assert.equal(sessions.size, 2);
	assert.deepEqual([...sessions.values()][1].told, ['写首诗']);
	// 帮助.
	qq.say('owner', '帮助');
	await until(() => qq.state.sent.length === 4, 'help');
	assert.match(qq.state.sent[3].text, /新对话/u);
});

test('the AI waiting on leave in the conversation last told of: 1 from QQ allows it, the answer sent after', async (t) => {
	const { qq, link, notifier, sessions } = await made(t, { saved: { on: true, owner: 'owner' }, session: { ask: '运行 rm -rf build', answer: () => 'x'.repeat(3000) } });
	await link.start();
	await until(() => link.channel().ready(), 'ready');
	await notifier.set({ always: true });

	qq.say('owner', '清理一下');
	const conversation = await (async () => {
		await until(() => sessions.size === 1 && [...sessions.values()][0].items.length === 2, 'asking');
		return [...sessions.values()][0];
	})();
	// The notice of it waiting (as the RetainNote sends it): how to answer said.
	assert.equal(await notifier.send({ kind: 'ai-waiting', key: `ai-waiting:${conversation.id}:leave`, conversation: conversation.id, title: 'AI 在等你允许', urgent: true }), 'sent');
	await until(() => qq.state.sent.length === 1, 'the notice');
	assert.match(qq.state.sent[0].text, /运行 rm -rf build/u);
	assert.match(qq.state.sent[0].text, /回复 1 允许 \/ 2 拒绝/u);
	qq.say('owner', '1');
	await until(() => qq.state.sent.length >= 2, 'confirmed');
	assert.match(qq.state.sent[1].text, /已允许：允许/u);
	assert.equal(conversation.items[1].chosen, 'yes');
	await until(() => qq.state.sent.length === 3, 'the answer');
	assert.match(qq.state.sent[2].text, /做好了/u);
});

/** Connected and bound, the notices sent at the Mac too (always). */
async function ready(t, options = {}) {
	const made_ = await made(t, { ...options, saved: { on: true, owner: 'owner', ...(options.saved ?? {}) } });
	await made_.link.start();
	await until(() => made_.link.channel().ready(), 'ready');
	await made_.notifier.set({ always: true });
	return made_;
}

/** A conversation of the panel other than QQ's, made as the panel makes them. */
async function another(conversations, sessions, options = {}) {
	const other = await conversations.start({ agent: 'pi' });
	Object.assign(other, options);
	conversations.started.pop();
	sessions.set(other.id, other);
	return other;
}

test('all configured notice kinds reach QQ and are kept in the inbox', async (t) => {
	const { qq, notifier, inbox, sessions, conversations, placed, settings } = await ready(t);
	qq.say('owner', '你好');
	await until(() => qq.state.sent.length === 1, 'the answer');
	const mine = [...sessions.values()][0];
	assert.equal(mine.title, '助手');
	assert.equal((await settings()).conversation, mine.id);
	// Marked the assistant's (listed apart in the left column), not pinned.
	assert.deepEqual(placed[mine.id], { channel: 'assistant' });

	const other = await another(conversations, sessions, { title: '算能垒' });
	for (const kind of KINDS) {
		assert.equal(await notifier.send({ kind, title: kind, key: `ordinary:${kind}`, conversation: other.id }), 'sent');
	}
	const notices = (await inbox.list()).items.filter(({ key }) => key?.startsWith('ordinary:'));
	assert.deepEqual(new Set(notices.map(({ kind }) => kind)), new Set(KINDS));
	assert.ok(notices.every(({ channels }) => channels.length === 1 && channels[0] === 'qq'));
	assert.equal(qq.state.sent.length, 1 + KINDS.length);
	await until(() => mine.items.filter((item) => item.kind === 'notified').length === KINDS.length, 'put in the conversation');
	assert.ok(mine.items.filter((item) => item.kind === 'notified').every((item) => item.outcome === 'sent'));

	await notifier.set({ kinds: { job: false } });
	assert.equal(await notifier.send({ kind: 'job', title: '计算完成' }), 'off');
	await notifier.set({ always: false });
	notifier.seen();
	assert.equal(await notifier.send({ kind: 'automation', title: '定时任务完成' }), 'here');
	qq.say('owner', '这个结果怎么样');
	await until(() => qq.state.sent.length === 2 + KINDS.length, 'the second answer');
	assert.deepEqual(mine.told, ['你好', '这个结果怎么样']);
	assert.deepEqual(other.told, []);
	assert.equal(sessions.size, 2);
});

test('帮我留意’s findings pushed through the assistant: to QQ whatever the settings, kept in 消息 and put in its conversation; too many refused', async (t) => {
	const { qq, link, notifier, inbox, sessions } = await ready(t);
	qq.say('owner', '你好');
	await until(() => qq.state.sent.length === 1, 'the answer');
	const mine = [...sessions.values()][0];
	// At the Mac, ordinary notices not sent: this one is.
	await notifier.set({ always: false });
	notifier.seen();
	assert.equal(await link.assistant.push({ title: '帮你留意到的发现', body: 'Water and barriers\nhttps://arxiv.org/abs/2612.00001', key: 'found:watch:1' }), 'sent');
	assert.equal(qq.state.sent.length, 2);
	assert.match(qq.state.sent[1].text, /帮你留意到的发现/u);
	assert.match(qq.state.sent[1].text, /Water and barriers/u);
	assert.ok((await inbox.list()).items.some((item) => item.kind === 'found' && item.key === 'found:watch:1'));
	await until(() => mine.items.some((item) => item.kind === 'notified' && item.title === '帮你留意到的发现' && item.outcome === 'sent'), 'put in the conversation');
	// Too soon after: refused, nothing sent.
	await assert.rejects(link.assistant.push({ title: '又一个', key: 'found:watch:2' }), { statusCode: 429 });
	await assert.rejects(link.assistant.push({ title: ' ' }), { statusCode: 400 });
	assert.equal(qq.state.sent.length, 2);
	assert.deepEqual(link.assistant.channels(), [{ name: 'qq', ready: true }]);
});

test('QQ receives a desktop approval reminder and leaves the decision in RetainNote', async (t) => {
	const { qq, link, notifier, sessions, conversations } = await ready(t);
	const other = await another(conversations, sessions, { title: '清理' });
	other.state = 'running';
	other.items.push({ kind: 'user', id: 'u', text: '清理一下' }, { kind: 'permission', id: 'leave', title: '运行 rm -rf build', options: [{ optionId: 'yes', name: '允许', kind: 'allow_once' }, { optionId: 'no', name: '拒绝', kind: 'reject_once' }], chosen: null });
	assert.equal(await notifier.send({ kind: 'ai-waiting', key: `ai-waiting:${other.id}:leave`, conversation: other.id, title: 'AI 在等你允许', body: '1 允许 / 2 拒绝', urgent: true }), 'sent');
	assert.deepEqual(qq.state.sent.map((entry) => entry.text), ['AI 在等你允许\n这个问题要在 RetainNote 里回答。']);
	qq.say('owner', '1');
	await until(() => sessions.size === 2 && [...sessions.values()].some((each) => each.title === '助手' && each.told.length === 1), 'said in the assistant’s');
	assert.equal(other.items[1].chosen, null);
	assert.deepEqual(other.told, []);

	// A desktop turn in the assistant itself is also reported without accepting an approval from QQ.
	const assistant = sessions.get(await link.assistant.open());
	await until(() => assistant.state === 'idle' && qq.state.sent.length === 2, 'the assistant answered');
	assistant.ask = '操作确认';
	assistant.prompt('电脑上发起的任务');
	assert.equal(await notifier.send({ kind: 'ai-waiting', key: `ai-waiting:${assistant.id}:leave`, conversation: assistant.id, title: 'AI 在等你允许', urgent: true }), 'sent');
	qq.say('owner', '1');
	await until(() => qq.state.sent.length === 4, 'the reply about desktop approval');
	assert.equal(qq.state.sent.at(-1).text, '这个问题要在 RetainNote 里回答。');
	assert.equal(assistant.items.find((item) => item.id === 'leave').chosen, null);
});

test('busy: what is said is queued (排上了) and said once it is free, together; the author’s own turn in the RetainNote waited for too', async (t) => {
	const { qq, sessions } = await ready(t, { session: { delay: 300 } });
	qq.say('owner', '第一件');
	await until(() => sessions.size === 1 && [...sessions.values()][0].state === 'running', 'working');
	qq.say('owner', '第二件');
	qq.say('owner', '第三件');
	await until(() => qq.state.sent.filter((each) => /排上了/u.test(each.text)).length === 2, 'queued');
	await until(() => qq.state.sent.filter((each) => /答：/u.test(each.text)).length === 2, 'both answered');
	const mine = [...sessions.values()][0];
	assert.deepEqual(mine.told, ['第一件', '第二件\n\n第三件']);
	assert.equal(qq.state.sent.some((each) => /还在做事/u.test(each.text)), false);

	// The author speaking in the RetainNote meanwhile: QQ's words wait for that turn.
	mine.prompt('在 RetainNote 里说的');
	qq.say('owner', '第四件');
	await until(() => mine.told.length === 4, 'after it');
	assert.deepEqual(mine.told.slice(2), ['在 RetainNote 里说的', '第四件']);
	assert.equal(qq.state.sent.filter((each) => /排上了/u.test(each.text)).length, 3);
});

test('新对话: a new conversation of the 助手 from now on, the one before kept and named for the day; deleted, made again', async (t) => {
	const { qq, sessions, placed, settings } = await ready(t);
	qq.say('owner', '旧的');
	await until(() => qq.state.sent.length === 1, 'the answer');
	const before = [...sessions.values()][0];
	qq.say('owner', '新对话');
	await until(() => qq.state.sent.length === 2, 'told');
	assert.match(qq.state.sent[1].text, /开了一个新的「助手」对话/u);
	const now = new Date();
	assert.equal(before.title, `助手（${now.getMonth() + 1}-${now.getDate()} 之前）`);
	assert.deepEqual(placed[before.id], { pinned: false });
	const fresh = [...sessions.values()][1];
	assert.equal(fresh.title, '助手');
	assert.equal((await settings()).conversation, fresh.id);
	qq.say('owner', '接着说');
	await until(() => qq.state.sent.length === 3, 'answered in the new one');
	assert.deepEqual(placed[fresh.id], { channel: 'assistant' });
	assert.deepEqual(fresh.told, ['接着说']);
	assert.deepEqual(before.told, ['旧的']);

	// Deleted in the RetainNote: made again when next spoken to.
	sessions.delete(fresh.id);
	qq.say('owner', '还在吗');
	await until(() => qq.state.sent.length === 4, 'answered');
	const again = [...sessions.values()].at(-1);
	assert.notEqual(again.id, fresh.id);
	assert.deepEqual(again.told, ['还在吗']);
	assert.equal((await settings()).conversation, again.id);

	// 停 and 状态 as before.
	qq.say('owner', '状态');
	await until(() => qq.state.sent.length === 5, 'status');
	assert.match(qq.state.sent[4].text, /没有对话在做事/u);
});

test('words: notices for the phone, answers to what is asked, commands, cutting', () => {
	assert.equal(commandOf('新对话 你好')?.text, '你好');
	assert.equal(commandOf('绑定 123456')?.code, '123456');
	assert.equal(commandOf('停')?.name, 'stop');
	assert.equal(commandOf('停一下这个计算'), null);
	const permission = { kind: 'permission', item: { options: [{ optionId: 'a', name: '允许', kind: 'allow_once' }, { optionId: 'r', name: '拒绝', kind: 'reject_once' }] } };
	assert.equal(answerOf('好', permission).optionId, 'a');
	assert.equal(answerOf('2', permission).optionId, 'r');
	assert.equal(answerOf('先别急', permission), null);
	const session = { state: 'running', items: [{ kind: 'user', id: 'u' }, { kind: 'question', id: 'q', message: '用哪个基组？', schema: { type: 'object', properties: { basis: { type: 'string', oneOf: [{ const: 'svp', title: 'def2-SVP' }, { const: 'tzvp', title: 'def2-TZVP' }] } } }, answer: null }] };
	const waiting = waitingOf(session);
	assert.deepEqual(answerOf('2', waiting).response, { action: 'accept', content: { basis: 'tzvp' } });
	assert.deepEqual(answerOf('def2-SVP', waiting).response, { action: 'accept', content: { basis: 'svp' } });
	assert.match(noticeText({ kind: 'ai-waiting', title: 'AI 在问你' }, { conversationTitle: '算能垒', waiting }), /\*\*AI 在问你\*\*\n对话：算能垒[\s\S]*1\. def2-SVP\n2\. def2-TZVP/u);
	assert.deepEqual(answerOf('随便', { kind: 'question', item: {}, form: null }), { retainnote: true });
	assert.match(cut('字'.repeat(2000)), /（全文在 RetainNote 里）$/u);
	assert.equal(noticeText({ kind: 'job', title: '计算跑完了', body: 'xtb opt' }), '**计算跑完了**\n\nxtb opt');
});
