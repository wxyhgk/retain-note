import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText, watchWrites } from '../files/atomic-write.mjs';

/**
 * 记忆: what the AIs remember from one conversation to the next, after Anthropic's "Components of agent memory"
 * (2026-11): a folder of Markdown files the agents write themselves (`.agents/memory/` at the notes' root, beside
 * blog/, out of git; preferencesFileOf's folder), what is not in the notes and cannot be read again from them: the
 * author's preferences (preferences.md, which 记住这条？ adds to), where a project is and what is next, rules tried and
 * found true (with how it is known), where things are.
 *
 * - Told (`told`): its index `MEMORY.md` and `preferences.md`, the top of the hierarchy, kept small, put before each
 *   conversation as the Studio's (studio-agents.mjs contextBlock): an agent need not think of reading them. The rest
 *   is read when wanted, as the index points to it.
 * - Written by the agents with their own tools, as they judge it worth it (told what it is for, not how: the article
 *   found fixed rules for what to write cost strong models much). What a turn wrote is shown after it (`turnOver`: a
 *   `remembered` item, 记下了), to be undone (`undo`): nothing is written behind the author's back.
 * - Shown and changed by the author (记忆 window: `files`, `read`, `write`, `remove`).
 *
 * The Studio's own writes (记住, 撤销, the window, 整理) are not the AI's: a turn going on meanwhile takes them as they
 * are (watchWrites), so they are not listed after it.
 */

/** The index: told each conversation. */
export const INDEX = 'MEMORY.md';
/** The author's preferences (记住这条？): told each conversation too. */
export const PREFERENCES = 'preferences.md';
/** The most told of the two, in lines and characters (the article: Claude Code loads 200 lines or 25 KB of its index). */
const TOLD_LINES = 200;
const TOLD_CHARS = 16_000;
/** A file larger than this is not read whole into a snapshot nor shown in the window (a memory is not a book). */
const FILE_MAX = 256 * 1024;
/** The most files listed or kept in a snapshot. */
const FILES_MAX = 300;
/** The most of a file's texts a 记下了 keeps (before and after, for 撤销): one larger is listed, not undone. */
const KEPT_MAX = 64 * 1024;
/** The most lines a 记下了 shows of a file added to or taken from. */
const SHOWN_LINES = 40;

/** A path inside the folder, written with / (relative to it): its full path, or an error for one outside it or not Markdown. */
function inside(folder, path) {
	const text = String(path ?? '').trim().replace(/\\/gu, '/');
	const full = resolve(folder, text);
	const rel = relative(folder, full);
	if (!text || !rel || rel.startsWith('..') || rel.split(sep).some((part) => part.startsWith('.')) || !/\.md$/iu.test(rel)) {
		throw Object.assign(new Error(t('记忆里没有这个文件')), { statusCode: 400 });
	}
	return full;
}

/** The lines of `text` that are something (not blank), each trimmed at its end. */
const linesOf = (text) => String(text ?? '').split('\n').map((line) => line.trimEnd()).filter((line) => line.trim());

/**
 * What changed between two texts of a file, as lines: those added and those taken out (each line counted as often as
 * it is there: one written twice and once taken out is one taken out).
 * @returns {{ added: string[], removed: string[] }}
 */
export function lineChanges(before, after) {
	const count = new Map();
	for (const line of linesOf(before)) count.set(line, (count.get(line) ?? 0) + 1);
	const added = [];
	for (const line of linesOf(after)) {
		const left = count.get(line) ?? 0;
		if (left > 0) count.set(line, left - 1);
		else added.push(line);
	}
	const removed = [];
	for (const line of linesOf(before)) {
		const left = count.get(line) ?? 0;
		if (left > 0) {
			removed.push(line);
			count.set(line, left - 1);
		}
	}
	return { added, removed };
}

