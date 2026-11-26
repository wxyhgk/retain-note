import { createDecipheriv, randomBytes } from 'node:crypto';

import { t } from '@blog/i18n/index.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

/**
 * 扫码登录: a QQ bot made (or chosen) by scanning a code with phone QQ, no developer account, no AppID or AppSecret
 * copied by hand. QQ's open platform serves it to tools like this one (the same flow as Tencent's OpenClaw plugin and
 * Hermes Agent's QQ onboarding, MIT, read for how it goes; no code taken):
 *
 * 1. a key (AES-256, random) sent to POST {portal}/lite/create_bind_task { key } → { retcode: 0, data: { task_id } };
 * 2. the code shown is the address https://q.qq.com/qqbot/openclaw/connect.html?task_id=…&source=…&_wv=2;
 * 3. POST {portal}/lite/poll_bind_result { task_id } every 2 seconds → data.status: 1 waiting, 2 done (bot_appid,
 *    bot_encrypt_secret, user_openid: who scanned), 3 expired (a new task, a new code; 3 at most);
 * 4. bot_encrypt_secret is base64 of IV (12 bytes) + AES-256-GCM ciphertext + tag (16), under the key of 1.
 *
 * Who scanned is the bot's owner at once (no code to send it). `Accept: application/json`: without it QQ answers a
 * script that checks for a browser.
 */

export const QQ_PORTAL = 'https://q.qq.com';
/** What the scanning page is told the tool is (a free label; QQ shows 「第三方机器人」 for one it does not know). */
const SOURCE = 'retainnote';
const POLL_EVERY = 2000;
/** Given up after this, or after this many new codes. */
const LOGIN_FOR = 10 * 60_000;
const NEW_CODES = 3;

/** The secret QQ sends back, opened with the key it was given. */
export function openSecret(sealed, key) {
	const raw = Buffer.from(sealed, 'base64');
	const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), raw.subarray(0, 12));
	decipher.setAuthTag(raw.subarray(raw.length - 16));
	return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString('utf8');
}

/**
 * One login by a code: `shown()` for the page (the code's address to draw, waiting / done / expired / error), `stop()`;
 * once scanned, `done({ appId, secret, owner })`.
 */
export class QQLogin {
	#timer = null;
	#key = '';
	#task = '';
	#codes = 0;
	#began = 0;

	/**
	 * @param {{ portal?: string, localOnly?: boolean, fetch?: typeof fetch, now?: () => number, pollEvery?: number,
	 *   done: (bot: { appId: string, secret: string, owner: string | null }) => Promise<void> }} options
	 */
	constructor({ portal = QQ_PORTAL, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, pollEvery = POLL_EVERY, done }) {
		this.portal = portal.replace(/\/+$/u, '');
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.now = now;
		this.pollEvery = pollEvery;
		this.done = done;
		/** 'starting' | 'waiting' | 'done' | 'expired' | 'error' | 'stopped' */
		this.state = 'starting';
		this.code = '';
		this.error = '';
	}

	shown() {
		return { state: this.state, code: this.code, error: this.error };
	}

	async #post(path, body) {
		const address = `${this.portal}${path}`;
		if (this.localOnly && !onThisMachine(address)) throw new Error(t('测试服务器只连本机的地址，不连 QQ'));
		const response = await this.fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'RetainNote' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
		const answer = await response.json().catch(() => null);
		if (!response.ok || !answer || answer.retcode !== 0) throw new Error(t('QQ 没有给出登录码（{why}）', { why: answer?.msg || `HTTP ${response.status}` }));
		return answer.data ?? {};
	}

	/** A code to scan (a new one when it expired). */
	async start() {
		this.#began ||= this.now();
		try {
			this.#key = randomBytes(32).toString('base64');
			const { task_id: task } = await this.#post('/lite/create_bind_task', { key: this.#key });
			if (typeof task !== 'string' || !task) throw new Error(t('QQ 没有给出登录码'));
			if (this.state === 'stopped') return;
			this.#task = task;
			this.#codes += 1;
			this.code = `${QQ_PORTAL}/qqbot/openclaw/connect.html?task_id=${encodeURIComponent(task)}&source=${SOURCE}&_wv=2`;
			this.state = 'waiting';
			this.#next();
		} catch (error) {
			this.state = 'error';
			this.error = error instanceof Error ? error.message : String(error);
		}
	}

	stop() {
		if (this.state === 'waiting' || this.state === 'starting') this.state = 'stopped';
		clearTimeout(this.#timer);
	}

	#next() {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.#poll(), this.pollEvery);
		this.#timer.unref?.();
	}

	async #poll() {
		if (this.state !== 'waiting') return;
		if (this.now() - this.#began > LOGIN_FOR) {
			this.state = 'expired';
			return;
		}
		let found;
		try {
			found = await this.#post('/lite/poll_bind_result', { task_id: this.#task });
		} catch {
			// Not answered this time: asked again.
			return this.#next();
		}
		if (this.state !== 'waiting') return;
		if (found.status === 2) {
			try {
				const bot = { appId: String(found.bot_appid ?? ''), secret: openSecret(String(found.bot_encrypt_secret ?? ''), this.#key), owner: typeof found.user_openid === 'string' && found.user_openid ? found.user_openid : null };
				if (!bot.appId || !bot.secret) throw new Error(t('QQ 没有给出机器人'));
				await this.done(bot);
				this.state = 'done';
				this.code = '';
			} catch (error) {
				this.state = 'error';
				this.error = t('扫码登录没成功：{why}', { why: error instanceof Error ? error.message : String(error) });
			}
			return;
		}
		if (found.status === 3) {
			if (this.#codes >= NEW_CODES) {
				this.state = 'expired';
				return;
			}
			return this.start();
		}
		this.#next();
	}
}
