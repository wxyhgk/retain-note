import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { atomicWriteText, watchWrites } from '../files/atomic-write.mjs';

/**
 * 记忆: what the AIs remember from one conversation to the next, after Anthropic's "Components of agent memory"
 * (2026-11): a folder of Markdown files the agents write themselves (`.agents/memory/` at the notes' root, beside
 * blog/, out of git; preferencesFileOf's folder), what is not in the notes and cannot be read again from them: the
 * author's preferences (preferences.md, which 记住这条？ adds to), where a project is and what is next, rules tried and
 * found true (with how it is known), where things are.
 *
 * - Told (`told`): its index `MEMORY.md` and `preferences.md`, the top of the hierarchy, kept small, put before each
 *   conversation as the RetainNote's (retainnote-agents.mjs contextBlock): an agent need not think of reading them. The rest
 *   is read when wanted, as the index points to it.
 * - Written by the agents with their own tools, as they judge it worth it (told what it is for, not how: the article
 *   found fixed rules for what to write cost strong models much). What a turn wrote is shown after it (`turnOver`: a
 *   `remembered` item, 记下了), to be undone (`undo`): nothing is written behind the author's back.
 * - Shown and changed by the author (记忆 window: `files`, `read`, `write`, `remove`).
 *
 * The RetainNote's own writes (记住, 撤销, the window, 整理) are not the AI's: a turn going on meanwhile takes them as they
 * are (watchWrites), so they are not listed after it.
 *
 * Every change, whoever made it (the AI in a turn, 整理, 记住这条？, the author), kept with the text before and after it
 * (`history`, 改动记录: beside the conversations, out of git), to be undone from there (`revert`). An entry the author
 * sets aside (归档) goes to `.archived.md` in the folder (hidden: not listed, not told), whence it can be put back.
 * Turned off (设置 › AI › 记忆, `agentMemory.on`), the AIs are not told of it, and nothing they write is listed.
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
/** The most changes 改动记录 keeps, the latest. */
const HISTORY_MAX = 300;
/** Where entries set aside are kept (hidden: not a file of the memory the AIs see). */
export const ARCHIVE = '.archived.md';
/** The mark an entry set aside carries of where it was and when: `<!-- 归档自 projects/x.md 2026-11-22 -->`. */
const ARCHIVED_FROM = /\s*<!-- 归档自 (\S+) (\d{4}-\d{2}-\d{2}) -->\s*$/u;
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

