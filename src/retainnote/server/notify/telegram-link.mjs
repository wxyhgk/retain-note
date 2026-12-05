import { randomInt } from 'node:crypto';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { isToken, TELEGRAM_API, telegramBase, TelegramBot, TelegramError } from './telegram-bot.mjs';
import { commandOf, helpText } from './assistant-messages.mjs';

/**
 * The RetainNote and its author on Telegram (设置 › 连接 › QQ、Telegram 和主动消息): the author's bot (telegram-bot.mjs,
 * made with @BotFather, its token typed in the settings) kept polling while it is on; the author bound as its owner by
 * a code from the settings (the link t.me/<bot>?start=<code> sends `/start <code>`; 「绑定 <code>」 too), in a private
 * chat only. It is one of the 助手's channels (assistant.mjs): what the owner writes goes there (`via: 'telegram'`),
 * and what it sends back (answers, what the AI waits on, a connection test, 帮我留意's findings) is sent here.
 *
 * Anyone else writing to the bot is told at most now and then that it serves its owner only; groups are not listened
 * to. The token stays in the settings file: never shown, never logged.
 *
 * Settings (`telegramBot`): { on, token, owner, apiBase? } — `owner` the bound chat's id; `apiBase` the Bot API's
 * address when not api.telegram.org (a reverse proxy the author runs, https; a stand-in on this machine for a test).
 */

/** A pairing code lasts 10 minutes. */
const PAIRING_FOR = 10 * 60_000;
/** Someone not the owner is told once in this. */
const STRANGER_EVERY = 6 * 60 * 60_000;
/** Where its settings are, as the bot tells someone. */
const WHERE = () => t('设置 › 连接 › QQ、Telegram 和主动消息');

export class TelegramLink {
	/** @type {TelegramBot | null} */
	#bot = null;
	/** The token and address it was made with, to know when they change. */
	#made = '';
	#pairing = null;
	#strangers = new Map();
	#stopped = false;
	/** Set up (a token kept) or on: listed on the 助手 page. */
	#listed = false;
	/** The messages heard, taken one after another. */
	#hearing = Promise.resolve();
	/** The Notifier's channel `telegram` (assistant.mjs made it). */
	#channel;

