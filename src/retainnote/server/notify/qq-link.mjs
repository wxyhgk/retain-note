import { randomInt, randomUUID } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { redacted } from '@blog/agents/redact.mjs';
import { QQ_API_BASES, QQ_TOKEN_BASE, QQBot } from './qq-bot.mjs';
import { QQ_PORTAL, QQLogin } from './qq-login.mjs';
import { answerOf, answerOfTurn, commandOf, cut, helpText, noticeText, waitingOf } from './qq-messages.mjs';

/**
 * The RetainNote and its author on QQ (设置 › 连接 › QQ 和主动消息): the author's bot (qq-bot.mjs) kept connected while it
 * is on; made by scanning a code with phone QQ (qq-login.mjs: who scanned is its owner), or its AppID and AppSecret
 * typed; the author bound as its owner otherwise by a code from the settings sent from QQ (「绑定 123456」); the Notifier's channel
 * `qq` (a notice, made short for a phone); and what the owner writes to it:
 *
 * - an answer to what the AI waits on in the conversation last told of, or in QQ's own (a permission: 1 允许 / 2
 *   拒绝; a question): to that conversation;
 * - 帮助, 停, 状态, 新对话 <text> (a new 「QQ 上的对话」 from now on; the one before kept, named for the day it ended);
 * - anything else, to the AI, always in one conversation: 「QQ 上的对话」 (its id kept in the settings, made again if it
 *   was deleted; pinned in the sidebar, marked QQ: the chat library's `channel`); said while it is busy, queued
 *   (「排上了」) and said once it is free; when its turn is over, the answer sent back (a notice `ai-done` with the key
 *   `ai-done:<conversation>:<user item>`, as the notices of each turn over have, so it goes once).
 *
 * Each notice sent to QQ about something else (a calculation, another conversation, a scheduled task, an AI's
 * message) is put in 「QQ 上的对话」 too (an item `notified`, shown there as the RetainNote's, not as the author's words),
 * and told its AI with what is said next (`untoldNotices`, AgentSessions' `beforeTurn`), so that 「这个结果怎么样」 is
 * understood; it reads the conversation a notice is about with read_conversation.
 *
 * Anyone else writing to the bot is told at most now and then that it serves its owner only. The AppSecret stays in
 * the settings file: never shown, never logged.
 *
 * Settings (`qqBot`): { on, appId, secret, owner, conversation, tokenBase?, apiBase?, portalBase? } — the bases only
 * to point a test at a stand-in on this machine.
 */

/** A pairing code lasts 10 minutes. */
const PAIRING_FOR = 10 * 60_000;
/** The conversation last told of is gone on with from QQ within this. */
const ABOUT_FOR = 2 * 60 * 60_000;
/** Someone not the owner is told once in this. */
const STRANGER_EVERY = 6 * 60 * 60_000;
/** Notices kept for 「QQ 上的对话」 while there is none yet (put in it once it is made). */
const UNPUT_MAX = 20;

