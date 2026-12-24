import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 消息: every notice the RetainNote tells the author of (notifier.mjs), kept where the author reads them in the RetainNote
 * itself, whatever became of it (shown at the Mac, sent to QQ, held for 免打扰, no channel ready): a calculation over,
 * the AI done or waiting, a scheduled task's result, the morning's 简报, what was found, what an AI wrote to them
 * (`ai-message`). Not those of a kind the author turned off; not the same one twice (its `key`); the latest `max`.
 *
 * Kept beside the conversations (`chats/notices.json`: the author's, out of the public repository's git, as chats/
 * is); each one read or not, all read at once (全部已读). Whoever follows (the page, by /api/retainnote/events) is
 * told of each one added, and of what was read.
 */

/**
 * @typedef {object} InboxItem
 * @property {string} id
 * @property {string} kind the notice's kind (`job`, `ai-done`, `ai-waiting`, `automation`, `brief`, `found`, `ai-message`, `test`)
 * @property {string} title
 * @property {string} body Markdown, short
 * @property {number} at when it came
 * @property {boolean} read
 * @property {string} outcome what the notifier did with it: `sent` (to the phone), `here` (the author at the Mac), `held`, `nowhere`
 * @property {string[]} [channels] where it was sent (or is held for): `qq`, `telegram`; none in those of before
 *   2026-12-05 (all sent to QQ)
 * @property {string | null} key
 * @property {string | null} conversation the AI panel's conversation it is about
 * @property {string | null} page the page (an article's folder) it is about
 * @property {'undone' | 'unavailable'} [settingUndo]
 */

/** The latest kept. */
export const INBOX_MAX = 200;
/** How long a body is kept (a notice's is short; an AI's message may be longer). */
const BODY_MAX = 4000;

export class NoticeInbox {
	/** Writes one after another; what is read is what was last written. */
	#writing = Promise.resolve();
	/** @type {InboxItem[] | null} the newest first */
	#kept = null;
	#listeners = new Set();

	/** @param {{ file?: string | null, now?: () => number, max?: number }} options `file`: none, kept in memory only */
	constructor({ file = null, now = Date.now, max = INBOX_MAX } = {}) {
		this.file = file;
		this.now = now;
		this.max = max;
	}

	/** Told when an item is added, updated or read. Returns the function that stops it. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#tell(event) {
		for (const listener of this.#listeners) {
			try {
				listener(event);
			} catch {
				// The listener's.
			}
		}
	}

	async #read() {
		if (this.#kept) return this.#kept;
		if (!this.file) return (this.#kept = []);
		try {
			const kept = JSON.parse(await readFile(this.file, 'utf8'));
			this.#kept = Array.isArray(kept.items) ? kept.items.filter((item) => item && typeof item.id === 'string') : [];
		} catch {
			this.#kept = [];
		}
		return this.#kept;
	}

	/** `change` made to the items (a copy), written; resolves with what it returns. */
	async #change(change) {
		const done = this.#writing.then(async () => {
			const items = [...(await this.#read())];
			const result = change(items);
			const kept = items.slice(0, this.max);
			if (this.file) {
				await mkdir(dirname(this.file), { recursive: true });
				await atomicWriteText(this.file, `${JSON.stringify({ items: kept }, null, '\t')}\n`);
			}
			this.#kept = kept;
			return result;
		});
		this.#writing = done.catch(() => {});
		return done;
	}

	/**
	 * A notice kept (and followers told), as the notifier handled it (`outcome`); one with a key kept already is not
	 * kept again (null then). `read`: kept as read (said to the author already, by the page they are at); `channels`:
	 * where it is sent.
	 * @param {import('./notifier.mjs').Notice | { kind: 'settings-change' | 'follow-up', title: string, body: string, key: string, conversation?: string | null, page?: string | null }} notice
	 * @param {string} outcome
	 * @param {{ read?: boolean }} [options]
	 * @returns {Promise<InboxItem | null>}
	 */
	async add(notice, outcome, { read = false, channels = [] } = {}) {
		const item = {
			id: randomUUID(),
			kind: String(notice.kind),
			title: String(notice.title ?? '').trim(),
			body: String(notice.body ?? '').trim().slice(0, BODY_MAX),
			at: this.now(),
			read,
			outcome,
			key: notice.key ?? null,
			conversation: notice.conversation ?? null,
			page: notice.page ?? null,
			...(channels.length ? { channels: channels.map(String) } : {}),
		};
		const added = await this.#change((items) => {
			if (item.key && items.some((each) => each.key === item.key)) return null;
			items.unshift(item);
			return item;
		});
		if (added) this.#tell({ type: 'added', item: added, unread: await this.unread() });
		return added;
	}

	/** The items, the newest first, and how many are not read. */
	async list() {
		const items = await this.#read();
		return { items, unread: items.filter((item) => !item.read).length };
	}

	async unread() {
		return (await this.#read()).filter((item) => !item.read).length;
	}

	/** @param {string} id @param {'undone' | 'unavailable'} settingUndo */
	async markSettingUndo(id, settingUndo) {
		const item = await this.#change((items) => {
			const at = items.findIndex((item) => item.id === id && item.kind === 'settings-change');
			if (at < 0) return null;
			const before = items[at];
			if (before.settingUndo === 'undone') return before;
			const next = { ...before, settingUndo, read: true };
			items[at] = next;
			return next;
		});
		const unread = await this.unread();
		if (item) this.#tell({ type: 'updated', item, unread });
		return { item, unread };
	}

	/** Items read (`ids`; none: all of them, 全部已读). Resolves with how many are left unread. */
	async read(ids = null) {
		const wanted = Array.isArray(ids) ? new Set(ids.map(String)) : null;
		const done = await this.#change((items) => {
			const marked = [];
			items.forEach((item, at) => {
				if (item.read || (wanted && !wanted.has(item.id))) return;
				items[at] = { ...item, read: true };
				marked.push(item.id);
			});
			return marked;
		});
		const unread = await this.unread();
		if (done.length) this.#tell({ type: 'read', ids: done, unread });
		return { read: done, unread };
	}
}
