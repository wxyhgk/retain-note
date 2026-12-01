import { t } from '@blog/i18n/index.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

/**
 * QQ 机器人 (QQ's official bot platform, bot.q.qq.com): how the RetainNote talks to the author on their phone. The bot is
 * the author's own (its AppID and AppSecret, in the RetainNote's settings file); it hears one-to-one messages (C2C) by the
 * platform's WebSocket gateway and answers by its HTTP API.
 *
 * - Token: POST {token}/app/getAppAccessToken { appId, clientSecret } → { access_token, expires_in (seconds) }, kept
 *   and asked again a minute before it ends; each request says `Authorization: QQBot <token>`.
 * - Gateway: GET {api}/gateway → { url }; there, 10 Hello (heartbeat_interval) → 2 Identify (intents: C2C and group
 *   events) or 6 Resume (the session had before) → 0 READY / RESUMED; 1 Heartbeat with the last `s` each interval, 11
 *   its ack; 7 Reconnect, 9 Invalid Session. Gone: connected again after a wait that grows (never a tight loop).
 * - A message: C2C_MESSAGE_CREATE { author.user_openid, content, id, timestamp } → `onMessage`.
 * - Sent: POST {api}/v2/users/{openid}/messages, Markdown (msg_type 2) unless the bot may not (then text, msg_type 0,
 *   from then on); a reply to the author's last message while it can be one (msg_id + msg_seq: 4 within an hour),
 *   else a message of the bot's own (主动消息: refused when the author turned 允许主动发送 off, said so).
 *
 * `localOnly` (the browser tests' server): only addresses of this machine are spoken to (a stand-in QQ), never QQ's.
 */

export const QQ_TOKEN_BASE = 'https://bots.qq.com';
/** QQ's API: the one domain since 2026-08 (its changelog); the older one, which SDKs still use, if that cannot be reached. */
export const QQ_API_BASES = ['https://api.sgroup.qq.com', 'https://api.bot.qq.com'];
/** Local binary uploads over the C2C files endpoint. Larger files use a different API. */
export const QQ_DIRECT_FILE_LIMIT = 5_000_000;
/** GROUP_AND_C2C_EVENT: one-to-one and group messages. */
const INTENTS = 1 << 25;
/** Waits before connecting again, growing; the last one kept. */
const BACKOFF = [1000, 2000, 5000, 10_000, 30_000, 60_000];
/** A message of the author's may be replied to 4 times within 60 minutes: kept a little shorter. */
const REPLY_FOR = 55 * 60_000;
const REPLIES = 4;
/** Closed by the gateway for good: the bot's AppID or secret wrong, or the bot banned or offline. */
const FATAL_CLOSE = new Set([4004, 4010, 4011, 4012, 4013, 4014, 4914, 4915]);

/** An error of QQ's API, with its code. */
export class QQError extends Error {
	constructor(message, { status = 0, code = 0 } = {}) {
		super(message);
		this.name = 'QQError';
		this.status = status;
		this.code = code;
	}
}

/** QQ's error codes taken to mean the author turned off 允许主动发送 (not checked against QQ: its message is looked at too). */
const PROACTIVE_OFF = new Set([40034025, 40034028]);
const FILE_REPLY_EXPIRED = new Set([304103, 40034005, 40034128]);

