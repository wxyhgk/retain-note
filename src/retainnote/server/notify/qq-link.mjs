import { randomInt } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { QQ_API_BASES, QQ_TOKEN_BASE, QQBot, QQError } from './qq-bot.mjs';
import { QQ_PORTAL, QQLogin } from './qq-login.mjs';
import { Assistant } from './assistant.mjs';
import { commandOf, helpText } from './assistant-messages.mjs';

export { untoldNotices } from './assistant.mjs';

/**
 * The RetainNote and its author on QQ (设置 › 连接 › QQ、Telegram 和主动消息): the author's bot (qq-bot.mjs) kept connected while it
 * is on; made by scanning a code with phone QQ (qq-login.mjs: who scanned is its owner), or its AppID and AppSecret
 * typed; the author bound as its owner otherwise by a code from the settings sent from QQ (「绑定 123456」). It is one of
 * the 助手's channels (assistant.mjs): what the owner writes goes there (`via: 'qq'`), and what it sends back (answers,
 * what the AI waits on, a connection test, 帮我留意's findings) is sent to the owner here.
 *
 * Anyone else writing to the bot is told at most now and then that it serves its owner only. The AppSecret stays in
 * the settings file: never shown, never logged.
 *
 * Settings (`qqBot`): { on, appId, secret, owner, tokenBase?, apiBase?, portalBase? } — the bases only to point a test
 * at a stand-in on this machine. (`conversation`, before 2026-12-04: the assistant's, now `assistant.conversation`.)
 */

/** A pairing code lasts 10 minutes. */
const PAIRING_FOR = 10 * 60_000;
/** Someone not the owner is told once in this. */
const STRANGER_EVERY = 6 * 60 * 60_000;

export class QQLink {
	/** @type {QQBot | null} */
	#bot = null;
	/** The bot's AppID and secret it was made with, to know when they change. */
	#made = '';
	#pairing = null;
	#strangers = new Map();
	#stopped = false;
	/** @type {QQLogin | null} 扫码登录 going on, or the last one (its outcome shown). */
	#login = null;
	/** The messages heard, taken one after another. */
	#hearing = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, assistant?: Assistant, notifier?: import('./notifier.mjs').Notifier,
	 *   conversations?: import('@blog/agents/agent-sessions.mjs').AgentSessions,
	 *   panel?: ReturnType<typeof import('../ai/panel-conversations.mjs').panelConversations>,
	 *   agentSettings?: import('../ai/agent-settings.mjs').AgentSettings, chatLibrary?: import('../ai/chat-library.mjs').ChatLibrary | null,
	 *   inbox?: import('./notice-inbox.mjs').NoticeInbox | null, asking?: Set<string>, localOnly?: boolean, fetch?: typeof fetch, WebSocket?: typeof WebSocket, now?: () => number,
	 *   backoff?: number[], pollEvery?: number }} options `assistant`: the one it is a channel of (none: one made of the
	 *   notifier, conversations… given)
	 */
	constructor({ settingsFile, assistant, notifier, conversations, panel, agentSettings, chatLibrary = null, inbox = null, asking, localOnly = false, fetch: fetchImpl = globalThis.fetch, WebSocket: Socket = globalThis.WebSocket, now = Date.now, backoff, pollEvery }) {
		this.settingsFile = settingsFile;
		this.assistant = assistant ?? new Assistant({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary, inbox, asking, now });
		this.ownAssistant = !assistant;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.Socket = Socket;
		this.now = now;
		this.backoff = backoff;
		this.pollEvery = pollEvery;
		this.owner = null;
		this.#channel = this.assistant.addChannel({
			name: 'qq',
			ready: () => Boolean(this.#bot && this.#bot.state === 'connected' && this.owner),
			send: (markdown) => this.#send(markdown),
		});
	}

	/** The Notifier's channel `qq` (assistant.mjs made it). */
	#channel;

	async #saved() {
		const saved = (await readSettings(this.settingsFile).catch(() => ({}))).qqBot ?? {};
		return {
			on: saved.on === true,
			appId: typeof saved.appId === 'string' ? saved.appId : '',
			secret: typeof saved.secret === 'string' ? saved.secret : '',
			owner: typeof saved.owner === 'string' && saved.owner ? saved.owner : null,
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
		if (this.ownAssistant) this.assistant.stop();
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

	/** The Notifier's channel: ready when connected and bound; a notice, made for the phone (assistant.mjs). */
	channel() {
		return this.#channel;
	}

	/** To the owner; QQ's plain refusal (4xx) marked `refused`: not sent, for sure (帮我留意 tries again later). */
	async #send(markdown) {
		if (!this.#bot || !this.owner) return;
		try {
			await this.#bot.send(this.owner, markdown);
		} catch (error) {
			if (error instanceof QQError && error.status >= 400 && error.status < 500 && error.status !== 408) error.refused = true;
			throw error;
		}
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

	/** A message to the bot: the owner's to the assistant (but binding again); anyone else's, about binding. */
	async #heard({ openid, content, id }) {
		try {
			this.#bot?.heard(openid, id);
			const command = commandOf(content);
			if (openid !== this.owner) return await this.#stranger(openid, command);
			if (command?.name === 'bind') return await this.#say(openid, t('已经绑定好了。'));
			await this.assistant.heard({ via: 'qq', text: content, reply: (markdown) => this.#say(openid, markdown) });
		} catch (error) {
			await this.#say(openid, t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) }));
		}
	}

	/** Not the owner: binding with the code shown in the settings; else told now and then whom the bot is for. */
	async #stranger(openid, command) {
		const pairing = this.#pairing;
		if (command?.name === 'bind') {
			if (!pairing || pairing.expires <= this.now() || pairing.code !== command.code) return this.#say(openid, t('绑定码不对或者过期了：在 RetainNote 的 设置 › 连接 › QQ、Telegram 和主动消息 里重新拿一个。'));
			this.#pairing = null;
			await this.#save({ owner: openid });
			this.owner = openid;
			return this.#say(openid, [t('绑定好了。RetainNote 有事会在这里告诉你，你也可以在这里和 AI 说话。'), '', helpText()].join('\n'));
		}
		const last = this.#strangers.get(openid) ?? 0;
		if (this.now() - last < STRANGER_EVERY) return;
		this.#strangers.set(openid, this.now());
		return this.#say(openid, this.owner ? t('这个机器人只为主人服务。') : t('还没有绑定：在 RetainNote 的 设置 › 连接 › QQ、Telegram 和主动消息 里拿绑定码，发「绑定 123456」。'));
	}
}
