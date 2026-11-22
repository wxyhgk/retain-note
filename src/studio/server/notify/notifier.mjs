import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 主动告诉你: what the Studio tells the author of itself, where they are: a calculation over, the AI done or waiting
 * for them, a scheduled task that found something, the morning's 简报, what was found for them. At the Mac, the page
 * says it (its own notices and the Mac's); away from it (no sign of them in the Studio for a while), it goes to the
 * channels the author set up (QQ: qq-bot.mjs), each a `send(message)`.
 *
 * - Away: the page tells the server it is being used (`seen`, POST /presence, while it has the focus); none for
 *   `awayAfter` minutes, away. `always`: sent to the channels at the Mac too.
 * - Each kind can be turned off (设置 › 连接 › 主动告诉你); 免打扰 hours hold what is not urgent till they end.
 * - Sent once: a message with a `key` (job:<id>:<run>, automation:<task>:<run>…) is not sent again (kept on disk, the
 *   latest), so a restart, or the same thing noticed twice, says it once.
 *
 * Kinds: `job` (a calculation over), `ai-done`, `ai-waiting` (a question or a permission), `automation` (a scheduled
 * task's result worth telling), `brief` (每天简报), `found` (what was found for the author), `test`.
 */

/** @typedef {'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found' | 'test'} NoticeKind */

/**
 * @typedef {object} Notice
 * @property {NoticeKind} kind
 * @property {string} title one line
 * @property {string} [body] Markdown, short (a channel may cut it)
 * @property {string | null} [key] the same key is sent once
 * @property {string | null} [conversation] the AI panel's conversation it is about (a reply from the channel goes to it)
 * @property {boolean} [urgent] said in 免打扰 hours too (the AI waiting on a permission the author set it to ask)
 * @property {boolean} [force] sent whatever the settings (away or not, the kind off, 免打扰): an answer to what the
 *   author asked from the channel itself (QQ), which they are waiting for there; still once per key
 */

/** @typedef {{ name: string, ready(): boolean, send(notice: Notice): Promise<void> }} Channel */

export const KINDS = ['job', 'ai-done', 'ai-waiting', 'automation', 'brief', 'found'];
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
	 * @param {{ settingsFile: string, sentFile?: string | null, now?: () => number }} options `sentFile`: the keys sent
	 * (none: kept in memory only); `now`: for tests
	 */
	constructor({ settingsFile, sentFile = null, now = Date.now }) {
		this.settingsFile = settingsFile;
		this.sentFile = sentFile;
		this.now = now;
		this.#lastSeen = now();
	}

	/** A channel the notices go to (QQ…); one of the same name replaced. */
	addChannel(channel) {
		this.#channels.set(channel.name, channel);
	}

	/** The author is using the Studio (the page, with the focus). */
	seen() {
		this.#lastSeen = this.now();
	}

	/** Whether the author is away from the Studio now. */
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

	/** The settings changed: `awayAfter` (minutes), `always`, `quiet` ('' or HH:MM-HH:MM), `kinds` ({ job: false…}). */
	async set(change = {}) {
		if (change.quiet !== undefined && change.quiet !== '' && !quietWindow(change.quiet)) throw Object.assign(new Error(t('免打扰要写成 22:00-08:00 这样')), { statusCode: 400 });
		if (change.awayAfter !== undefined && !(Number.isFinite(change.awayAfter) && change.awayAfter >= 1 && change.awayAfter <= 240)) throw Object.assign(new Error(t('离开多久算离开：1 到 240 分钟')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => {
			const was = settings.notify ?? {};
			const kinds = { ...(was.kinds ?? {}) };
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
	 * A notice for the author: sent to the ready channels when they are away (or `always`), the kind on, not in 免打扰
	 * hours (held till they end, unless `urgent`), and its key not sent before. Never throws.
	 * @param {Notice} notice
	 * @returns {Promise<'sent' | 'here' | 'off' | 'held' | 'again' | 'nowhere'>} what became of it (for tests and logs)
	 */
	async send(notice) {
		try {
			const settings = await this.settings();
			const asked = notice.kind === 'test' || notice.force === true;
			if (!asked && !settings.kinds[notice.kind]) return 'off';
			if (!asked && !settings.always && !(await this.away())) return 'here';
			const channels = [...this.#channels.values()].filter((channel) => channel.ready());
			if (!channels.length) return 'nowhere';
			if (notice.key && (await this.#sent()).includes(notice.key)) return 'again';
			const until = notice.urgent || asked ? null : inQuiet(quietWindow(settings.quiet), this.now());
			if (until) {
				this.#hold(notice, until);
				return 'held';
			}
			if (notice.key) await this.#mark(notice.key);
			await Promise.all(channels.map((channel) => channel.send(notice).catch((error) => console.warn(`[studio] ${channel.name}: ${error instanceof Error ? error.message : error}`))));
			return 'sent';
		} catch (error) {
			console.warn(`[studio] notice: ${error instanceof Error ? error.message : error}`);
			return 'nowhere';
		}
	}

	/** Held till `until`, then sent (as one, if several were held). */
	#hold(notice, until) {
		this.#held.push(notice);
		if (this.#holdTimer) return;
		this.#holdTimer = setTimeout(() => {
			this.#holdTimer = null;
			const held = this.#held.splice(0);
			if (held.length === 1) void this.send({ ...held[0], urgent: true });
			else if (held.length) void this.send({ kind: held[0].kind, title: t('免打扰时攒下的 {count} 件事', { count: held.length }), body: held.map((each) => `- ${each.title}`).join('\n'), urgent: true });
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

	stop() {
		if (this.#holdTimer) clearTimeout(this.#holdTimer);
	}
}
