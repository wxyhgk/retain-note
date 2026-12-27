import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { CODEX_SCAN_MAX_FILES, createSessionImporters, scanCodexSessionsResult } from './session-importers.mjs';
import { t } from '@blog/i18n/index.mjs';
import { persistentConversationRecord } from './conversation-record.ts';
import { parseConversationItems, parseImportedSession } from './conversation-validation.ts';

/**
 * 导入其他 AI 的对话: the sessions Claude Code, Codex, pi and OpenCode kept on this machine (session-importers.mjs reads
 * them), listed, and those picked kept as conversations of chats/ (ChatStore), as if had in the panel: what the author
 * and the AI said, the tools it called as steps.
 *
 * Each one imported has an id of its own made from where it came from (importedChatId): imported again, it is the same
 * one, not another. One of an agent the panel has (pi, Claude Code, Codex) is linked to its session there
 * (`acpSessionId`, run in the folder it was had in): spoken to, its agent loads that session and goes on with it as it
 * does with one of the panel's (agent-sessions.mjs #loadAgain); if it cannot, it is told the gist (handoff.mjs). One
 * of OpenCode's goes on with the host's agent for it, told the gist.
 */

/** How much of what a tool gave back is kept with its step: the end of it (the panel shows the end too). */
const OUTPUT_KEPT = 10_000;

/**
 * Where each agent keeps its sessions, for `home` (the user's): each agent's own setting first (CLAUDE_CONFIG_DIR,
 * CODEX_HOME, PI_CODING_AGENT_DIR, XDG_DATA_HOME), unless `home` is a test's (none of them then).
 * @returns {{ claude: string, codex: string, pi: string, opencode: string }}
 */
export function sessionRoots({ home = homedir(), env = process.env, own = true } = {}) {
	const setting = (name) => (own && env[name] ? env[name] : null);
	return {
		claude: join(setting('CLAUDE_CONFIG_DIR') ?? join(home, '.claude'), 'projects'),
		codex: join(setting('CODEX_HOME') ?? join(home, '.codex'), 'sessions'),
		pi: join(setting('PI_CODING_AGENT_DIR') ?? join(home, '.pi', 'agent'), 'sessions'),
		opencode: join(setting('XDG_DATA_HOME') ?? join(home, '.local', 'share'), 'opencode'),
	};
}

/** The files, as the importers read them (session-importers.mjs ImportFs): missing is usual, said as null or []. */
export const nodeImportFs = {
	async readText(path) {
		try {
			return await readFile(path, 'utf8');
		} catch {
			return null;
		}
	},
	async listDir(path) {
		try {
			return await readdir(path);
		} catch {
			return [];
		}
	},
	async readEnds(path, headLen, tailLen) {
		let file;
		try {
			file = await open(path, 'r');
			const { size, mtimeMs } = await file.stat();
			const read = async (position, length) => {
				const buffer = Buffer.alloc(Math.max(0, length));
				const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
				return buffer.subarray(0, bytesRead).toString('utf8');
			};
			// Whole lines only: the head up to its last line break, the tail from its first.
			let head = await read(0, Math.min(headLen, size));
			if (head.length && size > headLen) head = head.slice(0, head.lastIndexOf('\n') + 1);
			let tail = size > headLen ? await read(Math.max(0, size - tailLen), Math.min(tailLen, size)) : '';
			if (tail && size > tailLen) tail = tail.slice(tail.indexOf('\n') + 1);
			return { head, tail, totalBytes: size, mtimeMs };
		} catch {
			return null;
		} finally {
			await file?.close();
		}
	},
	async readRange(path, offset, length) {
		let file;
		try {
			file = await open(path, 'r');
			const buffer = Buffer.alloc(length);
			const { bytesRead } = await file.read(buffer, 0, length, offset);
			return buffer.subarray(0, bytesRead).toString('utf8');
		} catch {
			return null;
		} finally {
			await file?.close();
		}
	},
};

/**
 * SQLite read only (OpenCode's), with node:sqlite; each database opened once while it is used (`close` at the end). One
 * that will not open as it is (written to at that moment, its WAL not to be read so) is read from a copy.
 */