export class QQLink {
	/** @type {QQBot | null} */
	#bot = null;
	/** The bot's AppID and secret it was made with, to know when they change. */
	#made = '';
	#pairing = null;
	/** The conversation the last notice was about (or the author last spoke in from QQ), and when. */
	#about = null;
	/** Keys of the answers to turns asked from QQ: their notice carries the answer whole. */
	#asked = new Map();
	#strangers = new Map();
	#stopped = false;
	/** @type {QQLogin | null} 扫码登录 going on, or the last one (its outcome shown). */
	#login = null;
	/** What was said from QQ and not yet told the AI (said while it was busy). */
	#queued = [];
	/** Whether what was said from QQ is being told the AI, one turn after another. */
	#working = false;
	/** Notices for 「QQ 上的对话」 while there is none (put in it once made). */
	#unput = [];
	/** The messages heard, taken one after another. */
	#hearing = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, notifier: import('./notifier.mjs').Notifier,
	 *   conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions,
	 *   panel: ReturnType<typeof import('../ai/panel-conversations.mjs').panelConversations>,
	 *   agentSettings: import('../ai/agent-settings.mjs').AgentSettings, chatLibrary?: import('../ai/chat-library.mjs').ChatLibrary | null, localOnly?: boolean,
	 *   fetch?: typeof fetch, WebSocket?: typeof WebSocket, now?: () => number, backoff?: number[], pollEvery?: number }} options
	 */
	constructor({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary = null, asking = new Set(), localOnly = false, fetch: fetchImpl = globalThis.fetch, WebSocket: Socket = globalThis.WebSocket, now = Date.now, backoff, pollEvery }) {
		this.settingsFile = settingsFile;
		/** Where 「QQ 上的对话」 is pinned and marked (ai/chat-library.mjs); none: not. */
		this.chatLibrary = chatLibrary;
		this.notifier = notifier;
		this.conversations = conversations;
		this.panel = panel;
		this.agentSettings = agentSettings;
		/** The conversations a turn asked from QQ is going on in: their end told here, not again by session-notices.mjs. */
		this.asking = asking;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.Socket = Socket;
		this.now = now;
		this.backoff = backoff;
		this.pollEvery = pollEvery;
		this.owner = null;
		notifier.addChannel(this.channel());
	}

	async #saved() {
		const saved = (await readSettings(this.settingsFile).catch(() => ({}))).qqBot ?? {};
		return {
			on: saved.on === true,
			appId: typeof saved.appId === 'string' ? saved.appId : '',
			secret: typeof saved.secret === 'string' ? saved.secret : '',
			owner: typeof saved.owner === 'string' && saved.owner ? saved.owner : null,
			conversation: typeof saved.conversation === 'string' ? saved.conversation : null,
			tokenBase: typeof saved.tokenBase === 'string' && saved.tokenBase ? saved.tokenBase : QQ_TOKEN_BASE,
			apiBases: typeof saved.apiBase === 'string' && saved.apiBase ? [saved.apiBase] : QQ_API_BASES,
			portal: typeof saved.portalBase === 'string' && saved.portalBase ? saved.portalBase : QQ_PORTAL,
		};
	}

	async #save(change) {
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, qqBot: { ...(settings.qqBot ?? {}), ...change } }));
	}

	/** Connected when it is on and set up (again, with what changed); stopped when not. */
	async start() {
		this.#stopped = false;
		const saved = await this.#saved();
		this.owner = saved.owner;
		const made = JSON.stringify([saved.appId, saved.secret, saved.tokenBase, saved.apiBases]);
		if (this.#bot && (!saved.on || made !== this.#made)) {
			this.#bot.stop();
			this.#bot = null;
		}
		if (this.#stopped || !saved.on || !saved.appId || !saved.secret || this.#bot) return;
		this.#made = made;
		this.#bot = new QQBot({ appId: saved.appId, secret: saved.secret, tokenBase: saved.tokenBase, apiBases: saved.apiBases, localOnly: this.localOnly, fetch: this.fetch, WebSocket: this.Socket, now: this.now, backoff: this.backoff, onMessage: (message) => this.#hear(message) });
		this.#bot.start();
	}

	stop() {
		this.#stopped = true;
		this.#login?.stop();
		this.#bot?.stop();
		this.#bot = null;
	}

	/** What the page shows: on, the AppID, whether a secret is kept (never it), how the connection is, bound or not. */
	async shown() {
		const saved = await this.#saved();
		const bot = this.#bot;
		const set = Boolean(saved.appId && saved.secret);
		const state = !set ? 'unset' : !saved.on ? 'off' : (bot?.state ?? 'stopped');
		const pairing = this.#pairing && this.#pairing.expires > this.now() ? this.#pairing : null;
		return { on: saved.on, appId: saved.appId, secretSet: Boolean(saved.secret), state, error: bot?.error ?? '', owner: Boolean(saved.owner), pairing, login: this.#login?.shown() ?? null };
	}

	/** 扫码登录: a code for phone QQ to scan; once scanned, the bot it made kept and connected, who scanned its owner. */
	async login() {
		this.#login?.stop();
		const saved = await this.#saved();
		const login = new QQLogin({
			portal: saved.portal,
			localOnly: this.localOnly,
			fetch: this.fetch,
			now: this.now,
			...(this.pollEvery ? { pollEvery: this.pollEvery } : {}),
			done: async ({ appId, secret, owner }) => {
				const was = await this.#saved();
				// The same bot scanned again by someone not told: its owner kept.
				await this.#save({ on: true, appId, secret, owner: owner ?? (was.appId === appId ? was.owner : null) });
				await this.start();
			},
		});
		this.#login = login;
		await login.start();
		return this.shown();
	}

	/** 扫码登录 given up. */
	stopLogin() {
		this.#login?.stop();
		this.#login = null;
		return this.shown();
	}

	/** The author's change: on or off, the AppID, the secret (blank: kept as it is). */
	async set(change = {}) {
		const next = {};
		if (typeof change.on === 'boolean') next.on = change.on;
		if (typeof change.appId === 'string') {
			const appId = change.appId.trim();
			if (appId && !/^\d{4,20}$/u.test(appId)) throw Object.assign(new Error(t('AppID 是一串数字')), { statusCode: 400 });
			next.appId = appId;
		}
		if (typeof change.secret === 'string' && change.secret.trim()) next.secret = change.secret.trim();
		// Another bot: its owner bound again.
		const saved = await this.#saved();
		if (next.appId !== undefined && next.appId !== saved.appId) Object.assign(next, { owner: null });
		await this.#save(next);
		await this.start();
		return this.shown();
	}

	/** A code to bind the owner with, for 10 minutes (a new one each time asked). */
	pair() {
		this.#pairing = { code: String(randomInt(0, 1_000_000)).padStart(6, '0'), expires: this.now() + PAIRING_FOR };
		return this.shown();
	}

	/** No owner any more (bound again by a code). */
	async unbind() {
		await this.#save({ owner: null });
		this.owner = null;
		return this.shown();
	}

	/** The Notifier's channel: ready when connected and bound; a notice, made for the phone. */
	channel() {
		return {
			name: 'qq',
			ready: () => Boolean(this.#bot && this.#bot.state === 'connected' && this.owner),
			send: async (notice) => {
				if (notice.conversation) this.#about = { id: notice.conversation, at: this.now() };
				const session = notice.conversation ? await this.conversations.find(notice.conversation).catch(() => null) : null;
				let shown = notice;
				// The answer to what was asked from QQ: whole (cut), whoever told of the turn being over.
				const asked = notice.key ? this.#asked.get(notice.key) : null;
				if (asked && session) {
					this.#asked.delete(notice.key);
					const answer = answerOfTurn(session.items, asked.item);
					if (answer) shown = { ...notice, body: answer };
				}
				await this.#send(noticeText(shown, { conversationTitle: session?.summary().title ?? null, waiting: waitingOf(session) }));
				// What it is about, for the AI of 「QQ 上的对话」 (not what is of that conversation itself, nor a test).
				const { conversation } = await this.#saved();
				if (notice.kind !== 'test' && (!notice.conversation || notice.conversation !== conversation)) await this.#put(notice, conversation);
			},
		};
	}

	/** A notice sent to QQ put in 「QQ 上的对话」 (`id`), as the RetainNote's; kept till it is made, if there is none. */
	async #put(notice, id) {
		const item = { kind: 'notified', id: randomUUID(), notice: notice.kind, title: String(notice.title ?? ''), body: cut(String(notice.body ?? ''), 1200), at: this.now(), conversation: notice.conversation ?? null, page: notice.page ?? null };
		const session = id ? await this.conversations.find(id).catch(() => null) : null;
		if (!session) {
			this.#unput = [...this.#unput, item].slice(-UNPUT_MAX);
			return;
		}
		session.addItem(item, session.items.at(-1)?.id ?? null);
	}

	async #send(markdown) {
		if (!this.#bot || !this.owner) return;
		await this.#bot.send(this.owner, markdown);
	}

	/** The desktop can deliver files only to the account already bound in QQ settings. */
	async sendFile(file, { signal } = {}) {
		const bot = this.#bot;
		const owner = this.owner;
		const checkBinding = () => {
			if (!bot || bot.state !== 'connected' || this.#bot !== bot || !owner || this.owner !== owner) {
				throw Object.assign(new Error(t('请先在设置里连接 QQ 机器人并绑定自己的账号')), { statusCode: 409 });
			}
		};
		checkBinding();
		return bot.sendFile(owner, file, { signal, checkBinding });
	}

	async #say(openid, markdown) {
		try {
			await this.#bot?.send(openid, markdown);
		} catch (error) {
			console.warn(`[retainnote] qq: ${error instanceof Error ? error.message : error}`);
		}
	}

	/** Messages to the bot, each taken in turn (in the order they came: what is queued is said in that order). */
	#hear(message) {
		this.#hearing = this.#hearing.then(() => this.#heard(message));
	}

	/** A message to the bot. */
	async #heard({ openid, content, id }) {
		try {
			this.#bot?.heard(openid, id);
			const command = commandOf(content);
			if (openid !== this.owner) return await this.#stranger(openid, command);
			if (command?.name === 'bind') return await this.#say(openid, t('已经绑定好了。'));
			if (command?.name === 'help') return await this.#say(openid, helpText());
			if (command?.name === 'status') return await this.#say(openid, await this.#status());
			if (command?.name === 'stop') return await this.#stop(openid);
			if (command?.name === 'new') return await this.#fresh(openid, command.text);
			// What an AI waits on: in the conversation last told of (lately), else in QQ's own.
			const { conversation } = await this.#saved();
			for (const about of new Set([this.#recent(), conversation].filter(Boolean))) {
				const waiting = waitingOf(this.#live(about));
				if (!waiting) continue;
				const answer = answerOf(content, waiting);
				if (answer?.retainnote) return await this.#say(openid, t('这个问题要在 RetainNote 里回答。'));
				if (answer) return await this.#answer(openid, about, waiting, answer);
				break;
			}
			return await this.#ask(openid, content);
		} catch (error) {
			await this.#say(openid, t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) }));
		}
	}

	/** Not the owner: binding with the code shown in the settings; else told now and then whom the bot is for. */
	async #stranger(openid, command) {
		const pairing = this.#pairing;
		if (command?.name === 'bind') {
			if (!pairing || pairing.expires <= this.now() || pairing.code !== command.code) return this.#say(openid, t('绑定码不对或者过期了：在 RetainNote 的 设置 › 连接 › QQ 和主动消息 里重新拿一个。'));
			this.#pairing = null;
			await this.#save({ owner: openid });
			this.owner = openid;
			return this.#say(openid, [t('绑定好了。RetainNote 有事会在这里告诉你，你也可以在这里和 AI 说话。'), '', helpText()].join('\n'));
		}
		const last = this.#strangers.get(openid) ?? 0;
		if (this.now() - last < STRANGER_EVERY) return;
		this.#strangers.set(openid, this.now());
		return this.#say(openid, this.owner ? t('这个机器人只为主人服务。') : t('还没有绑定：在 RetainNote 的 设置 › 连接 › QQ 和主动消息 里拿绑定码，发「绑定 123456」。'));
	}

	/** The conversation last told of, if lately. */
	#recent() {
		return this.#about && this.now() - this.#about.at < ABOUT_FOR ? this.#about.id : null;
	}

	/** A conversation going on now (not one only kept on disk), or null. */
	#live(id) {
		try {
			return this.conversations.get(id);
		} catch {
			return null;
		}
	}

	async #answer(openid, id, waiting, answer) {
		const session = this.#live(id);
		if (waiting.kind === 'permission') {
			session.answer(waiting.item.id, answer.optionId, { remote: true });
			return this.#say(openid, answer.allowed ? t('已允许：{name}', { name: answer.name }) : t('已拒绝：{name}', { name: answer.name }));
		}
		session.reply(waiting.item.id, answer.response);
		return this.#say(openid, t('已回答：{name}', { name: answer.name }));
	}

	async #status() {
		const live = (await this.conversations.list()).filter((entry) => entry.state === 'running' || entry.state === 'starting');
		if (!live.length) return t('没有对话在做事。');
		return [
			`**${t('在做事的对话')}**`,
			...live.map((entry) => `- ${entry.title || t('（没有标题）')}${waitingOf(this.#live(entry.id)) ? ` · ${t('在等你')}` : ''}`),
		].join('\n');
	}

	async #stop(openid) {
		const saved = await this.#saved();
		const session = [this.#recent(), saved.conversation].map((id) => (id ? this.#live(id) : null)).find((each) => each?.state === 'running');
		if (!session) return this.#say(openid, t('没有在做事的对话。'));
		session.cancel();
		return this.#say(openid, t('已停下「{title}」。', { title: session.summary().title || t('对话') }));
	}

	/**
	 * 「QQ 上的对话」, where all words from QQ go, awake to be spoken to: the one kept (the settings' `conversation`), or
	 * one made (begun with the panel's default AI, named, pinned and marked QQ) when there is none, or it was deleted.
	 */
	async #conversation() {
		const { conversation } = await this.#saved();
		if (conversation) {
			try {
				return await this.panel.awake(conversation);
			} catch (error) {
				// Deleted, or its AI not in the panel any more: a new one.
				if (error?.statusCode !== 404) throw error;
			}
		}
		return this.#begin();
	}

	/**
	 * A new 「QQ 上的对话」: begun, named, kept as the one; the notices kept for it put in it. Pinned and marked once
	 * spoken in (#turn: listed then).
	 */
	async #begin() {
		const agent = (await this.agentSettings.config(this.panel.used)).default;
		const session = await this.conversations.start(await this.panel.begun(agent));
		await this.conversations.rename(session.id, t('QQ 上的对话'));
		await this.#save({ conversation: session.id });
		const unput = this.#unput.splice(0);
		for (const item of unput) session.addItem(item, session.items.at(-1)?.id ?? null);
		return session;
	}

	/** The conversation marked as QQ's in the sidebar, pinned the first time (unpinned by the author after, it stays so). */
	async #mark(id) {
		if (!this.chatLibrary) return;
		try {
			const placed = await this.chatLibrary.placed(id);
			if (placed.channel === 'qq') return;
			await this.chatLibrary.note(id, { channel: 'qq' });
			await this.chatLibrary.place([id], { pinned: true });
		} catch (error) {
			console.warn(`[retainnote] qq: ${error instanceof Error ? error.message : error}`);
		}
	}

	/**
	 * 新对话: a new 「QQ 上的对话」 from now on (what is said with it, said in it); the one before kept as it is, named for
	 * the day (「QQ 上的对话（11-23 之前）」), no longer pinned or marked.
	 */
	async #fresh(openid, text) {
		const { conversation: before } = await this.#saved();
		if (before) {
			const date = new Date(this.now());
			const kept = await this.conversations
				.rename(before, t('QQ 上的对话（{date} 之前）', { date: `${date.getMonth() + 1}-${date.getDate()}` }))
				.then(() => true, () => false);
			if (kept && this.chatLibrary) {
				await this.chatLibrary.note(before, { channel: null }).catch(() => {});
				await this.chatLibrary.place([before], { pinned: false }).catch(() => {});
			}
		}
		await this.#begin();
		if (text.trim()) return this.#ask(openid, text);
		return this.#say(openid, t('开了一个新的「QQ 上的对话」，之后在这里说的话都发到它那里。'));
	}

	/** Whether 「QQ 上的对话」 is doing something now. */
	async #busy() {
		const { conversation } = await this.#saved();
		const session = conversation ? this.#live(conversation) : null;
		return session?.state === 'running' || session?.state === 'starting';
	}

	/**
	 * `text` said to the AI of 「QQ 上的对话」, its answer sent back once its turn is over. Said while it is busy (a turn
	 * from QQ, or the author's in the RetainNote): queued, said so (「排上了」), and said once it is free (what was queued
	 * meanwhile, together).
	 */
	async #ask(openid, text) {
		if (!text.trim()) return this.#say(openid, t('要说点什么。发「帮助」看能做什么。'));
		const busy = this.#working || (await this.#busy());
		this.#queued.push(text.trim());
		if (busy) await this.#say(openid, t('排上了，等它做完这件事就接着做。'));
		if (!this.#working) void this.#work(openid);
	}

	/** What was said from QQ told the AI, a turn at a time, till nothing is left; what went wrong said on QQ. */
	async #work(openid) {
		this.#working = true;
		try {
			while (this.#queued.length) {
				const session = await this.#conversation();
				if (session.state === 'starting') await session.ready();
				// Busy with what the author said in the RetainNote: once that is over.
				if (session.state === 'running') await turnOver(session);
				const said = this.#queued.splice(0).join('\n\n');
				await this.#turn(session, said);
			}
		} catch (error) {
			this.#queued = [];
			await this.#say(openid, t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) }));
		} finally {
			this.#working = false;
		}
	}

	/** One turn of 「QQ 上的对话」 begun by `text`; its answer sent back once it is over. */
	async #turn(session, text) {
		const from = session.items.length;
		session.prompt(text);
		const user = session.items.slice(from).find((item) => item.kind === 'user');
		if (!user) return;
		// Spoken in, so listed: marked in the sidebar (the first time).
		await this.#mark(session.id);
		const key = `ai-done:${session.id}:${user.id}`;
		this.#asked.set(key, { item: user.id });
		this.asking.add(session.id);
		let ended;
		try {
			ended = await turnOver(session);
		} finally {
			// Taken out after the hooks that run at the turn's end (the notices of session-notices.mjs) have seen it.
			setTimeout(() => this.asking.delete(session.id), 0);
		}
		const answer = answerOfTurn(session.items, user.id);
		const title = ended.error ? t('AI 没做完：{why}', { why: ended.error }) : t('AI 回答了');
		await this.notifier.send({ kind: 'ai-done', force: true, key, conversation: session.id, title, body: answer ? cut(answer) : '' });
		this.#asked.delete(key);
	}
}

