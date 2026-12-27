import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { t } from '@blog/i18n/index.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { atomicWriteText } from './files/atomic-write.mjs';
import { refuse } from './refusal.mjs';

/**
 * What follows the author, not the device (其他设备访问: the Mac, an iPad, another browser all talk to this server): the
 * models starred in the AI panel (`favorites`), the left column as it was customized (`sidebarLayout`), 实时协同 on or off
 * (`liveCollab`), kept in the
 * settings file under `authorPrefs`; and the words written to each conversation and not sent (its draft), kept beside
 * the conversations (`chats/drafts.json`). Every device may change them (they are the author). Whoever follows (the
 * page, by /api/retainnote/events) is told of each change, with the device that made it (`from`), so that it can let
 * its own change pass.
 */

const SETTINGS_KEY = 'authorPrefs';
/** How large one preference may be (its JSON). */
const PREF_MAX = 64 * 1024;
const LIST_MAX = 200;
const NAME_MAX = 300;

const shortString = (value) => typeof value === 'string' && value.length <= NAME_MAX;

/** Each preference that follows the author, and what reads as one (anything else is refused). */
const PREFS = {
	/** The AI panel's starred models: `[{ agent, provider, value, name }]` (ai/panel/model-choice.ts). */
	favorites: (value) =>
		Array.isArray(value) &&
		value.length <= LIST_MAX &&
		value.every((entry) => entry && typeof entry === 'object' && shortString(entry.agent) && shortString(entry.value) && shortString(entry.name) && (entry.provider === undefined || entry.provider === null || shortString(entry.provider))),
	/** The left column's pinned functions, in order: `{ pinned: [key] }` (shell/sidebar-layout.ts). */
	sidebarLayout: (value) =>
		Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.pinned) && value.pinned.length <= LIST_MAX && value.pinned.every(shortString),
	/** 实时协同（试验）: pages open in several places edited together (server/collab/, wiring/live-collab.ts). */
	liveCollab: (value) => typeof value === 'boolean',
};

export const PREF_KEYS = Object.keys(PREFS);

/** At most this many conversations' drafts kept (the latest written). */
export const DRAFTS_MAX = 100;
/** How long one draft may be (characters), as the page keeps them (common/chat-drafts.ts). */
export const DRAFT_WORDS_MAX = 20_000;
/** How long a draft not touched is kept. */
export const DRAFT_AGE_MAX = 30 * 24 * 60 * 60 * 1000;
/** All the drafts' words together at most (characters): the oldest let go beyond. */
const DRAFTS_TOTAL_MAX = 400_000;

const conversationId = (id) => typeof id === 'string' && /^[\w.-]{1,200}$/u.test(id);
const fromOf = (from) => (typeof from === 'string' ? from.slice(0, 100) : '');

export class AuthorPrefs {
	#channel;

	/** @param {{ settingsFile: string, draftsFile?: string | null, now?: () => number }} options `draftsFile`: none, drafts kept in memory only */
	constructor({ settingsFile, draftsFile = null, now = Date.now }, channel = { listeners: new Set(), writing: Promise.resolve() }) {
		this.#channel = channel;
		this.settingsFile = settingsFile;
		this.draftsFile = draftsFile;
		this.now = now;
		/** @type {Record<string, { text: string, at: number }> | null} without a file */
		this.memory = draftsFile ? null : {};
	}

	/** Told of each change: `{ kind: 'pref', key, value, from }` or `{ kind: 'draft', id, text, at, from }`. Returns the function that stops. */
	subscribe(listener) {
		const { listeners } = this.#channel;
		listeners.add(listener);
		return () => listeners.delete(listener);
	}

	#tell(event) {
		for (const listener of this.#channel.listeners) {
			try {
				listener(event);
			} catch {
				// The listener's.
			}
		}
	}

	/** The preferences kept, by key; one never set is not there (a device then gives its own: the first run). */
	async shown() {
		const saved = (await readSettings(this.settingsFile))[SETTINGS_KEY];
		const shown = {};
		if (!saved || typeof saved !== 'object') return shown;
		for (const key of PREF_KEYS) {
			if (key in saved && PREFS[key](saved[key])) shown[key] = saved[key];
		}
		return shown;
	}

	/** `key` set to `value` (by the device `from`); refused when it is not one that follows the author, or does not read as it. */
	async set(key, value, { from } = {}) {
		if (!Object.hasOwn(PREFS, key)) throw refuse(404, t('没有这项偏好'));
		if (!PREFS[key](value) || JSON.stringify(value).length > PREF_MAX) throw refuse(400, t('偏好的值无效'));
		let changed = false;
		await updateSettings(this.settingsFile, (settings) => {
			const saved = settings[SETTINGS_KEY] && typeof settings[SETTINGS_KEY] === 'object' ? settings[SETTINGS_KEY] : {};
			if (key in saved && JSON.stringify(saved[key]) === JSON.stringify(value)) return settings;
			changed = true;
			return { ...settings, [SETTINGS_KEY]: { ...saved, [key]: value } };
		});
		if (changed) this.#tell({ kind: 'pref', key, value, from: fromOf(from) });
		return { key, value };
	}

	async #readDrafts() {
		if (this.memory) return this.memory;
		try {
			const kept = JSON.parse(await readFile(this.draftsFile, 'utf8'));
			const drafts = kept?.drafts;
			if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) return {};
			return Object.fromEntries(Object.entries(drafts).filter(([id, draft]) => conversationId(id) && typeof draft?.text === 'string' && Number.isFinite(draft?.at)));
		} catch {
			return {};
		}
	}

	/** Those not too old, the latest first, as many as are kept. */
	#bounded(drafts) {
		const now = this.now();
		let total = 0;
		const kept = Object.entries(drafts)
			.filter(([, draft]) => draft.text.trim() && now - draft.at <= DRAFT_AGE_MAX)
			.sort((one, other) => other[1].at - one[1].at)
			.slice(0, DRAFTS_MAX)
			.filter(([, draft]) => (total += draft.text.length) <= DRAFTS_TOTAL_MAX);
		return Object.fromEntries(kept);
	}

	/** Every conversation's draft: `{ [id]: { text, at } }`. */
	async drafts() {
		await this.#channel.writing;
		return this.#bounded(await this.#readDrafts());
	}

	/** What is written to the conversation `id` and not sent (by the device `from`); nothing: let go (sent, or cleared). */
	setDraft(id, text, { from } = {}) {
		if (!conversationId(id)) return Promise.reject(refuse(400, t('对话的 id 无效')));
		if (typeof text !== 'string' || text.length > DRAFT_WORDS_MAX) return Promise.reject(refuse(400, t('草稿太长或无效')));
		const done = this.#channel.writing.then(async () => {
			const drafts = await this.#readDrafts();
			const before = drafts[id]?.text ?? '';
			const words = text.trim() ? text : '';
			const at = this.now();
			const next = { ...drafts };
			if (words) next[id] = { text: words, at };
			else delete next[id];
			const kept = this.#bounded(next);
			if (this.memory) this.memory = kept;
			else {
				await mkdir(dirname(this.draftsFile), { recursive: true });
				await atomicWriteText(this.draftsFile, `${JSON.stringify({ drafts: kept })}\n`);
			}
			if (before !== words) this.#tell({ kind: 'draft', id, text: words, at, from: fromOf(from) });
			return { id, text: words, at };
		});
		this.#channel.writing = done.catch(() => {});
		return done;
	}
}
