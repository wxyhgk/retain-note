import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 主动告诉你: what the RetainNote tells the author of itself, where they are: a calculation over, the AI done or waiting
 * for them, a scheduled task that found something, the morning's 简报, what was found for them. At the Mac, the page
 * says it (its own notices and the Mac's); away from it (no sign of them in the RetainNote for a while), it goes to the
 * channels the author set up (QQ: qq-link.mjs; Telegram: telegram-link.mjs), each a `send(message)`.
 *
 * - Away: the page tells the server it is being used (`seen`, POST /presence, while it has the focus); none for
 *   `awayAfter` minutes, away. `always`: sent to the channels at the Mac too.
 * - Each kind can be turned off (设置 › 连接 › 主动告诉你); 免打扰 hours hold what is not urgent till they end.
 * - Sent once: a message with a `key` (job:<id>:<run>, automation:<task>:<run>…) is not sent again (kept on disk, the
 *   latest), so a restart, or the same thing noticed twice, says it once.
 *
 * - 消息: each one, whatever became of it (but a kind turned off, or one sent before), kept in the inbox the author
 *   reads in the RetainNote (notice-inbox.mjs); the page shows it as it comes. What the page says by itself at the Mac (a
 *   calculation over, the AI done or waiting) is kept there as read.
 *
 * Kinds: `job` (a calculation over), `ai-done`, `ai-waiting` (a question or a permission), `automation` (a scheduled
 * task's result worth telling), `brief` (每天简报), `found` (what was found for the author), `ai-message` (what an AI
 * wrote to the author itself: tell_author, ai-messages.mjs), `test`.
 */

/** @typedef {'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found' | 'ai-message' | 'test'} NoticeKind */

/**
 * @typedef {object} Notice
 * @property {NoticeKind} kind
 * @property {string} title one line
 * @property {string} [body] Markdown, short (a channel may cut it)
 * @property {string | null} [key] the same key is sent once
 * @property {string | null} [conversation] the AI panel's conversation it is about (a reply from the channel goes to it)
 * @property {string | null} [page] the page (an article's folder) it is about: opened from the inbox
 * @property {boolean} [urgent] said in 免打扰 hours too (the AI waiting on a permission the author set it to ask)
 * @property {boolean} [force] sent whatever the settings (away or not, the kind off, 免打扰): an answer to what the
 *   author asked from the channel itself (QQ), which they are waiting for there; still once per key
 * @property {boolean} [push] meant for the phone (帮我留意's findings: assistant.mjs `push`), taken by every channel
 * @property {string} [only] sent to this channel alone (a connection test from its settings: `qq`, `telegram`)
 * @property {boolean} [recorded] in the inbox already (one held for 免打扰, sent when they end)
 */

/** @typedef {{ name: string, ready(): boolean, accepts?(notice: Notice): boolean, send(notice: Notice): Promise<void> }} Channel */

export const KINDS = ['job', 'ai-done', 'ai-waiting', 'automation', 'brief', 'found', 'ai-message'];
/**
 * Kinds the page says by itself as they happen, to an author at the Mac (a calculation over: plugins/job; the AI done
 * or waiting: the AI panel's dot, its message, the Mac's notification): kept in the inbox as read then, so that one
 * thing is not called for twice, and the count is of what the author has not been told.
 */
const SAID_BY_THE_PAGE = new Set(['job', 'ai-done', 'ai-waiting']);
/** Minutes without a sign of the author before they are away. */
const AWAY_AFTER = 10;
/** Keys of what was sent, the latest kept. */
const SENT_MAX = 2000;

/** `HH:MM-HH:MM` (it may cross midnight) as minutes of the day; null when it is not one. */
export function quietWindow(text) {
	const found = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/u.exec(String(text ?? ''));
	if (!found) return null;
	const [from, to] = [Number(found[1]) * 60 + Number(found[2]), Number(found[3]) * 60 + Number(found[4])];
	if (from >= 24 * 60 || to >= 24 * 60 || from === to) return null;
	return { from, to };
}

/** Whether `now` is in the window, and when it ends (ms), if it is. */
export function inQuiet(window, now) {
	if (!window) return null;
	const date = new Date(now);
	const minute = date.getHours() * 60 + date.getMinutes();
	const inside = window.from < window.to ? minute >= window.from && minute < window.to : minute >= window.from || minute < window.to;
	if (!inside) return null;
	const end = new Date(now);
	end.setHours(Math.floor(window.to / 60), window.to % 60, 0, 0);
	if (end.getTime() <= now) end.setDate(end.getDate() + 1);
	return end.getTime();
}

export class Notifier {
	/** @type {Map<string, Channel>} */
	#channels = new Map();
	/** When the page last said the author was using it. */
	#lastSeen = 0;
	/** Held in 免打扰 hours, sent when they end. */
	#held = [];
	#holdTimer = null;
	/** Writes of what was sent, one after another. */
	#writing = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, sentFile?: string | null, inbox?: import('./notice-inbox.mjs').NoticeInbox | null, now?: () => number }} options
	 * `sentFile`: the keys sent (none: kept in memory only); `inbox`: where each is kept for the author to read in the
	 * RetainNote (none: not kept); `now`: for tests
	 */
	constructor({ settingsFile, sentFile = null, inbox = null, now = Date.now }) {
		this.settingsFile = settingsFile;
		this.sentFile = sentFile;
		this.inbox = inbox;
		this.now = now;
		this.#lastSeen = now();
	}

	/** A channel the notices go to (QQ…); one of the same name replaced. */
	addChannel(channel) {
		this.#channels.set(channel.name, channel);
	}

	/** The author is using the RetainNote (the page, with the focus). */
	seen() {
		this.#lastSeen = this.now();
	}

	/** Whether the author is away from the RetainNote now. */
	async away() {
		const { awayAfter } = await this.settings();
		return this.now() - this.#lastSeen >= awayAfter * 60_000;
	}

	/** What the author chose (设置 › 连接 › 主动告诉你), with the defaults. */
	async settings() {
		const saved = (await readSettings(this.settingsFile).catch(() => ({}))).notify ?? {};
		const kinds = Object.fromEntries(KINDS.map((kind) => [kind, saved.kinds?.[kind] !== false]));
		return { awayAfter: Number.isFinite(saved.awayAfter) && saved.awayAfter > 0 ? saved.awayAfter : AWAY_AFTER, always: saved.always === true, quiet: typeof saved.quiet === 'string' ? saved.quiet : '', kinds };
	}

	/** What the page shows: the settings, the channels and whether each is ready, whether the author is away. */
	async shown() {
		return { ...(await this.settings()), channels: [...this.#channels.values()].map((channel) => ({ name: channel.name, ready: channel.ready() })), away: await this.away() };
	}

	/**
	 * The settings changed: `awayAfter` (minutes), `always`, `quiet` ('' or HH:MM-HH:MM), `kinds` ({ job: false…}).
	 * `expectedKinds` guards an edit or undo against a concurrent change to those switches.
	 */
	async set(change = {}, { expectedKinds } = {}) {
		if (change.quiet !== undefined && change.quiet !== '' && !quietWindow(change.quiet)) throw Object.assign(new Error(t('免打扰要写成 22:00-08:00 这样')), { statusCode: 400 });
		if (change.awayAfter !== undefined && !(Number.isFinite(change.awayAfter) && change.awayAfter >= 1 && change.awayAfter <= 240)) throw Object.assign(new Error(t('离开多久算离开：1 到 240 分钟')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => {
			const was = settings.notify ?? {};
			const kinds = { ...(was.kinds ?? {}) };
			if (expectedKinds && KINDS.some((kind) => Object.hasOwn(expectedKinds, kind) && (kinds[kind] !== false) !== expectedKinds[kind])) {
				throw Object.assign(new Error(t('通知设置已被修改，请重新查看')), { statusCode: 409 });
			}
			for (const kind of KINDS) if (typeof change.kinds?.[kind] === 'boolean') kinds[kind] = change.kinds[kind];
			return {
				...settings,
				notify: {
					...was,
					...(change.awayAfter !== undefined ? { awayAfter: change.awayAfter } : {}),
					...(typeof change.always === 'boolean' ? { always: change.always } : {}),
					...(change.quiet !== undefined ? { quiet: change.quiet } : {}),
					kinds,
				},
			};
		});
		return this.shown();
	}

	/**
	 * A notice for the author: kept in the inbox (but a kind turned off, or one sent before); sent to the ready channels
	 * when they are away (or `always`), the kind on, not in 免打扰 hours (held till they end, unless `urgent`), and its
	 * key not sent before. Never throws. Every channel failing: `refused` when each said plainly it would not take it
	 * (the key free again, to try later), else `failed` (it may have got there).
	 * @param {Notice} notice
	 * @returns {Promise<'sent' | 'here' | 'off' | 'held' | 'again' | 'nowhere' | 'failed' | 'refused'>} what became of it
	 */
	async send(notice) {
		try {
			const settings = await this.settings();
			const asked = notice.kind === 'test' || notice.force === true;
			if (!asked && !settings.kinds[notice.kind]) return 'off';
			let outcome = 'sent';
			let channels = [];
			let until = null;
			if (!asked && !settings.always && !(await this.away())) outcome = 'here';
			else {
				channels = [...this.#channels.values()].filter((channel) => (!notice.only || channel.name === notice.only) && channel.ready() && (channel.accepts?.(notice) ?? true));
				until = notice.urgent || asked ? null : inQuiet(quietWindow(settings.quiet), this.now());
				if (!channels.length) outcome = 'nowhere';
				else if (notice.key && (await this.#sent()).includes(notice.key)) outcome = 'again';
				else if (until) outcome = 'held';
			}
			if (outcome !== 'again' && !notice.recorded) await this.#record(notice, outcome, outcome === 'sent' || outcome === 'held' ? channels.map((channel) => channel.name) : []);
			if (outcome === 'held') this.#hold(notice, until);
			if (outcome !== 'sent') return outcome;
			if (notice.key) await this.#mark(notice.key);
			const sent = await Promise.allSettled(channels.map((channel) => channel.send(notice).catch((error) => {
				console.warn(`[retainnote] ${channel.name}: ${error instanceof Error ? error.message : error}`);
				throw error;
			})));
			if (sent.some((each) => each.status === 'fulfilled')) return 'sent';
			if (sent.every((each) => each.status === 'rejected' && each.reason?.refused === true)) {
				if (notice.key) await this.#unmark(notice.key);
				return 'refused';
			}
			return 'failed';
		} catch (error) {
			console.warn(`[retainnote] notice: ${error instanceof Error ? error.message : error}`);
			return 'nowhere';
		}
	}

	/** Kept in the inbox, if there is one, with the channels it goes to; never in the way of sending it. */
	async #record(notice, outcome, channels) {
		if (!this.inbox) return;
		try {
			await this.inbox.add(notice, outcome, { read: outcome === 'here' && SAID_BY_THE_PAGE.has(notice.kind), channels });
		} catch (error) {
			console.warn(`[retainnote] inbox: ${error instanceof Error ? error.message : error}`);
		}
	}

	/** Held till `until`, then sent (as one, if several were held). */
	#hold(notice, until) {
		this.#held.push(notice);
		if (this.#holdTimer) return;
		this.#holdTimer = setTimeout(() => {
			this.#holdTimer = null;
			const held = this.#held.splice(0);
			// Each in the inbox already, as it came.
			if (held.length === 1) void this.send({ ...held[0], urgent: true, recorded: true });
			else if (held.length) void this.send({ kind: held[0].kind, title: t('免打扰时攒下的 {count} 件事', { count: held.length }), body: held.map((each) => `- ${each.title}`).join('\n'), urgent: true, recorded: true });
		}, Math.max(1000, until - this.now()));
		this.#holdTimer.unref?.();
	}

	async #sent() {
		if (!this.sentFile) return (this.memorySent ??= []);
		try {
			const kept = JSON.parse(await readFile(this.sentFile, 'utf8'));
			return Array.isArray(kept) ? kept : [];
		} catch {
			return [];
		}
	}

	async #mark(key) {
		if (!this.sentFile) {
			(this.memorySent ??= []).push(key);
			return;
		}
		const writing = this.#writing.then(async () => {
			const kept = [...(await this.#sent()), key].slice(-SENT_MAX);
			await mkdir(dirname(this.sentFile), { recursive: true });
			await atomicWriteText(this.sentFile, `${JSON.stringify(kept)}\n`);
		});
		this.#writing = writing.catch(() => {});
		await writing;
	}

	/** The key sent no more (it was refused): it may be sent again. */
	async #unmark(key) {
		if (!this.sentFile) {
			this.memorySent = (this.memorySent ?? []).filter((each) => each !== key);
			return;
		}
		const writing = this.#writing.then(async () => {
			const kept = (await this.#sent()).filter((each) => each !== key);
			await atomicWriteText(this.sentFile, `${JSON.stringify(kept)}\n`);
		});
		this.#writing = writing.catch(() => {});
		await writing;
	}

	stop() {
		if (this.#holdTimer) clearTimeout(this.#holdTimer);
	}
}