/**
 * The notices put in `session` since its agent was last told (`notified` items not `told`): marked told, given to
 * tell it with what is said now (AgentSessions' `beforeTurn`: PromptContext `notices`). None: nothing.
 * @param {{ items: Array<Record<string, any>>, putItem(item: Record<string, any>): void }} session
 */
export function untoldNotices(session) {
	const untold = session.items.filter((item) => item.kind === 'notified' && !item.told);
	if (!untold.length) return {};
	for (const item of untold) {
		try {
			session.putItem({ ...item, told: true });
		} catch {
			// Gone meanwhile.
		}
	}
	return { notices: untold.map((item) => ({ kind: item.notice, title: item.title, body: item.body ?? '', at: item.at, conversation: item.conversation ?? null, page: item.page ?? null })) };
}

/** Once the turn going on in `session` is over: what went wrong, if something did. */
function turnOver(session) {
	return new Promise((resolve) => {
		let done = false;
		let stop = null;
		const check = () => {
			if (done || session.state === 'running' || session.state === 'starting') return;
			done = true;
			stop?.();
			const last = session.items.at(-1);
			// Sent to QQ, off this machine: no keys, no home folder in it (redact.mjs).
			resolve({ error: redacted(session.state === 'failed' ? session.error || t('AI 出错了') : last?.kind === 'error' ? last.message || t('AI 出错了') : last?.kind === 'stop' && last.reason === 'cancelled' ? t('被停下了') : '') });
		};
		stop = session.subscribe(check);
		if (done) stop();
	});
}