	/**
	 * @param {{ settingsFile: string, assistant: import('./assistant.mjs').Assistant, localOnly?: boolean,
	 *   fetch?: typeof fetch, now?: () => number, backoff?: number[], pollTimeout?: number }} options
	 */
	constructor({ settingsFile, assistant, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, backoff, pollTimeout }) {
		this.settingsFile = settingsFile;
		this.assistant = assistant;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.now = now;
		this.backoff = backoff;
		this.pollTimeout = pollTimeout;
		this.owner = null;
		this.#channel = assistant.addChannel({
			name: 'telegram',
			ready: () => Boolean(this.#bot && this.#bot.state === 'connected' && this.owner),
			listed: () => this.#listed,
			send: (markdown) => this.#send(markdown),
		});
	}

	async #saved() {
		const saved = (await readSettings(this.settingsFile).catch(() => ({}))).telegramBot ?? {};
		const owner = typeof saved.owner === 'string' || typeof saved.owner === 'number' ? String(saved.owner) : '';
		return {
			on: saved.on === true,
			token: typeof saved.token === 'string' ? saved.token : '',
			owner: owner || null,
			apiBase: typeof saved.apiBase === 'string' && saved.apiBase ? saved.apiBase : '',
		};
	}

	async #save(change) {
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, telegramBot: { ...(settings.telegramBot ?? {}), ...change } }));
	}

	/** Polling when it is on and has a token (again, with what changed); stopped when not. */
	async start() {
		this.#stopped = false;
		const saved = await this.#saved();
		this.owner = saved.owner;
		this.#listed = Boolean(saved.token) || saved.on;
		const apiBase = saved.apiBase || TELEGRAM_API;
		const made = JSON.stringify([saved.token, apiBase]);
		if (this.#bot && (!saved.on || made !== this.#made)) {
			this.#bot.stop();
			this.#bot = null;
		}
		if (this.#stopped || !saved.on || !saved.token || this.#bot) return;
		this.#made = made;
		this.#bot = new TelegramBot({ token: saved.token, apiBase, localOnly: this.localOnly, fetch: this.fetch, ...(this.backoff ? { backoff: this.backoff } : {}), ...(this.pollTimeout !== undefined ? { pollTimeout: this.pollTimeout } : {}), onMessage: (message) => this.#hear(message) });
		this.#bot.start();
	}

	stop() {
		this.#stopped = true;
		this.#bot?.stop();
		this.#bot = null;
	}

	/** What the page shows: on, whether a token is kept (never it), the bot's name, how it is connected, bound or not. */
	async shown() {
		const saved = await this.#saved();
		const bot = this.#bot;
		const state = !saved.token ? 'unset' : !saved.on ? 'off' : (bot?.state ?? 'stopped');
		const pairing = this.#pairing && this.#pairing.expires > this.now() ? this.#pairing : null;
		return { on: saved.on, tokenSet: Boolean(saved.token), username: bot?.username ?? '', state, error: bot?.error ?? '', owner: Boolean(saved.owner), pairing, apiBase: saved.apiBase };
	}

	/** The author's change: on or off, the token (blank: kept as it is), the API's address (blank: Telegram's own). */
	async set(change = {}) {
		const next = {};
		if (typeof change.on === 'boolean') next.on = change.on;
		if (typeof change.token === 'string' && change.token.trim()) {
			const token = change.token.trim();
			if (!isToken(token)) throw Object.assign(new Error(t('这不像 Telegram 机器人的 token：应该是「数字:一串字母」，在 @BotFather 里复制')), { statusCode: 400 });
			next.token = token;
		}
		if (typeof change.apiBase === 'string') {
			const text = change.apiBase.trim();
			const base = text ? telegramBase(text) : '';
			if (base === null) throw Object.assign(new Error(t('Telegram 的地址要用 https（本机的可以用 http）')), { statusCode: 400 });
			next.apiBase = base === TELEGRAM_API ? '' : base;
		}
		const saved = await this.#saved();
		// Another bot: its owner bound again (a chat with this bot begun with its code).
		if (next.token !== undefined && next.token !== saved.token) next.owner = null;
		// A token given the first time: on.
		if (next.token && !saved.token && next.on === undefined) next.on = true;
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

	/** The Notifier's channel: ready when polling and bound. */
	channel() {
		return this.#channel;
	}

	/**
	 * To the owner. Telegram's plain refusal (a 4xx but 408 and 429, nothing of it sent) marked `refused`: not sent, for
	 * sure (帮我留意 tries again later).
	 */
	async #send(markdown) {
		if (!this.#bot || !this.owner) return;
		try {
			await this.#bot.send(this.owner, markdown);
		} catch (error) {
			if (error instanceof TelegramError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429 && !error.partial) error.refused = true;
			throw error;
		}
	}

	async #say(chat, markdown) {
		try {
			await this.#bot?.send(chat, markdown);
		} catch (error) {
			console.warn(`[retainnote] telegram: ${error instanceof Error ? error.message : error}`);
		}
	}

	/** Messages to the bot, each taken in turn (in the order they came). */
	#hear(message) {
		this.#hearing = this.#hearing.then(() => this.#heard(message));
	}

	/**
	 * A message to the bot, in a private chat (groups not listened to): the owner's to the assistant (but binding again;
	 * not words: said it takes words); anyone else's, about binding.
	 */
	async #heard(message) {
		const chat = message?.chat;
		if (!chat || chat.type !== 'private' || chat.id === undefined) return;
		const id = String(chat.id);
		const text = typeof message.text === 'string' ? message.text : null;
		try {
			const command = text === null ? null : commandOf(text);
			if (id !== this.owner) return await this.#stranger(id, command);
			if (text === null) return await this.#say(id, t('现在只认文字：图片、语音、文件还收不了。'));
			if (command?.name === 'bind') return await this.#say(id, t('已经绑定好了。'));
			await this.assistant.heard({ via: 'telegram', text, reply: (markdown) => this.#say(id, markdown) });
		} catch (error) {
			await this.#say(id, t('没办成：{why}', { why: error instanceof Error ? error.message : String(error) }));
		}
	}

	/** Not the owner: binding with the code shown in the settings; else told now and then whom the bot is for. */
	async #stranger(id, command) {
		const pairing = this.#pairing;
		if (command?.name === 'bind') {
			if (!pairing || pairing.expires <= this.now() || pairing.code !== command.code) return this.#say(id, t('绑定码不对或者过期了：在 RetainNote 的 {where} 里重新拿一个。', { where: WHERE() }));
			this.#pairing = null;
			await this.#save({ owner: id });
			this.owner = id;
			this.#strangers.delete(id);
			return this.#say(id, [t('绑定好了。RetainNote 有事会在这里告诉你，你也可以在这里和 AI 说话。'), '', helpText('telegram')].join('\n'));
		}
		const last = this.#strangers.get(id) ?? -Infinity;
		if (this.now() - last < STRANGER_EVERY) return;
		this.#strangers.set(id, this.now());
		return this.#say(id, this.owner ? t('这个机器人只为主人服务。') : t('还没有绑定：在 RetainNote 的 {where} 里拿绑定码，点那里的链接，或者发「/start 123456」。', { where: WHERE() }));
	}
}
