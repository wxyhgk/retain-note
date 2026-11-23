import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 对话的整理: how the AI panel's conversations are kept in order, beside them and apart from them (`chats/library.json`,
 * out of git, as chats/ is): folders (nested, pinned, archived), and for each conversation the folder it is in, whether
 * it is pinned or archived, and who put it there (`by`: the author, or the AI that files them, chat-filing.mjs, whose
 * filing can be undone: `was`, where it was before). A conversation's own record (ai/conversation.json) is not touched,
 * so the panel and its agents know nothing of this.
 *
 * Each conversation's 要点 (chat-digest.mjs) is kept here too, by conversation.
 */

/**
 * @typedef {object} Folder
 * @property {string} id
 * @property {string} name
 * @property {string | null} parent a folder's id, or null at the top
 * @property {boolean} [pinned]
 * @property {boolean} [archived]
 * @property {number} created
 * @property {number} [order] the author's order among its siblings (dragged); none: by name
 */

/**
 * @typedef {object} Placed
 * @property {string | null} [folder]
 * @property {boolean} [pinned]
 * @property {boolean} [archived]
 * @property {'you' | 'ai'} [by] who put it in its folder (or archived it)
 * @property {{ folder: string | null, archived: boolean } | null} [was] where it was before the AI moved it (撤销)
 * @property {number} [at] when it was placed
 * @property {Suggestion | null} [suggest] where the AI that files them would put it, waiting for the author (先问我)
 * @property {number} [tidied] when that AI last went over it (titled, filed or not): 现在整理 passes it by
 * @property {boolean} [declined] its suggestion said no to (不用): none offered for it again
 * @property {'qq'} [channel] the conversation words from the author's phone go to (QQ: notify/qq-link.mjs), marked so
 */

/**
 * @typedef {object} Suggestion
 * @property {string} [folder] a folder's id, there now
 * @property {{ name: string, parent: string | null }} [newFolder] or one to make (under `parent`; null: at the top)
 * @property {string} why the AI's reason, a sentence
 * @property {number} at
 */

/** The deepest folders may go (a folder at the top is 1). */
export const DEPTH_MAX = 4;
const NAME_MAX = 60;

const blank = () => ({ folders: [], chats: {}, digests: {} });

export class ChatLibrary {
	/** Writes one after another; what is read is what was last written. */
	#writing = Promise.resolve();
	/** @type {{ folders: Folder[], chats: Record<string, Placed>, digests: Record<string, unknown> } | null} */
	#kept = null;
	/** Told of each change (the page follows it: the sidebar listed anew). */
	#listeners = new Set();

	/**
	 * @param {{ file: string, now?: () => number }} options `file`: chats/library.json
	 */
	constructor({ file, now = Date.now }) {
		this.file = file;
		this.now = now;
	}

	/** Told of each change; returns the function that stops it. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** When the file was last written, as read (changed by another hand since: read again). */
	#readAt = -1;

	async #read() {
		const at = await stat(this.file).then((info) => info.mtimeMs, () => 0);
		if (this.#kept && at === this.#readAt) return this.#kept;
		this.#readAt = at;
		try {
			const kept = JSON.parse(await readFile(this.file, 'utf8'));
			this.#kept = { folders: Array.isArray(kept.folders) ? kept.folders : [], chats: kept.chats && typeof kept.chats === 'object' ? kept.chats : {}, digests: kept.digests && typeof kept.digests === 'object' ? kept.digests : {} };
		} catch {
			this.#kept = blank();
		}
		return this.#kept;
	}