/** The first `lines` lines and `chars` characters of `text`, and whether some was left out. */
function cut(text, lines, chars) {
	let kept = text.split('\n').slice(0, lines).join('\n');
	if (kept.length > chars) kept = kept.slice(0, chars);
	return { text: kept, cut: kept.length < text.trimEnd().length };
}

export class AgentMemory {
	/** Each turn going on: the folder as it was when it began (its files' texts by path), by conversation. */
	#pending = new Map();

	/**
	 * @param {{ folder: string }} options `folder`: the memory's (dirname of preferencesFileOf)
	 */
	constructor({ folder }) {
		this.folder = resolve(folder);
		// The Studio's own writes into it, taken by the turns going on as they are: not the AI's.
		this.stop = watchWrites((path, content) => this.#own(path, content));
	}

	/** Its files (Markdown, folders in it too, none hidden), each with its size and when it was last changed; the index first. */
	async files() {
		const found = [];
		const walk = async (folder) => {
			const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
			for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
				if (found.length >= FILES_MAX || entry.name.startsWith('.')) continue;
				const full = join(folder, entry.name);
				if (entry.isDirectory()) await walk(full);
				else if (entry.isFile() && /\.md$/iu.test(entry.name)) {
					const info = await stat(full).catch(() => null);
					if (info) found.push({ path: relative(this.folder, full).split(sep).join('/'), size: info.size, updated: info.mtime.toISOString() });
				}
			}
		};
		await walk(this.folder);
		const rank = (path) => (path === INDEX ? 0 : path === PREFERENCES ? 1 : 2);
		return found.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
	}

	/** A file's text (null: there is none). */
	async read(path) {
		const full = inside(this.folder, path);
		const info = await stat(full).catch(() => null);
		if (!info?.isFile()) return null;
		if (info.size > FILE_MAX) throw Object.assign(new Error(t('这个文件太大了，在别的编辑器里打开')), { statusCode: 413 });
		return readFile(full, 'utf8');
	}

	/**
	 * A file written (begun if there is none, its folder too). `base`: the text it was read as; another there now (an
	 * AI wrote it meanwhile), not written (409).
	 */
	async write(path, text, { base } = {}) {
		const full = inside(this.folder, path);
		if (typeof text !== 'string') throw Object.assign(new Error(t('要写点什么')), { statusCode: 400 });
		if (base !== undefined) {
			const now = await readFile(full, 'utf8').catch(() => null);
			if (now !== base) throw Object.assign(new Error(t('这个文件刚被改过，重新打开再改')), { statusCode: 409 });
		}
		await mkdir(dirname(full), { recursive: true });
		await atomicWriteText(full, text);
		return { path: relative(this.folder, full).split(sep).join('/'), text };
	}

	/** A file taken out (none there: nothing to do). */
	async remove(path) {
		const full = inside(this.folder, path);
		await rm(full, { force: true });
		this.#own(full, null);
		return { path };
	}

	/** Its files' texts, by path (those too large, and past the most, left out). */
	async snapshot() {
		const texts = new Map();
		for (const file of await this.files()) {
			if (file.size > FILE_MAX) continue;
			const text = await readFile(join(this.folder, file.path), 'utf8').catch(() => null);
			if (text !== null) texts.set(file.path, text);
		}
		return texts;
	}

	/**
	 * What a conversation is told of it (studio-agents.mjs contextBlock `memory`): the folder, from the agent's own
	 * (`cwd`), the conversation's id (for a memory to say where it was learnt), the index and the preferences as they
	 * are (cut when too long), and `key`, the same while they are (told again only when they change).
	 * @param {{ cwd: string, conversation?: string | null }} where
	 */
	async told({ cwd, conversation = null }) {
		const read = async (name) => (await readFile(join(this.folder, name), 'utf8').catch(() => '')).trim();
		const index = cut(await read(INDEX), TOLD_LINES, TOLD_CHARS);
		const preferences = cut(await read(PREFERENCES), TOLD_LINES, TOLD_CHARS);
		// From the agent's folder when near it (../.agents/memory), else whole.
		const near = relative(cwd, this.folder).split(sep).join('/') || '.';
		const folder = /^(?:\.\.\/){3}/u.test(`${near}/`) ? this.folder : near;
		const key = createHash('sha256').update(`${folder}\n${index.text}\n${preferences.text}`).digest('hex').slice(0, 16);
		return { folder, conversation, index: index.text, preferences: preferences.text, cut: index.cut || preferences.cut, key };
	}