/** Today as entries are dated (2026-11-22), in this machine's time. */
export const today = (now = Date.now()) => {
	const date = new Date(now);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export class AgentMemory {
	/** Each turn going on: the folder as it was when it began (its files' texts by path), by conversation. */
	#pending = new Map();
	/** Changes to 改动记录 made one after another. */
	#noting = Promise.resolve();

	/**
	 * @param {{ folder: string, settingsFile?: string | null, historyFile?: string | null, now?: () => number }} options
	 * `folder`: the memory's (dirname of preferencesFileOf); `settingsFile`: where it is turned on or off (none: on);
	 * `historyFile`: 改动记录 (none: not kept); `now`: for tests
	 */
	constructor({ folder, settingsFile = null, historyFile = null, now = Date.now }) {
		this.folder = resolve(folder);
		this.settingsFile = settingsFile;
		this.historyFile = historyFile;
		this.now = now;
		// The RetainNote's own writes into it, taken by the turns going on as they are: not the AI's.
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
	async write(path, text, { base, by = 'you', conversation = null } = {}) {
		const full = inside(this.folder, path);
		if (typeof text !== 'string') throw Object.assign(new Error(t('要写点什么')), { statusCode: 400 });
		const before = await readFile(full, 'utf8').catch(() => null);
		if (base !== undefined && before !== base) throw Object.assign(new Error(t('这个文件刚被改过，重新打开再改')), { statusCode: 409 });
		await mkdir(dirname(full), { recursive: true });
		await atomicWriteText(full, text);
		const rel = relative(this.folder, full).split(sep).join('/');
		await this.noted([{ path: rel, before, after: text }], { by, conversation });
		return { path: rel, text };
	}

	/** A file taken out (none there: nothing to do). */
	async remove(path, { by = 'you' } = {}) {
		const full = inside(this.folder, path);
		const before = await readFile(full, 'utf8').catch(() => null);
		await rm(full, { force: true });
		this.#own(full, null);
		if (before !== null) await this.noted([{ path: relative(this.folder, full).split(sep).join('/'), before, after: null }], { by });
		return { path };
	}

	/** Whether the AIs are told of it and what they write into it is listed (设置 › AI › 记忆). */
	async on() {
		if (!this.settingsFile) return true;
		const settings = await readSettings(this.settingsFile).catch(() => ({}));
		return settings.agentMemory?.on !== false;
	}

	/** Turned on or off. */
	async set(change) {
		if (typeof change?.on !== 'boolean') throw Object.assign(new Error(t('要说开还是关')), { statusCode: 400 });
		if (this.settingsFile) await updateSettings(this.settingsFile, (settings) => ({ ...settings, agentMemory: { ...(settings.agentMemory ?? {}), on: change.on } }));
		return { on: change.on };
	}

	/**
	 * One entry of a file (a line of it, as it is now) changed into `to` (a line; null: taken out). The line not there any
	 * more (changed meanwhile): refused (409).
	 */
	async entry(path, line, to) {
		const text = await this.read(path);
		const lines = (text ?? '').split('\n');
		const at = lines.findIndex((each) => each.trimEnd() === String(line ?? '').trimEnd());
		if (text === null || at < 0 || !String(line ?? '').trim()) throw Object.assign(new Error(t('这一条刚被改过，刷新再看')), { statusCode: 409 });
		if (to === null) lines.splice(at, 1);
		else if (typeof to === 'string' && to.trim() && !to.includes('\n')) lines[at] = to.trimEnd();
		else throw Object.assign(new Error(t('要写成一行')), { statusCode: 400 });
		return this.write(path, lines.join('\n'), { base: text });
	}

	/** An entry set aside (归档): out of its file, into the archive, marked with where it was and when. */
	async archive(path, line) {
		const text = String(line ?? '').trimEnd();
		await this.entry(path, text, null);
		const file = join(this.folder, ARCHIVE);
		const before = await readFile(file, 'utf8').catch(() => '');
		const after = `${before}${before && !before.endsWith('\n') ? '\n' : ''}${text} <!-- 归档自 ${path} ${today(this.now())} -->\n`; // i18n-ignore: a mark in the file
		await mkdir(this.folder, { recursive: true });
		await atomicWriteText(file, after);
		await this.noted([{ path: ARCHIVE, before: before || null, after }], { by: 'you' });
		return { path, line: text };
	}

	/** The entries set aside: each its line, the file it was in, the day. */
	async archived() {
		const text = await readFile(join(this.folder, ARCHIVE), 'utf8').catch(() => '');
		return text
			.split('\n')
			.filter((line) => line.trim())
			.map((raw) => {
				const found = ARCHIVED_FROM.exec(raw);
				return { raw, line: raw.replace(ARCHIVED_FROM, ''), from: found?.[1] ?? 'MEMORY.md', day: found?.[2] ?? '' };
			});
	}

	/** An entry set aside put back at the end of the file it was in (begun if there is none). */
	async restore(raw) {
		const file = join(this.folder, ARCHIVE);
		const before = await readFile(file, 'utf8').catch(() => '');
		const lines = before.split('\n');
		const at = lines.findIndex((each) => each.trimEnd() === String(raw ?? '').trimEnd());
		if (at < 0 || !String(raw ?? '').trim()) throw Object.assign(new Error(t('这一条已经不在归档里了')), { statusCode: 409 });
		const found = ARCHIVED_FROM.exec(lines[at]);
		const path = found?.[1] ?? 'MEMORY.md';
		const line = lines[at].replace(ARCHIVED_FROM, '');
		const was = await this.read(path);
		const text = was ?? '';
		await this.write(path, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`, { base: was });
		lines.splice(at, 1);
		const after = lines.join('\n');
		await atomicWriteText(file, after);
		await this.noted([{ path: ARCHIVE, before, after }], { by: 'you' });
		return { path, line };
	}

	/**
	 * Changes noted in 改动记录 (the latest kept): each file's text before and after (null: none), who made it (`ai`, a
	 * turn of `conversation`; `tidy`, 整理; `remember`, 记住这条？; `you`; `undo`, 撤销 of another).
	 * @param {Array<{ path: string, before: string | null, after: string | null }>} changes
	 * @param {{ by: string, conversation?: string | null, undoes?: string }} who
	 */
	async noted(changes, { by, conversation = null, undoes } = {}) {
		if (!this.historyFile || !changes.length) return;
		const at = this.now();
		const entries = changes
			.filter((change) => change.before !== change.after)
			.map((change) => {
				const large = (change.before?.length ?? 0) + (change.after?.length ?? 0) > KEPT_MAX;
				return { id: randomUUID(), at, by, ...(conversation ? { conversation } : {}), ...(undoes ? { undoes } : {}), path: change.path, ...lineChanges(change.before, change.after), ...(large ? { large: true, before: null, after: null } : { before: change.before, after: change.after }) };
			});
		if (!entries.length) return;
		const noting = this.#noting.then(async () => {
			const kept = await this.#history();
			await mkdir(dirname(this.historyFile), { recursive: true });
			await atomicWriteText(this.historyFile, `${JSON.stringify([...kept, ...entries].slice(-HISTORY_MAX), null, '\t')}\n`);
		});
		this.#noting = noting.catch(() => {});
		await noting;
	}

	async #history() {
		if (!this.historyFile) return [];
		try {
			const kept = JSON.parse(await readFile(this.historyFile, 'utf8'));
			return Array.isArray(kept) ? kept : [];
		} catch {
			return [];
		}
	}

	/**
	 * 改动记录, the latest first: each change, its lines added and taken out (not the whole texts), whether it can be
	 * undone now (the file still as it left it) and whether it was.
	 */
	async history() {
		const kept = await this.#history();
		const undone = new Set(kept.map((entry) => entry.undoes).filter(Boolean));
		const shown = [];
		for (const entry of kept.slice().reverse()) {
			const now = entry.large ? undefined : await readFile(join(this.folder, entry.path), 'utf8').catch(() => null);
			shown.push({ id: entry.id, at: entry.at, by: entry.by, conversation: entry.conversation ?? null, path: entry.path, added: entry.added.slice(0, SHOWN_LINES), removed: entry.removed.slice(0, SHOWN_LINES), undone: undone.has(entry.id), ...(entry.undoes ? { undoes: entry.undoes } : {}), canUndo: !entry.large && now === entry.after });
		}
		return shown;
	}

	/**
	 * A change of 改动记录 undone: its file put back as it was before it, if it is still as the change left it (else
	 * refused, 409, unless `force`: put back all the same, what came after lost).
	 */
	async revert(id, { force = false } = {}) {
		const entry = (await this.#history()).find((each) => each.id === id);
		if (!entry) throw Object.assign(new Error(t('没有这条改动')), { statusCode: 404 });
		if (entry.large) throw Object.assign(new Error(t('这个文件太大，没留改之前的样子，撤销不了')), { statusCode: 409 });
		const full = entry.path === ARCHIVE ? join(this.folder, ARCHIVE) : inside(this.folder, entry.path);
		const now = await readFile(full, 'utf8').catch(() => null);
		if (now !== entry.after && !force) throw Object.assign(new Error(t('{path} 在这之后又改过了', { path: entry.path })), { statusCode: 409 });
		if (entry.before === null) await rm(full, { force: true });
		else {
			await mkdir(dirname(full), { recursive: true });
			await atomicWriteText(full, entry.before);
		}
		this.#own(full, entry.before);
		await this.noted([{ path: entry.path, before: now, after: entry.before }], { by: 'undo', undoes: entry.id });
		return { id, path: entry.path };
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
	 * What a conversation is told of it (retainnote-agents.mjs contextBlock `memory`): the folder, from the agent's own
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
			if (!(await this.on())) return {};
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
			await this.noted(
				changes.filter((change) => !change.large),
				{ by: 'ai', conversation: session.id },
			).catch(() => {});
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
			if (change.before === null) await this.remove(change.path, { by: 'undo' });
			else await this.write(change.path, change.before, { by: 'undo' });
		}
		const undone = { ...item, undone: true, ...(kept.length ? { kept } : {}) };
		session.putItem(undone);
		return undone;
	}

	/** A file of the folder written (or taken out: null) by the RetainNote itself: each turn going on takes it as it is now. */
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