	/** `change` made to what is kept (a copy, written whole), then told; resolves with what it returns. */
	async #change(change) {
		const done = this.#writing.then(async () => {
			const kept = structuredClone(await this.#read());
			const result = await change(kept);
			await mkdir(dirname(this.file), { recursive: true });
			await atomicWriteText(this.file, `${JSON.stringify(kept, null, '\t')}\n`);
			this.#kept = kept;
			this.#readAt = await stat(this.file).then((info) => info.mtimeMs, () => 0);
			return result;
		});
		this.#writing = done.catch(() => {});
		const result = await done;
		for (const listener of this.#listeners) {
			try {
				listener();
			} catch {
				// The listener's.
			}
		}
		return result;
	}

	/** All of it: the folders, and how each conversation is placed. */
	async shown() {
		const kept = await this.#read();
		return { folders: kept.folders, chats: kept.chats };
	}

	/** How a conversation is placed (none: not at all, in no folder). */
	async placed(id) {
		return (await this.#read()).chats[id] ?? {};
	}

	/** A folder's path of names, from the top (「课题 / HF 推导」). */
	async pathOf(folderId) {
		const { folders } = await this.#read();
		const names = [];
		for (let id = folderId, depth = 0; id && depth <= DEPTH_MAX; depth += 1) {
			const folder = folders.find((each) => each.id === id);
			if (!folder) break;
			names.unshift(folder.name);
			id = folder.parent;
		}
		return names.join(' / ');
	}

	/** A folder made, under `parent` (null: at the top). */
	async addFolder({ name, parent = null }) {
		const clean = String(name ?? '').trim().slice(0, NAME_MAX);
		if (!clean) throw Object.assign(new Error(t('文件夹要有个名字')), { statusCode: 400 });
		return this.#change((kept) => {
			if (parent && depthOf(kept.folders, parent) >= DEPTH_MAX) throw Object.assign(new Error(t('文件夹最多套 {depth} 层', { depth: DEPTH_MAX })), { statusCode: 400 });
			if (parent && !kept.folders.some((each) => each.id === parent)) throw Object.assign(new Error(t('没有这个文件夹')), { statusCode: 404 });
			const folder = { id: `f-${randomUUID().slice(0, 8)}`, name: clean, parent, created: this.now() };
			kept.folders.push(folder);
			return folder;
		});
	}

	/**
	 * A folder changed: renamed, moved under another (`parent`; not under itself or one inside it), pinned, archived,
	 * placed among its siblings (`order`).
	 */
	async changeFolder(id, change = {}) {
		return this.#change((kept) => {
			const folder = kept.folders.find((each) => each.id === id);
			if (!folder) throw Object.assign(new Error(t('没有这个文件夹')), { statusCode: 404 });
			if (change.name !== undefined) {
				const clean = String(change.name ?? '').trim().slice(0, NAME_MAX);
				if (!clean) throw Object.assign(new Error(t('文件夹要有个名字')), { statusCode: 400 });
				folder.name = clean;
			}
			if (change.parent !== undefined) {
				const parent = change.parent || null;
				if (parent && (parent === id || insideOf(kept.folders, parent, id))) throw Object.assign(new Error(t('不能放进它自己里面')), { statusCode: 400 });
				if (parent && !kept.folders.some((each) => each.id === parent)) throw Object.assign(new Error(t('没有这个文件夹')), { statusCode: 404 });
				if (parent && depthOf(kept.folders, parent) + heightOf(kept.folders, id) > DEPTH_MAX) throw Object.assign(new Error(t('文件夹最多套 {depth} 层', { depth: DEPTH_MAX })), { statusCode: 400 });
				folder.parent = parent;
			}
			for (const key of ['pinned', 'archived']) if (typeof change[key] === 'boolean') folder[key] = change[key];
			if (Number.isFinite(change.order)) folder.order = change.order;
			return folder;
		});
	}

	/** A folder taken out: what was in it (conversations, folders) goes up to where it was. */
	async removeFolder(id) {
		return this.#change((kept) => {
			const folder = kept.folders.find((each) => each.id === id);
			if (!folder) throw Object.assign(new Error(t('没有这个文件夹')), { statusCode: 404 });
			kept.folders = kept.folders.filter((each) => each.id !== id);
			for (const each of kept.folders) if (each.parent === id) each.parent = folder.parent;
			for (const placed of Object.values(kept.chats)) if (placed.folder === id) placed.folder = folder.parent;
			return { id };
		});
	}

	/**
	 * Conversations placed: into a folder (`folder`: an id, or null for none), pinned, archived. `by`: the author
	 * (`you`), or the AI that files them (`ai`: where it was kept, to undo; never over what the author placed, unless
	 * `force`). Resolves with the ids placed.
	 * @param {string[]} ids
	 * @param {{ folder?: string | null, pinned?: boolean, archived?: boolean }} change
	 */
	async place(ids, change, { by = 'you', force = false } = {}) {
		if (!Array.isArray(ids) || !ids.length) throw Object.assign(new Error(t('要选对话')), { statusCode: 400 });
		return this.#change((kept) => {
			if (change.folder && !kept.folders.some((each) => each.id === change.folder)) throw Object.assign(new Error(t('没有这个文件夹')), { statusCode: 404 });
			const done = [];
			for (const id of ids) {
				const placed = kept.chats[id] ?? {};
				// The AI does not undo what the author chose.
				if (by === 'ai' && placed.by === 'you' && !force && (change.folder !== undefined || change.archived !== undefined)) continue;
				const moves = change.folder !== undefined || change.archived !== undefined;
				const next = { ...placed };
				if (change.folder !== undefined) next.folder = change.folder || null;
				if (typeof change.pinned === 'boolean') next.pinned = change.pinned;
				if (typeof change.archived === 'boolean') next.archived = change.archived;
				if (moves) {
					// Placed: what was suggested for it no longer waits.
					delete next.suggest;
					next.by = by;
					next.at = this.now();
					next.was = by === 'ai' ? { folder: placed.folder ?? null, archived: placed.archived === true } : null;
				}
				kept.chats[id] = next;
				done.push(id);
			}
			return done;
		});
	}

	/** What the AI did to a conversation's place undone (撤销): back where it was, and the author's from now on. */
	async undoAi(id) {
		return this.#change((kept) => {
			const placed = kept.chats[id];
			if (!placed || placed.by !== 'ai' || !placed.was) throw Object.assign(new Error(t('这个对话不是 AI 放的')), { statusCode: 409 });
			kept.chats[id] = { ...placed, folder: placed.was.folder, archived: placed.was.archived, by: 'you', was: null, at: this.now() };
			return kept.chats[id];
		});
	}

	/**
	 * What the AI that files them noted of a conversation, beside its place (`suggest`, `tidied`, `declined`; null:
	 * taken out), or the channel it is the conversation of (`channel`: QQ's); its place itself is changed only by place().
	 */
	async note(id, fields) {
		return this.#change((kept) => {
			const next = { ...(kept.chats[id] ?? {}) };
			for (const [key, value] of Object.entries(fields)) {
				if (!['suggest', 'tidied', 'declined', 'channel'].includes(key)) continue;
				if (value === null || value === undefined) delete next[key];
				else next[key] = value;
			}
			kept.chats[id] = next;
			return next;
		});
	}

	/** A conversation deleted: its place and 要点 forgotten. */
	async forget(id) {
		const kept = await this.#read();
		if (!kept.chats[id] && !kept.digests[id]) return;
		await this.#change((next) => {
			delete next.chats[id];
			delete next.digests[id];
		});
	}

	/** A conversation's 要点 (chat-digest.mjs), as it was kept; null: none yet. */
	async digest(id) {
		return (await this.#read()).digests[id] ?? null;
	}

	/** A conversation's 要点 kept (null: forgotten). */
	async setDigest(id, digest) {
		return this.#change((kept) => {
			if (digest === null) delete kept.digests[id];
			else kept.digests[id] = digest;
			return digest;
		});
	}
}

/** How deep a folder is (one at the top: 1). */
function depthOf(folders, id) {
	let depth = 0;
	for (let at = id; at && depth <= DEPTH_MAX + 1; depth += 1) at = folders.find((each) => each.id === at)?.parent ?? null;
	return depth;
}

/** How many levels a folder and those inside it take (one with none inside: 1). */
function heightOf(folders, id, seen = 0) {
	if (seen > DEPTH_MAX + 1) return seen;
	const children = folders.filter((each) => each.parent === id);
	return 1 + Math.max(0, ...children.map((child) => heightOf(folders, child.id, seen + 1)));
}

/** Whether `id` is inside `ancestor` (at any depth). */
function insideOf(folders, id, ancestor) {
	for (let at = folders.find((each) => each.id === id)?.parent ?? null, depth = 0; at && depth <= DEPTH_MAX + 1; depth += 1) {
		if (at === ancestor) return true;
		at = folders.find((each) => each.id === at)?.parent ?? null;
	}
	return false;
}

/** Where the library is kept for a `chats/` folder. */
export const libraryFileOf = (chatsRoot) => join(chatsRoot, 'library.json');