	/**
	 * A turn of `session` begun (AgentSessions' `beforeTurn`): the folder kept as it is, to see what the turn writes;
	 * what the agent is told of it.
	 */
	async beforeTurn(session) {
		try {
			this.#pending.set(session.id, await this.snapshot());
			return { memory: await this.told({ cwd: session.cwd, conversation: session.id }) };
		} catch {
			return {};
		}
	}

	/**
	 * A turn of `session` over (AgentSessions' `turnOver`, however it ended): what it wrote into the folder, if anything,
	 * put after it (`remembered`: each file added to, changed or taken out, its text before and after, to be undone).
	 * Resolves with the item put (null: nothing written), for tests.
	 */
	async turnOver(session) {
		const before = this.#pending.get(session.id);
		this.#pending.delete(session.id);
		if (!before) return null;
		try {
			const after = await this.snapshot();
			const changes = [];
			for (const path of new Set([...before.keys(), ...after.keys()])) {
				const was = before.get(path) ?? null;
				const now = after.get(path) ?? null;
				if (was === now) continue;
				const { added, removed } = lineChanges(was, now);
				const shown = { path, added: added.slice(0, SHOWN_LINES), removed: removed.slice(0, SHOWN_LINES), more: Math.max(0, added.length + removed.length - 2 * SHOWN_LINES) };
				// Its texts kept with the conversation, for 撤销, while they are small (a memory is); else only listed.
				changes.push((was?.length ?? 0) + (now?.length ?? 0) > KEPT_MAX ? { ...shown, before: null, after: null, large: true } : { ...shown, before: was, after: now });
			}
			if (!changes.length) return null;
			// What it wrote, taken by the other turns going on as it is: theirs to list only what they write.
			for (const change of changes) this.#own(join(this.folder, change.path), change.after);
			const item = { kind: 'remembered', id: randomUUID(), changes };
			session.addItem(item, session.items.at(-1)?.id ?? null);
			return item;
		} catch {
			return null;
		}
	}

	/**
	 * 撤销 of a `remembered` item of `session`: each file put back as it was before the turn, if it is still as the turn
	 * left it; one changed since is left as it is and said (`kept`). The item then said to be undone.
	 */
	async undo(session, id) {
		const item = session.item(id);
		if (item?.kind !== 'remembered') throw Object.assign(new Error(t('没有这条记忆')), { statusCode: 404 });
		if (item.undone) return item;
		const kept = [];
		for (const change of item.changes) {
			if (change.large) {
				kept.push(change.path);
				continue;
			}
			const full = inside(this.folder, change.path);
			const now = await readFile(full, 'utf8').catch(() => null);
			if (now !== change.after) {
				kept.push(change.path);
				continue;
			}
			if (change.before === null) await this.remove(change.path);
			else await this.write(change.path, change.before);
		}
		const undone = { ...item, undone: true, ...(kept.length ? { kept } : {}) };
		session.putItem(undone);
		return undone;
	}

	/** A file of the folder written (or taken out: null) by the Studio itself: each turn going on takes it as it is now. */
	#own(full, content) {
		const rel = relative(this.folder, resolve(full));
		if (!rel || rel.startsWith('..')) return;
		const path = rel.split(sep).join('/');
		for (const texts of this.#pending.values()) {
			if (content === null) texts.delete(path);
			else texts.set(path, content);
		}
	}
}
