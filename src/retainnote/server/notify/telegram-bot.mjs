import { t } from '@blog/i18n/index.mjs';
import { onThisMachine } from '../on-this-machine.mjs';
import { pieces, plainOf } from './assistant-messages.mjs';

/**
 * A Telegram bot (its Bot API, core.telegram.org/bots/api): how the RetainNote talks to the author on Telegram. The bot
 * is the author's own (made with @BotFather; its token in the RetainNote's settings file); spoken to over HTTPS only,
 * with the built-in `fetch`, every request `{api}/bot<token>/<method>` with a JSON body, every answer `{ ok, result }`
 * or `{ ok: false, error_code, description, parameters: { retry_after } }`.
 *
 * - getMe: the token checked, the bot's username (its link: t.me/<username>).
 * - getUpdates, long polling: asked with the offset after the last update seen and a timeout (25 s: the first time 0, to
 *   be connected at once); messages → `onMessage`. Failing: asked again after a wait that grows (never a tight loop);
 *   401 / 404 (the token wrong or revoked): stopped, said so; 409 (a webhook set, or another program polling the same
 *   bot): said so, tried again.
 * - sendMessage: plain text (no parse mode: nothing to escape), in pieces of at most 4096 characters; 429 waited for
 *   (`retry_after`) once.
 *
 * The token is a secret: never in a message, a log or what the page is given (an error's words have it taken out).
 * `apiBase`: api.telegram.org, or the author's own reverse proxy to it (https), or a stand-in on this machine (http
 * too) for the tests; `localOnly` (the browser tests' server): only addresses of this machine are spoken to.
 */

export const TELEGRAM_API = 'https://api.telegram.org';
/** How long a message may be (Telegram's limit, in UTF-16 units). */
export const TELEGRAM_MESSAGE_MAX = 4096;
/** Seconds a getUpdates waits for something to come. */
const POLL_TIMEOUT = 25;
/** Waits before asking again after a failure, growing; the last one kept. */
const BACKOFF = [1000, 2000, 5000, 10_000, 30_000, 60_000];
/** A 429's wait is respected up to this (seconds); longer, given up. */
const RETRY_AFTER_MAX = 60;

/** An error of the Bot API: its HTTP status (`error_code`), and how long to wait (429). */
export class TelegramError extends Error {
	constructor(message, { status = 0, retryAfter = 0, fatal = false } = {}) {
		super(message);
		this.name = 'TelegramError';
		this.status = status;
		this.retryAfter = retryAfter;
		/** Not to be tried again as it is (an address it may not speak to). */
		this.fatal = fatal;
	}
}

/**
 * `text` as the Bot API's base address, or null when it is none it may be: https (any host), or http only to this
 * machine (a stand-in, a proxy here); no path but the proxy's, no query, no user or password.
 */