export function nodeImportDb() {
	const opened = new Map();
	const copies = [];
	async function database(path) {
		if (opened.has(path)) return opened.get(path);
		const made = (async () => {
			if (!(await stat(path).catch(() => null))?.isFile()) return null;
			const { DatabaseSync } = await import('node:sqlite');
			try {
				const db = new DatabaseSync(path, { readOnly: true });
				db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').all();
				return db;
			} catch {
				const folder = await mkdtemp(join(tmpdir(), 'retainnote-import-'));
				copies.push(folder);
				const copy = join(folder, 'copy.db');
				await copyFile(path, copy);
				await copyFile(`${path}-wal`, `${copy}-wal`).catch(() => {});
				return new DatabaseSync(copy, { readOnly: true });
			}
		})().catch(() => null);
		opened.set(path, made);
		return made;
	}
	return {
		async query(path, sql, params = []) {
			const db = await database(path);
			if (!db) return null;
			try {
				const statement = db.prepare(sql);
				const columns = statement.columns().map((column) => column.name);
				// As arrays: two columns of one name would be one in an object.
				if (typeof statement.setReturnArrays === 'function') {
					statement.setReturnArrays(true);
					return { columns, rows: statement.all(...params) };
				}
				return { columns, rows: statement.all(...params).map((row) => columns.map((name) => row[name] ?? null)) };
			} catch {
				return null;
			}
		},
		async close() {
			for (const made of opened.values()) (await made)?.close();
			opened.clear();
			await Promise.all(copies.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
		},
	};
}

/**
 * The sessions found under `roots`, the latest first, one of each (OpenCode's in both its folders and its database:
 * the latest); `truncated`, the sources not all listed (Codex: its latest CODEX_SCAN_MAX_FILES).
 */
export async function scanSessions({ roots, fs = nodeImportFs, db }) {
	const importers = createSessionImporters(fs, roots, db);
	const truncated = {};
	const results = await Promise.all(
		importers.map(async (importer) => {
			try {
				if (importer.source !== 'codex') return await importer.scan();
				const result = await scanCodexSessionsResult(fs, roots.codex);
				if (result.truncated) truncated.codex = CODEX_SCAN_MAX_FILES;
				return result.sessions;
			} catch {
				return [];
			}
		}),
	);
	const seen = new Map();
	for (const session of results.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
		const key = `${session.source}:${session.externalId}`;
		if (!seen.has(key)) seen.set(key, session);
	}
	return { sessions: [...seen.values()], truncated };
}

/** The number an imported conversation's id ends with: of where it came from only, so it is the same each time. */
const numberOf = (source, externalId) => String(Number.parseInt(createHash('sha1').update(`${source}:${externalId}`).digest('hex').slice(0, 12), 16) % 100_000_000).padStart(8, '0');

/**
 * The id a session imported is kept by: a conversation's (chat-YYYYMMDD-HHMMSS, when it began, in UTC) and a number of
 * where it came from (numberOf), the same each time it is imported. (A conversation begun in the panel has none, or a
 * short one: two begun in the same second.)
 */
export function importedChatId(source, externalId, createdAt) {
	const date = new Date(createdAt);
	const at = Number.isNaN(date.getTime()) ? new Date(0) : date;
	const stamp = at.toISOString().replace(/[-:]/gu, '').replace('T', '-').slice(0, 15);
	return `chat-${stamp}-${numberOf(source, externalId)}`;
}

/** The conversations of `records` imported, by the number of where they came from: found though when it began is read otherwise now. */
const importedOf = (records) =>
	new Map(
		records.flatMap((record) => {
			const number = /-(\d{8})$/u.exec(record.id)?.[1];
			return number ? [[number, record]] : [];
		}),
	);

/** What a tool call was, said: what it ran, read, looked for; its name else. */
function toolDetail(args) {
	if (!args || typeof args !== 'object') return typeof args === 'string' ? args : '';
	const command = args.command ?? args.cmd;
	if (Array.isArray(command)) return command.join(' ');
	for (const value of [command, args.file_path, args.path, args.filePath, args.pattern, args.query, args.url, args.description]) if (typeof value === 'string' && value.trim()) return value;
	return '';
}

/** What kind of step a tool is, by its name (as the panel draws one: execute, read, edit, search, fetch…). */
export function toolKindOf(name) {
	const said = String(name ?? '').toLowerCase();
	if (/fetch|web|http|browse|download/u.test(said)) return 'fetch';
	if (/bash|shell|exec|command|terminal|run/u.test(said)) return 'execute';
	if (/grep|glob|search|find|^ls$|list/u.test(said)) return 'search';
	if (/edit|write|patch|create|replace|insert/u.test(said)) return 'edit';
	if (/read|view|cat|open/u.test(said)) return 'read';
	if (/delete|remove|^rm$/u.test(said)) return 'delete';
	if (/move|rename/u.test(said)) return 'move';
	return 'other';
}

/**
 * A session read (ImportedUiMessage[]) as the items of a conversation (@blog/agent-protocol's ConversationItem): what
 * the author said, the AI's answers, each tool it called as a step (done or failed, what it was given, the end of
 * what it gave back).
 */
export function chatItemsOf(messages) {
	const items = [];
	for (const message of messages) {
		const text = String(message.content ?? '');
		if (message.role === 'user') {
			if (text.trim()) items.push({ kind: 'user', id: randomUUID(), text: text.trim(), context: { article: null, selection: null, mentions: [] } });
		} else if (message.role === 'assistant') {
			if (text.trim()) items.push({ kind: 'message', id: randomUUID(), text: text.trim() });
		} else if (message.role === 'tool') {
			const args = message.toolArgs ?? null;
			const name = message.toolName || 'tool';
			const detail = toolDetail(args).replace(/\s+/gu, ' ').trim();
			const kind = toolKindOf(name);
			const path = args && typeof args === 'object' ? [args.file_path, args.path, args.filePath].find((value) => typeof value === 'string' && value) : null;
			items.push({
				kind: 'tool',
				id: randomUUID(),
				// A command is shown as itself (tool-words.ts); another step by its tool and what it was given.
				title: (kind === 'execute' && detail ? detail : detail ? `${name} ${detail}` : name).slice(0, 300),
				toolKind: kind,
				status: message.isError ? 'failed' : 'completed',
				content: [],
				locations: path ? [{ path }] : [],
				rawInput: args,
				output: text.length > OUTPUT_KEPT ? `…${text.slice(-OUTPUT_KEPT)}` : text,
				exitCode: null,
			});
		}
	}
	return items;
}

/**
 * 导入其他 AI 的对话, kept in `store` (a ChatStore).
 *
 * - `roots`: where to look (sessionRoots);
 * - `agents`: for each source, the agent of the host's that goes on with it (`{ id, name }`), and whether it is that
 *   agent's own session (`own`: it can load it); none: not imported;
 * - `cwd`: where one goes on when the folder it was had in is not there any more;
 * - `leftOut(summary)`: sessions not to list (the host's own, made for something else than a conversation).
 */
export class SessionImport {
	// Run imports in order so each request sees the records saved by the previous one.
	#importing = Promise.resolve();

	/**
	 * @param {{ store: import('./chat-store.mjs').ChatStore, roots: ReturnType<typeof sessionRoots>, agents: Record<string, { id: string, name: string, own?: boolean }>, cwd: string, leftOut?: (summary: import('./session-importers.mjs').ExternalSessionSummary) => boolean, fs?: any, db?: () => any }} options
	 */
	constructor({ store, roots, agents, cwd, leftOut = () => false, fs = nodeImportFs, db = nodeImportDb }) {
		this.store = store;
		this.roots = roots;
		this.agents = agents;
		this.cwd = cwd;
		this.leftOut = leftOut;
		this.fs = fs;
		this.db = db;
		/** The sessions listed last, by `source:externalId`: those picked from them imported without looking again. */
		this.found = new Map();
	}

	/**
	 * The sessions found, the latest first, each with the conversation it was imported as (`imported`); those that are
	 * the store's own conversations' sessions (had in the panel) not listed.
	 */
	async list() {
		const db = this.db();
		try {
			const { sessions, truncated } = await scanSessions({ roots: this.roots, fs: this.fs, db });
			const records = await this.store.heads();
			const imported = importedOf(records);
			const own = new Set(records.filter((record) => record.acpSessionId).map((record) => record.acpSessionId));
			this.found = new Map(sessions.map((session) => [`${session.source}:${session.externalId}`, session]));
			const listed = [];
			for (const session of sessions) {
				if (!this.agents[session.source] || this.leftOut(session)) continue;
				const before = imported.get(numberOf(session.source, session.externalId));
				if (!before && own.has(session.externalId)) continue;
				const { filePath: _path, ...shown } = session;
				const hasPage = before && await this.store.hasPage(before.id).catch(() => false);
				listed.push({ ...shown, imported: hasPage ? before.id : null });
			}
			return { sessions: listed, truncated };
		} finally {
			await db?.close?.();
		}
	}

	/**
	 * Those picked (`{ source, externalId }` each) kept as conversations, with missing pages of earlier imports completed.
	 * Resolves with the conversations (`{ id, title, imported }`: imported or completed now, or imported before)
	 * and those that could not be (`{ key, why }`); none could: refused with why.
	 */
	async import(picked) {
		if (!Array.isArray(picked) || !picked.length) throw Object.assign(new Error(t('要选几个对话')), { statusCode: 400 });
		const keys = picked.map((entry) => `${entry?.source}:${entry?.externalId}`);
		const importing = this.#importing.then(() => this.#import(keys));
		this.#importing = importing.then(() => {}, () => {});
		return importing;
	}

	async #import(keys) {
		if (keys.some((key) => !this.found.has(key))) await this.list();
		const db = this.db();
		try {
			const importers = createSessionImporters(this.fs, this.roots, db);
			const imported = importedOf(await this.store.heads());
			const done = [];
			const failed = [];
			for (const key of keys) {
				try {
					done.push(await this.#importOne(key, importers, imported));
				} catch (error) {
					failed.push({ key, why: error instanceof Error ? error.message : String(error), statusCode: error?.statusCode ?? 500 });
				}
			}
			if (!done.length) throw Object.assign(new Error(failed[0].why), { statusCode: failed[0].statusCode });
			return { conversations: done, failed: failed.map(({ key, why }) => ({ key, why })) };
		} finally {
			await db?.close?.();
		}
	}

	async #importOne(key, importers, imported) {
		const summary = this.found.get(key);
		if (!summary) throw Object.assign(new Error(t('没有找到这个对话：{key}', { key })), { statusCode: 404 });
		const agent = this.agents[summary.source];
		if (!agent) throw Object.assign(new Error(t('不能导入这种对话：{key}', { key })), { statusCode: 400 });
		const number = numberOf(summary.source, summary.externalId);
		const before = imported.get(number);
		if (before) {
			// Known by its head till now: what was said in it is read for the page.
			const kept = await this.store.read(before.id);
			const completed = await this.store.rewrite(kept, kept.items, { onlyIfMissing: true });
			return { id: kept.id, title: kept.title, imported: completed };
		}
		const importer = importers.filter((each) => each.source === summary.source).find((each) => each.owns?.(summary) ?? true);
		let converted;
		try {
			converted = parseImportedSession(await importer.convert(summary));
		} catch (error) {
			throw Object.assign(new Error(t('「{title}」的会话记录格式不正确', { title: summary.title })), { statusCode: 422, cause: error });
		}
		const { session, messages } = converted;
		let items;
		try {
			items = parseConversationItems(chatItemsOf(messages));
		} catch (error) {
			throw Object.assign(new Error(t('「{title}」转换后的对话记录格式不正确', { title: summary.title })), { statusCode: 422, cause: error });
		}
		if (!items.some((item) => item.kind === 'user')) throw Object.assign(new Error(t('「{title}」里没有能导入的话', { title: summary.title })), { statusCode: 422 });
		// Gone on with where it was had, its agent loading its session there; where that is gone, here, told the gist.
		const there = summary.projectPath && (await stat(summary.projectPath).catch(() => null))?.isDirectory();
		const record = persistentConversationRecord({
			id: importedChatId(summary.source, summary.externalId, summary.createdAt),
			agent: { id: agent.id, name: agent.name },
			acpSessionId: agent.own && there ? summary.externalId : null,
			cwd: there ? summary.projectPath : this.cwd,
			slug: null,
			title: session.title || summary.title,
			service: null,
			configOptions: [],
			created: summary.createdAt,
			updated: summary.updatedAt,
			items,
			pageThrough: items.at(-1)?.id ?? null,
			named: true,
			imported: { from: summary.source, session: summary.externalId, model: session.modelId ?? summary.model ?? null },
		});
		await this.store.save(record);
		imported.set(number, record);
		await this.store.rewrite(record, items, { onlyIfMissing: true });
		return { id: record.id, title: record.title, imported: true };
	}
}