/** Markdown as plain text (what text messages show): marks taken off, the words kept. */
export function plainOf(markdown) {
	return String(markdown ?? '')
		.replace(/```[^\n]*\n([\s\S]*?)```/gu, '$1')
		.replace(/\*\*(.+?)\*\*/gu, '$1')
		.replace(/__(.+?)__/gu, '$1')
		.replace(/`([^`\n]+)`/gu, '$1')
		.replace(/^#{1,6}\s+/gmu, '')
		.replace(/\[([^\]\n]+)\]\((?:[^)\n]+)\)/gu, '$1')
		.replace(/^>\s?/gmu, '')
		.trim();
}

export class QQBot {
	/** The token and when it ends. */
	#token = null;
	#tokenEnds = 0;
	#tokenAsked = null;
	/** The gateway: the socket, its session (to resume), the last seq, the heartbeat. */
	#socket = null;
	#sessionId = null;
	#seq = null;
	#beat = null;
	#acked = true;
	#retry = null;
	#tries = 0;
	#stopped = true;
	/** The API base that answered (QQ_API_BASES, or the settings' own). */
	#api = null;
	/** Text only from now on: the bot may not send Markdown. */
	#textOnly = false;
	/** The author's last message, to reply to: its id, when, replies used. */
	#last = null;

	/**
	 * @param {{ appId: string, secret: string, tokenBase?: string, apiBases?: string[], localOnly?: boolean,
	 *   onMessage?: (message: { openid: string, content: string, id: string, timestamp: string }) => void,
	 *   onState?: () => void, fetch?: typeof fetch, WebSocket?: typeof WebSocket, now?: () => number, backoff?: number[] }} options
	 */
	constructor({ appId, secret, tokenBase = QQ_TOKEN_BASE, apiBases = QQ_API_BASES, localOnly = false, onMessage = () => {}, onState = () => {}, fetch: fetchImpl = globalThis.fetch, WebSocket: Socket = globalThis.WebSocket, now = Date.now, backoff = BACKOFF }) {
		this.appId = String(appId);
		this.secret = String(secret);
		this.tokenBase = tokenBase.replace(/\/+$/u, '');
		this.apiBases = apiBases.map((base) => base.replace(/\/+$/u, ''));
		this.localOnly = localOnly;
		this.onMessage = onMessage;
		this.onState = onState;
		this.fetch = fetchImpl;
		this.Socket = Socket;
		this.now = now;
		this.backoff = backoff;
		/** 'connecting' | 'connected' | 'error' | 'stopped' */
		this.state = 'stopped';
		/** Why it is not connected (Chinese, for the page), or why the last send failed. */
		this.error = '';
	}

	#set(state, error = '') {
		this.state = state;
		this.error = error;
		this.onState();
	}

	/** Refused unless it is of this machine, on a test server. */
	#allowed(address) {
		if (this.localOnly && !onThisMachine(address)) throw new QQError(t('测试服务器只连本机的地址，不连 QQ'));
	}

	/** The bot's token, asked again a minute before it ends. */
	async token() {
		if (this.#token && this.now() < this.#tokenEnds - 60_000) return this.#token;
		this.#tokenAsked ??= this.#askToken().finally(() => (this.#tokenAsked = null));
		return this.#tokenAsked;
	}

	async #askToken() {
		const address = `${this.tokenBase}/app/getAppAccessToken`;
		this.#allowed(address);
		const response = await this.fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appId: this.appId, clientSecret: this.secret }), signal: AbortSignal.timeout(15_000) });
		const answer = await response.json().catch(() => ({}));
		if (!response.ok || typeof answer.access_token !== 'string') throw new QQError(t('QQ 不认这个 AppID 或 AppSecret（{why}）', { why: answer.message || `HTTP ${response.status}` }), { status: response.status, code: answer.code ?? 0 });
		this.#token = answer.access_token;
		this.#tokenEnds = this.now() + Math.max(60, Number(answer.expires_in) || 7200) * 1000;
		return this.#token;
	}

	/** A request to QQ's API: the first base that answers, kept. */
	async request(method, path, body, { signal, file = false, redirect = file ? 'error' : undefined } = {}) {
		const bases = this.#api ? [this.#api] : this.apiBases;
		let failed = null;
		for (const base of bases) {
			signal?.throwIfAborted();
			this.#allowed(base);
			let response;
			try {
				response = await this.fetch(`${base}${path}`, {
					method,
					headers: { Authorization: `QQBot ${await this.token()}`, 'X-Union-Appid': this.appId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
					...(body ? { body: JSON.stringify(body) } : {}),
					...(redirect ? { redirect } : {}),
					signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
				});
			} catch (error) {
				signal?.throwIfAborted();
				// Not reached (a domain gone, no network): the next base.
				if (error instanceof QQError) throw error;
				failed = new QQError(t('连不上 QQ：{why}', { why: error instanceof Error ? error.message : String(error) }));
				continue;
			}
			this.#api = base;
			const text = await response.text();
			let answer = {};
			try {
				answer = text ? JSON.parse(text) : {};
			} catch {
				// Below.
			}
			if (response.status === 401) this.#token = null;
			if (!response.ok || (typeof answer.code === 'number' && answer.code !== 0 && !answer.id && !answer.url)) {
				const code = answer.err_code ?? answer.code ?? 0;
				const off = PROACTIVE_OFF.has(code) || /主动|proactive/iu.test(answer.message ?? ''); // i18n-ignore
				throw new QQError(off ? t('QQ 不让机器人主动发消息：在手机 QQ 里打开和机器人的对话，在设置里打开「允许主动发送」（或者先给它发一句话）') : t('QQ 拒绝了：{why}', { why: answer.message || `HTTP ${response.status}` }), { status: response.status, code });
			}
			return answer;
		}
		throw failed ?? new QQError(t('连不上 QQ'));
	}

	/** Connected to the gateway, and kept so (connected again when it goes) till `stop`. */
	start() {
		if (!this.#stopped) return;
		this.#stopped = false;
		this.#tries = 0;
		void this.#connect();
	}

	stop() {
		this.#stopped = true;
		clearTimeout(this.#retry);
		this.#retry = null;
		this.#heartbeatStop();
		const socket = this.#socket;
		this.#socket = null;
		try {
			socket?.close(1000);
		} catch {
			// Gone already.
		}
		this.#set('stopped');
	}

	async #connect() {
		if (this.#stopped) return;
		this.#set('connecting');
		let url;
		try {
			url = (await this.request('GET', '/gateway')).url;
			if (typeof url !== 'string' || !url) throw new QQError(t('QQ 没有给出连接地址'));
			this.#allowed(url);
			// QQ's own (wss, a qq.com host), or a stand-in's on this machine: never sent the token anywhere else.
			if (!onThisMachine(url.replace(/^ws/u, 'http')) && !/^wss:\/\/([a-z0-9-]+\.)*qq\.com(:\d+)?\//iu.test(url)) throw new QQError(t('QQ 给的连接地址不对：{url}', { url }));
		} catch (error) {
			const fatal = error instanceof QQError && (error.status === 401 || /AppID|AppSecret|测试服务器/u.test(error.message));
			return this.#gone(error instanceof Error ? error.message : String(error), { fatal });
		}
		if (this.#stopped) return;
		let socket;
		try {
			socket = new this.Socket(url);
		} catch (error) {
			return this.#gone(t('连不上 QQ：{why}', { why: error instanceof Error ? error.message : String(error) }));
		}
		this.#socket = socket;
		socket.addEventListener('message', (event) => {
			if (this.#socket !== socket) return;
			let payload;
			try {
				payload = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8'));
			} catch {
				return;
			}
			void this.#heard(socket, payload).catch((error) => console.warn(`[retainnote] qq: ${error instanceof Error ? error.message : error}`));
		});
		socket.addEventListener('close', (event) => {
			if (this.#socket !== socket) return;
			this.#socket = null;
			this.#heartbeatStop();
			if (event.code === 4004 || event.code === 4013) this.#token = null;
			// 4006, 4007, 4009: the session cannot be resumed; identified anew.
			if ([4006, 4007, 4009].includes(event.code)) this.#sessionId = null;
			if (FATAL_CLOSE.has(event.code) && event.code !== 4004) return this.#gone(`${t('QQ 断开了连接（{code}）', { code: event.code })} ${event.reason ?? ''}`.trim(), { fatal: true });
			this.#gone(t('和 QQ 的连接断了，正在重连'));
		});
		socket.addEventListener('error', () => {
			// Followed by `close`.
		});
	}

	/** Not connected: tried again after a while, unless it is not to be (wrong secret: the author must change it). */
	#gone(why, { fatal = false } = {}) {
		this.#heartbeatStop();
		if (this.#stopped) return;
		if (fatal) {
			this.#stopped = true;
			return this.#set('error', why);
		}
		this.#set('error', why);
		const wait = this.backoff[Math.min(this.#tries, this.backoff.length - 1)];
		this.#tries += 1;
		clearTimeout(this.#retry);
		this.#retry = setTimeout(() => void this.#connect(), wait);
		this.#retry.unref?.();
	}

	#send(socket, payload) {
		try {
			socket.send(JSON.stringify(payload));
		} catch {
			// Closed meanwhile: `close` says so.
		}
	}

	async #heard(socket, { op, d, s, t: type }) {
		if (typeof s === 'number') this.#seq = s;
		if (op === 10) {
			this.#heartbeatStart(socket, Number(d?.heartbeat_interval) || 41_250);
			const token = `QQBot ${await this.token()}`;
			if (this.#sessionId) this.#send(socket, { op: 6, d: { token, session_id: this.#sessionId, seq: this.#seq ?? 0 } });
			else this.#send(socket, { op: 2, d: { token, intents: INTENTS, shard: [0, 1], properties: {} } });
		} else if (op === 11) {
			this.#acked = true;
		} else if (op === 7) {
			socket.close(4000);
		} else if (op === 9) {
			// Not to be resumed: identified anew.
			this.#sessionId = null;
			this.#seq = null;
			socket.close(4000);
		} else if (op === 0) {
			if (type === 'READY' || type === 'RESUMED') {
				if (type === 'READY') this.#sessionId = d?.session_id ?? null;
				this.#tries = 0;
				this.#set('connected');
			} else if (type === 'C2C_MESSAGE_CREATE') {
				const openid = d?.author?.user_openid;
				if (typeof openid !== 'string' || typeof d?.id !== 'string') return;
				this.onMessage({ openid, content: String(d.content ?? '').trim(), id: d.id, timestamp: String(d.timestamp ?? '') });
			}
		}
	}

	#heartbeatStart(socket, every) {
		this.#heartbeatStop();
		this.#acked = true;
		this.#beat = setInterval(() => {
			// No ack since the last one: the connection is dead though not closed.
			if (!this.#acked) return socket.close(4000);
			this.#acked = false;
			this.#send(socket, { op: 1, d: this.#seq });
		}, every);
		this.#beat.unref?.();
	}

	#heartbeatStop() {
		clearInterval(this.#beat);
		this.#beat = null;
	}

	/** The author wrote `id`: what is sent next replies to it while it can. */
	heard(openid, id) {
		this.#last = { openid, id, at: this.now(), used: 0 };
	}

	#replyTo(openid) {
		return this.#last?.openid === openid && this.now() - this.#last.at < REPLY_FOR && this.#last.used < REPLIES ? this.#last : null;
	}

	/**
	 * `markdown` sent to `openid`: as a reply to their last message while it can be one (refused: as a message of the
	 * bot's own), as Markdown unless the bot may not (refused, and text taken: text from then on).
	 */
	async send(openid, markdown) {
		const last = this.#replyTo(openid);
		const path = `/v2/users/${encodeURIComponent(openid)}/messages`;
		let failed = null;
		for (const reply of last ? [last, null] : [null]) {
			try {
				return await this.#post(path, markdown, reply);
			} catch (error) {
				failed = error;
				// Only what QQ refused is tried otherwise; not too many at once (429), not QQ unwell, not unreached.
				if (!refused(error)) break;
			}
		}
		this.error = failed instanceof Error ? failed.message : String(failed);
		this.onState();
		throw failed;
	}

	/** Upload local bytes and send the resulting QQ file card to the same private conversation. */
	async sendFile(openid, { name, bytes }, { signal, checkBinding = () => {} } = {}) {
		if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > QQ_DIRECT_FILE_LIMIT) throw new QQError(t('QQ 本地直传要求文件大于 0 字节且不超过 5 MB'));
		const target = `/v2/users/${encodeURIComponent(openid)}`;
		const options = { signal, file: true };
		checkBinding();
		const upload = await this.request('POST', `${target}/files`, {
			file_type: 4,
			file_name: name,
			file_data: bytes.toString('base64'),
			srv_send_msg: false,
		}, options);
		if (typeof upload.file_info !== 'string' || !upload.file_info) throw new QQError(t('QQ 没有返回可发送的文件信息'));
		const last = this.#replyTo(openid);
		const payload = { msg_type: 7, media: { file_info: upload.file_info } };
		checkBinding();
		let sent;
		try {
			sent = await this.request('POST', `${target}/messages`, last ? { ...payload, msg_id: last.id, msg_seq: ++last.used } : payload, options);
		} catch (error) {
			// An explicit expiry means nothing was sent. A network error can hide a successful delivery.
			if (!last || !(error instanceof QQError) || !FILE_REPLY_EXPIRED.has(error.code)) throw error;
			checkBinding();
			sent = await this.request('POST', `${target}/messages`, payload, options);
		}
		if (typeof sent.id !== 'string' || !sent.id) throw new QQError(t('QQ 没有确认文件送达，请在手机上查看'));
		return sent;
	}

	async #post(path, markdown, reply) {
		const as = () => (reply ? { msg_id: reply.id, msg_seq: ++reply.used } : {});
		if (!this.#textOnly) {
			try {
				return await this.request('POST', path, { msg_type: 2, markdown: { content: markdown }, ...as() });
			} catch (error) {
				if (!refused(error)) throw error;
				// Markdown is a permission a bot asks QQ for: refused, sent as text; that taken, text from now on.
				const sent = await this.request('POST', path, { msg_type: 0, content: plainOf(markdown), ...as() });
				this.#textOnly = true;
				return sent;
			}
		}
		return this.request('POST', path, { msg_type: 0, content: plainOf(markdown), ...as() });
	}
}

/** Whether QQ refused what was sent (4xx, not 429), so it may be sent another way. */
const refused = (error) => error instanceof QQError && error.status >= 400 && error.status < 500 && error.status !== 429 && error.status !== 401;