export function telegramBase(text) {
	let url;
	try {
		url = new URL(String(text ?? '').trim());
	} catch {
		return null;
	}
	if (url.username || url.password || url.search || url.hash) return null;
	if (url.protocol !== 'https:' && !(url.protocol === 'http:' && onThisMachine(url.href))) return null;
	return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`;
}

/** Whether `token` looks like a bot's token (123456:ABC-def…). */
export const isToken = (token) => /^\d{3,20}:[A-Za-z0-9_-]{20,100}$/u.test(String(token ?? ''));

export class TelegramBot {
	#stopped = true;
	/** Stops what is asked of Telegram now (a long poll). */
	#abort = null;
	#offset = 0;
	#tries = 0;

	/**
	 * @param {{ token: string, apiBase?: string, localOnly?: boolean,
	 *   onMessage?: (message: Record<string, any>) => void, onState?: () => void, fetch?: typeof fetch,
	 *   backoff?: number[], pollTimeout?: number }} options
	 */
	constructor({ token, apiBase = TELEGRAM_API, localOnly = false, onMessage = () => {}, onState = () => {}, fetch: fetchImpl = globalThis.fetch, backoff = BACKOFF, pollTimeout = POLL_TIMEOUT }) {
		this.token = String(token);
		this.apiBase = apiBase.replace(/\/+$/u, '');
		this.localOnly = localOnly;
		this.onMessage = onMessage;
		this.onState = onState;
		this.fetch = fetchImpl;
		this.backoff = backoff;
		this.pollTimeout = pollTimeout;
		/** 'connecting' | 'connected' | 'error' | 'stopped' */
		this.state = 'stopped';
		/** Why it is not connected (for the page). */
		this.error = '';
		/** The bot's username (getMe). */
		this.username = '';
	}

	#set(state, error = '') {
		this.state = state;
		this.error = error;
		this.onState();
	}

	/** `text` with the token taken out. */
	#hidden(text) {
		return this.token ? String(text).split(this.token).join('…') : String(text);
	}

	/**
	 * A method of the Bot API; its `result`. Not answered, or answered `ok: false`: a TelegramError (its status, its
	 * retry_after), the token never in its words.
	 */
	async call(method, body = {}, { signal, timeout = 15_000 } = {}) {
		const address = `${this.apiBase}/bot${this.token}/${method}`;
		if (this.localOnly && !onThisMachine(this.apiBase)) throw new TelegramError(t('测试服务器只连本机的地址，不连 Telegram'), { fatal: true });
		if (!telegramBase(this.apiBase)) throw new TelegramError(t('Telegram 的地址要用 https（本机的可以用 http）'), { fatal: true });
		let response;
		try {
			const timed = AbortSignal.timeout(timeout);
			response = await this.fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: signal ? AbortSignal.any([signal, timed]) : timed });
		} catch (error) {
			signal?.throwIfAborted();
			const why = error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : String(error);
			throw new TelegramError(t('连不上 Telegram：{why}', { why: this.#hidden(why) }));
		}
		const answer = await response.json().catch(() => ({}));
		if (!response.ok || answer.ok !== true) {
			const status = Number(answer.error_code) || response.status;
			const why = this.#hidden(answer.description || `HTTP ${response.status}`);
			throw new TelegramError(t('Telegram 拒绝了：{why}', { why }), { status, retryAfter: Number(answer.parameters?.retry_after) || 0 });
		}
		return answer.result;
	}

	/** The token checked, the bot's username kept; then its messages asked for, and kept so, till `stop`. */
	start() {
		if (!this.#stopped) return;
		this.#stopped = false;
		this.#tries = 0;
		this.#abort = new AbortController();
		void this.#run(this.#abort.signal);
	}

	stop() {
		this.#stopped = true;
		this.#abort?.abort();
		this.#abort = null;
		this.#set('stopped');
	}

	async #run(signal) {
		this.#set('connecting');
		// getMe: the token, and the bot's name; asked again after a wait when Telegram cannot be reached.
		while (!this.#stopped && !signal.aborted) {
			try {
				const me = await this.call('getMe', {}, { signal });
				this.username = typeof me?.username === 'string' ? me.username : '';
				break;
			} catch (error) {
				if (signal.aborted) return;
				if (this.#fatal(error)) return;
				await this.#wait(error, signal);
			}
		}
		let first = true;
		while (!this.#stopped && !signal.aborted) {
			try {
				const timeout = first ? 0 : this.pollTimeout;
				const updates = await this.call('getUpdates', { offset: this.#offset, timeout, allowed_updates: ['message'] }, { signal, timeout: (timeout + 15) * 1000 });
				if (signal.aborted) return;
				first = false;
				this.#tries = 0;
				if (this.state !== 'connected') this.#set('connected');
				for (const update of Array.isArray(updates) ? updates : []) {
					if (Number.isInteger(update?.update_id)) this.#offset = Math.max(this.#offset, update.update_id + 1);
					if (update?.message) {
						try {
							this.onMessage(update.message);
						} catch (error) {
							console.warn(`[retainnote] telegram: ${error instanceof Error ? error.message : error}`);
						}
					}
				}
			} catch (error) {
				if (signal.aborted) return;
				if (this.#fatal(error)) return;
				await this.#wait(error, signal);
			}
		}
	}

	/** The token wrong (or revoked), or a test server pointed elsewhere: stopped, said so; the author must change it. */
	#fatal(error) {
		const status = error instanceof TelegramError ? error.status : 0;
		if (status !== 401 && status !== 404 && error?.fatal !== true) return false;
		this.#stopped = true;
		this.#set('error', status === 401 || status === 404 ? t('Telegram 不认这个 token：在 @BotFather 里复制机器人的 token 重新填') : error.message);
		return true;
	}

	/** Not connected: said why, asked again after a wait (a 409 said plainly). */
	async #wait(error, signal) {
		const status = error instanceof TelegramError ? error.status : 0;
		const why = status === 409
			? t('别的程序在用这个机器人（设了 webhook，或者另一处也在收它的消息）：同一个机器人只能接一处')
			: error instanceof Error ? error.message : String(error);
		this.#set('error', why);
		const wait = status === 429 && error.retryAfter ? Math.min(error.retryAfter, RETRY_AFTER_MAX) * 1000 : this.backoff[Math.min(this.#tries, this.backoff.length - 1)];
		this.#tries += 1;
		await sleep(wait, signal);
		if (!signal.aborted && !this.#stopped) this.#set('connecting');
	}

	/**
	 * `markdown` to the chat `chatId`, as plain text in pieces (each at most 4096). A 429 waited for once (its
	 * retry_after, up to a minute). Failing after a piece went: the error marked `partial`.
	 */
	async send(chatId, markdown) {
		const parts = pieces(plainOf(markdown), TELEGRAM_MESSAGE_MAX);
		let sent = 0;
		for (const text of parts) {
			const body = { chat_id: chatId, text, link_preview_options: { is_disabled: true } };
			try {
				try {
					await this.call('sendMessage', body);
				} catch (error) {
					if (!(error instanceof TelegramError) || error.status !== 429 || !error.retryAfter || error.retryAfter > RETRY_AFTER_MAX) throw error;
					await sleep(error.retryAfter * 1000);
					await this.call('sendMessage', body);
				}
			} catch (error) {
				if (sent > 0) error.partial = true;
				throw error;
			}
			sent += 1;
		}
		return sent;
	}
}

/** `ms` waited, or less if `signal` aborts. */
function sleep(ms, signal) {
	return new Promise((resolve) => {
		if (signal?.aborted) return resolve();
		const timer = setTimeout(done, ms);
		function done() {
			clearTimeout(timer);
			signal?.removeEventListener('abort', done);
			resolve();
		}
		signal?.addEventListener('abort', done, { once: true });
	});
}
