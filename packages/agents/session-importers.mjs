// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/import/importers.ts, src/lib/import/types.ts and
// src/lib/import/fsApi.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors. (ReinAgent ported them from PI-Desktop.)
// Kept: Claude Code, OpenCode (its folders and its SQLite), Codex, pi; the others dropped. Changed: each read from the
// folder it is given (not from a home), the large files of Claude Code and pi sampled as Codex's are, pi's session
// read along its branch, Codex's model read from its turn context, no warning for a time that cannot be read.

/**
 * The sessions other coding agents kept on this machine, found and read as a conversation: what the author and the AI
 * said, the tools it called with what they gave back.
 *
 * - Claude Code: a JSON line per entry; the author's and the AI's lines not of a side chain; a tool_use paired with the
 *   tool_result in a later user line by its id; the author's lines that begin with `<` are the host's (reminders,
 *   command transcripts), left out.
 * - OpenCode: its old folders (session/message/part, a JSON file each) or its SQLite (session/message/part, or
 *   session_message in its second generation).
 * - Codex: both of its JSON-lines forms (`{timestamp, type, payload}` with session_meta and response_item; the older
 *   bare header and bare lines); function_call paired with its output by call_id; the context it adds as the author's
 *   words left out; a large file read at its head and tail only, to list it.
 * - pi: a session header, then its entries, a tree (each its parent's id): the branch the session is on, toolCall
 *   blocks paired with their toolResult.
 *
 * What they read, through `fs` (ImportFs) and `db` (ImportDb), so that a test gives its own; session-import.mjs gives
 * the machine's.
 *
 * @typedef {'claude-code' | 'opencode' | 'codex' | 'pi'} ExternalSource
 * @typedef {object} ExternalSessionSummary a session found
 * @property {ExternalSource} source
 * @property {string} externalId its id where it is kept
 * @property {string} title
 * @property {string | null} projectPath the folder it was had in
 * @property {string | null} model
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {number | null} messageCount how many entries, when the whole file was read (null: sampled)
 * @property {string} filePath
 * @typedef {object} ImportedUiMessage a message of a session read
 * @property {string} role `user`, `assistant` or `tool`
 * @property {string} content
 * @property {string} createdAt
 * @property {string} [toolName]
 * @property {string} [toolCallId]
 * @property {unknown} [toolArgs]
 * @property {boolean} [isError]
 * @typedef {{ session: { title: string, projectPath: string | null, modelId: string | null, providerId: string | null, createdAt: string, updatedAt: string }, messages: ImportedUiMessage[] }} ImportedSession
 * @typedef {object} SessionImporter
 * @property {ExternalSource} source
 * @property {() => Promise<ExternalSessionSummary[]>} scan
 * @property {(summary: ExternalSessionSummary) => Promise<ImportedSession>} convert
 * @property {(summary: ExternalSessionSummary) => boolean} [owns] which of two of a source reads it (OpenCode's folders, its SQLite)
 * @typedef {object} ImportFs what is read of the files; each null or [] when it cannot be (missing is usual)
 * @property {(path: string) => Promise<string | null>} readText
 * @property {(path: string) => Promise<string[]>} listDir
 * @property {(path: string, headLen: number, tailLen: number) => Promise<{ head: string, tail: string, totalBytes: number, mtimeMs: number | null } | null>} readEnds
 *   the whole lines of a file's first `headLen` and last `tailLen` bytes
 * @property {(path: string, offset: number, length: number) => Promise<string | null>} readRange
 * @typedef {object} ImportDb a SQLite database read (only read); null when it cannot be
 * @property {(path: string, sql: string, params?: unknown[]) => Promise<{ columns: string[], rows: unknown[][] } | null>} query
 */

import { join } from 'node:path';

/** A file this large or less is read whole to be listed; a larger one at its head and tail (Codex's can be hundreds of MB). */
export const FULL_PARSE_MAX_BYTES = 5 * 1024 * 1024;
/** How many of Codex's files are listed at most, the latest first (its folders are by date). */
export const CODEX_SCAN_MAX_FILES = 250;
const HEAD_BYTES = 1024 * 1024;
const TAIL_BYTES = 256 * 1024;
/** How far past the head Codex's file is read on for its first words of the author's, at most. */
const CODEX_SCAN_CONTINUE_MAX_BYTES = 8 * 1024 * 1024;
const READ_CHUNK_BYTES = 256 * 1024;

export function toIso(value, fallback) {
	if (value !== undefined && value !== null && value !== '') {
		const date = new Date(value);
		if (!Number.isNaN(date.getTime())) return date.toISOString();
	}
	return fallback ?? new Date().toISOString();
}

export function truncateTitle(text, max = 48) {
	const flat = String(text ?? '').replace(/\s+/gu, ' ').trim();
	if (!flat) return '';
	return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function parseJsonLines(raw) {
	const out = [];
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			out.push(JSON.parse(trimmed));
		} catch {
			// A line cut short (the file being written, or sampled).
		}
	}
	return out;
}

/**
 * A file's lines to list it by: all of them when it is small; else those of its head and its tail (null for the
 * count, which would need all of it).
 */
async function linesToList(fs, filePath) {
	const ends = await fs.readEnds(filePath, HEAD_BYTES, TAIL_BYTES);
	if (!ends) return null;
	if (ends.totalBytes <= FULL_PARSE_MAX_BYTES) {
		const raw = await fs.readText(filePath);
		return raw == null ? null : { lines: parseJsonLines(raw), whole: true, mtimeMs: ends.mtimeMs };
	}
	return { lines: [...parseJsonLines(ends.head), ...parseJsonLines(ends.tail)], whole: false, mtimeMs: ends.mtimeMs };
}

// ==================== Claude Code ====================

function isConversationLine(line) {
	// A user line with isMeta is the host's (a command's transcript, a caveat).
	if (line.type === 'user' && line.isMeta === true) return false;
	return (line.type === 'user' || line.type === 'assistant') && line.isSidechain !== true && !!line.message;
}

function blockText(content) {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	return content
		.filter((block) => block.type === 'text' && typeof block.text === 'string')
		.map((block) => block.text)
		.join('\n')
		.trim();
}

/** Claude Code's own lines among the author's (a command's caveat, system-reminder, a slash command's transcript) begin with a tag. */
const isSyntheticUserText = (text) => text.startsWith('<');

/** @param {ImportFs} fs @param {string} projectsDir Claude Code's `projects/` (~/.claude/projects) */
export function createClaudeImporter(fs, projectsDir) {
	return {
		source: 'claude-code',

		async scan() {
			const summaries = [];
			for (const dir of await fs.listDir(projectsDir)) {
				const dirPath = join(projectsDir, dir);
				const files = (await fs.listDir(dirPath)).filter((file) => file.endsWith('.jsonl'));
				for (const file of files) {
					const filePath = join(dirPath, file);
					try {
						const read = await linesToList(fs, filePath);
						if (!read) continue;
						// A title the author gave it is first; the last one given, if more.
						const customTitle = read.lines.filter((line) => line.type === 'custom-title' && line.customTitle?.trim()).at(-1)?.customTitle?.trim() ?? '';
						const convo = read.lines.filter(isConversationLine);
						if (convo.length === 0) continue;
						const firstUser = convo.find((line) => {
							if (line.type !== 'user') return false;
							const text = blockText(line.message?.content);
							return !!text && !isSyntheticUserText(text);
						});
						if (!firstUser && !customTitle) continue;
						const model = convo.find((line) => line.type === 'assistant' && line.message?.model && line.message.model !== '<synthetic>')?.message?.model ?? null;
						const id = file.replace(/\.jsonl$/u, '');
						const fileTime = toIso(read.mtimeMs ?? undefined);
						summaries.push({
							source: 'claude-code',
							externalId: id,
							title: truncateTitle(customTitle || blockText(firstUser?.message?.content) || '') || id,
							projectPath: convo.find((line) => line.cwd)?.cwd ?? null,
							model,
							createdAt: toIso(convo[0]?.timestamp, fileTime),
							updatedAt: toIso(convo.at(-1)?.timestamp, fileTime),
							messageCount: read.whole ? convo.length : null,
							filePath,
						});
					} catch {
						// A file that cannot be read: left out.
					}
				}
			}
			return summaries;
		},

		async convert(summary) {
			const raw = await fs.readText(summary.filePath);
			const lines = parseJsonLines(raw ?? '').filter(isConversationLine);
			const messages = [];
			const pendingTools = new Map();
			for (const line of lines) {
				const createdAt = toIso(line.timestamp, summary.createdAt);
				const content = line.message?.content;
				const blocks = Array.isArray(content) ? content : null;
				if (line.type === 'assistant') {
					const text = blockText(content);
					if (text) messages.push({ role: 'assistant', content: text, createdAt });
					for (const block of blocks ?? []) {
						if (block.type === 'tool_use' && block.id) pendingTools.set(block.id, { name: block.name, args: block.input });
					}
				} else if (line.type === 'user') {
					const toolResults = (blocks ?? []).filter((block) => block.type === 'tool_result');
					if (toolResults.length > 0) {
						for (const block of toolResults) {
							const pending = pendingTools.get(block.tool_use_id);
							pendingTools.delete(block.tool_use_id);
							const resultText = typeof block.content === 'string' ? block.content : blockText(block.content);
							messages.push({ role: 'tool', content: resultText, createdAt, toolName: pending?.name, toolCallId: block.tool_use_id, toolArgs: pending?.args, isError: block.is_error === true || undefined });
						}
					} else {
						const text = blockText(content);
						if (text && !isSyntheticUserText(text)) messages.push({ role: 'user', content: text, createdAt });
					}
				}
			}
			return { session: { title: summary.title, projectPath: summary.projectPath, modelId: summary.model, providerId: null, createdAt: summary.createdAt, updatedAt: summary.updatedAt }, messages };
		},
	};
}

// ==================== OpenCode (its folders, before its SQLite) ====================

/** @param {ImportFs} fs @param {string} dataDir OpenCode's data folder (~/.local/share/opencode) */
export function createOpencodeImporter(fs, dataDir) {
	const storage = join(dataDir, 'storage');
	return {
		source: 'opencode',
		owns: (summary) => !summary.filePath.endsWith('.db'),

		async scan() {
			const sessionRoot = join(storage, 'session');
			const summaries = [];
			for (const dir of await fs.listDir(sessionRoot)) {
				const dirPath = join(sessionRoot, dir);
				const files = (await fs.listDir(dirPath)).filter((file) => file.endsWith('.json')).sort();
				for (const file of files) {
					const filePath = join(dirPath, file);
					let session = null;
					try {
						const raw = await fs.readText(filePath);
						session = raw ? JSON.parse(raw) : null;
					} catch {
						session = null;
					}
					if (!session?.id || session.parentID) continue;
					const messageCount = (await fs.listDir(join(storage, 'message', session.id))).filter((name) => name.endsWith('.json')).length;
					if (messageCount === 0) continue;
					summaries.push({
						source: 'opencode',
						externalId: session.id,
						title: truncateTitle(session.title ?? '') || session.id,
						projectPath: session.directory ?? null,
						model: null,
						createdAt: toIso(session.time?.created),
						updatedAt: toIso(session.time?.updated, toIso(session.time?.created)),
						messageCount,
						filePath,
					});
				}
			}
			return summaries;
		},

		async convert(summary) {
			const messageDir = join(storage, 'message', summary.externalId);
			const files = (await fs.listDir(messageDir)).filter((file) => file.endsWith('.json')).sort();
			const ocMessages = [];
			for (const file of files) {
				try {
					const raw = await fs.readText(join(messageDir, file));
					if (raw) ocMessages.push(JSON.parse(raw));
				} catch {
					// A file that cannot be read: left out.
				}
			}
			ocMessages.sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0));
			const messages = [];
			let modelId = null;
			let providerId = null;
			for (const message of ocMessages) {
				if (message.role === 'assistant') {
					modelId = message.modelID ?? modelId;
					providerId = message.providerID ?? providerId;
				}
				const createdAt = toIso(message.time?.created, summary.createdAt);
				const partDir = join(storage, 'part', message.id);
				const partFiles = (await fs.listDir(partDir)).filter((file) => file.endsWith('.json')).sort();
				const texts = [];
				const tools = [];
				for (const file of partFiles) {
					let part = null;
					try {
						const raw = await fs.readText(join(partDir, file));
						part = raw ? JSON.parse(raw) : null;
					} catch {
						part = null;
					}
					if (!part) continue;
					if (part.type === 'text' && part.text && part.synthetic !== true) {
						texts.push(part.text);
					} else if (part.type === 'tool') {
						const output = part.state?.output;
						const outputText = typeof output === 'string' ? output : output ? JSON.stringify(output) : '';
						tools.push({ role: 'tool', content: outputText, createdAt, toolName: part.tool, toolCallId: part.callID, toolArgs: part.state?.input, isError: part.state?.status === 'error' || undefined });
					}
				}
				const text = texts.join('\n').trim();
				if (text) messages.push({ role: message.role === 'user' ? 'user' : 'assistant', content: text, createdAt });
				messages.push(...tools);
			}
			return { session: { title: summary.title, projectPath: summary.projectPath, modelId, providerId, createdAt: summary.createdAt, updatedAt: summary.updatedAt }, messages };
		},
	};
}

// ==================== OpenCode (SQLite) ====================
// OpenCode keeps its sessions in opencode.db (its second generation also opencode-next.db, beside it): session,
// message and part; or the words in session_message (a `type` of user, synthetic or assistant). A session with a
// parent_id is a subagent's, not listed.

/** A tool part's output, of either form. */
function toolOutput(state) {
	if (typeof state.output === 'string') return state.output;
	if (typeof state.result === 'string') return state.result;
	if (Array.isArray(state.content)) return state.content.map((block) => block?.text ?? '').filter(Boolean).join('\n');
	return '';
}

/** The messages of a session of the first generation: its text parts and its tool parts in their order. */
async function parseV1SessionMessages(db, dbPath, sessionId) {
	const [partsResult, messagesResult] = await Promise.all([
		db.query(dbPath, 'SELECT message_id, data FROM part WHERE session_id = ? ORDER BY message_id, id', [sessionId]),
		db.query(dbPath, 'SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created, id', [sessionId]),
	]);
	const partsByMessage = new Map();
	for (const row of partsResult?.rows ?? []) {
		const id = String(row[0] ?? '');
		try {
			const parsed = JSON.parse(String(row[1] ?? ''));
			partsByMessage.set(id, [...(partsByMessage.get(id) ?? []), parsed]);
		} catch {
			// A row that cannot be read: left out.
		}
	}
	const messages = [];
	let model = null;
	for (const row of messagesResult?.rows ?? []) {
		let meta;
		try {
			meta = JSON.parse(String(row[1] ?? ''));
		} catch {
			continue;
		}
		const role = meta.role;
		if (role !== 'user' && role !== 'assistant') continue;
		// A fork's notice, a compaction's summary: not shown in OpenCode either.
		if (meta.semantics?.transcriptVisibility === 'hidden') continue;
		const createdAt = toIso(meta.time?.created ?? null);
		const messageModel = meta.modelId ?? meta.modelID;
		if (role === 'assistant' && typeof messageModel === 'string' && messageModel) model = messageModel;
		let pendingText = '';
		const flush = () => {
			if (pendingText) messages.push({ role, content: pendingText, createdAt });
			pendingText = '';
		};
		for (const part of partsByMessage.get(String(row[0] ?? '')) ?? []) {
			if (part.type === 'text') {
				if (part.synthetic !== true && typeof part.text === 'string' && part.text.trim()) pendingText += (pendingText ? '\n' : '') + part.text;
			} else if (part.type === 'tool' && role === 'assistant') {
				flush();
				const state = part.state ?? {};
				messages.push({ role: 'tool', content: toolOutput(state), createdAt, toolName: part.tool ?? part.name, toolCallId: part.callID ?? part.id, toolArgs: state.input, isError: state.error || state.status === 'error' ? true : undefined });
			}
		}
		flush();
	}
	return { messages, model };
}

/** The messages of a session of the second generation: session_message, in its order. */
async function parseV2SessionMessages(db, dbPath, sessionId) {
	const result = await db.query(dbPath, 'SELECT type, data FROM session_message WHERE session_id = ? ORDER BY seq', [sessionId]);
	const messages = [];
	for (const row of result?.rows ?? []) {
		const type = String(row[0] ?? '');
		let meta;
		try {
			meta = JSON.parse(String(row[1] ?? ''));
		} catch {
			continue;
		}
		const createdAt = toIso(meta.time?.created ?? null);
		if (type === 'user') {
			const text = typeof meta.text === 'string' ? meta.text.trim() : '';
			if (text) messages.push({ role: 'user', content: text, createdAt });
		} else if (type === 'assistant') {
			const texts = [];
			const flush = () => {
				if (texts.length) messages.push({ role: 'assistant', content: texts.join('\n'), createdAt });
				texts.length = 0;
			};
			for (const block of Array.isArray(meta.content) ? meta.content : []) {
				if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
					if (block.synthetic !== true) texts.push(block.text);
				} else if (block?.type === 'tool') {
					flush();
					const state = block.state ?? {};
					messages.push({ role: 'tool', content: toolOutput(state), createdAt, toolName: block.tool ?? block.name, toolCallId: block.callID ?? block.id, toolArgs: state.input, isError: state.error ? true : undefined });
				}
			}
			flush();
		}
		// synthetic, system, shell: OpenCode's context, not what was said.
	}
	return messages;
}

/** @param {ImportDb | undefined} db @param {string} dataDir OpenCode's data folder (~/.local/share/opencode) */
export function createOpencodeSqliteImporter(db, dataDir) {
	const candidates = [join(dataDir, 'opencode.db'), join(dataDir, 'opencode-next.db')];

	async function tableSet(dbPath) {
		const result = await db.query(dbPath, "SELECT name FROM sqlite_master WHERE type='table'");
		return new Set((result?.rows ?? []).map((row) => row[0]).filter((name) => typeof name === 'string'));
	}

	/** Its sessions, each of which generation (a database can have both: the old ones' words in part, the new ones' in session_message). */
	async function enumerate(dbPath) {
		const tables = await tableSet(dbPath);
		const hasPart = tables.has('part');
		const hasSm = tables.has('session_message');
		const out = [];
		if (tables.has('session')) {
			// Its session table has no times: they are its messages'.
			const times = [
				...(tables.has('message') ? ['(SELECT MIN(m.time_created) FROM message m WHERE m.session_id = s.id) AS msg_min', '(SELECT MAX(m.time_updated) FROM message m WHERE m.session_id = s.id) AS msg_max'] : ['0 AS msg_min', '0 AS msg_max']),
				...(hasSm ? ['(SELECT MIN(sm.time_created) FROM session_message sm WHERE sm.session_id = s.id) AS sm_min', '(SELECT MAX(sm.time_updated) FROM session_message sm WHERE sm.session_id = s.id) AS sm_max'] : ['0 AS sm_min', '0 AS sm_max']),
			];
			const partLength = hasPart ? '(SELECT COALESCE(SUM(LENGTH(p.data)), 0) FROM part p WHERE p.session_id = s.id)' : '0';
			const smCount = hasSm ? '(SELECT COUNT(*) FROM session_message sm WHERE sm.session_id = s.id)' : '0';
			const result = await db.query(dbPath, `SELECT s.id, s.directory, s.title, ${times.join(', ')}, ${partLength} AS part_len, ${smCount} AS sm_count FROM session s WHERE s.parent_id IS NULL`);
			for (const row of result?.rows ?? []) {
				const rowPartLength = Number(row[7] ?? 0);
				const rowSmCount = Number(row[8] ?? 0);
				if (!String(row[0] ?? '') || rowPartLength + rowSmCount === 0) continue;
				out.push({ id: String(row[0]), directory: typeof row[1] === 'string' ? row[1] : '', title: typeof row[2] === 'string' ? row[2] : '', createdMs: Number(row[3] ?? 0) || Number(row[5] ?? 0), updatedMs: Number(row[4] ?? 0) || Number(row[6] ?? 0), isV2: rowSmCount > 0 && rowPartLength === 0 });
			}
		}
		if (tables.has('session_v2') && hasSm) {
			const result = await db.query(dbPath, 'SELECT s.id, s.directory, s.title, s.time_created, s.time_updated, (SELECT COUNT(*) FROM session_message sm WHERE sm.session_id = s.id) AS sm_count FROM session_v2 s WHERE s.parent_id IS NULL');
			for (const row of result?.rows ?? []) {
				const id = String(row[0] ?? '');
				if (!id || Number(row[5] ?? 0) === 0) continue;
				// In both: its words are the second generation's.
				const existing = out.find((entry) => entry.id === id);
				if (existing) {
					existing.isV2 = true;
					existing.createdMs = Number(row[3] ?? 0) || existing.createdMs;
					existing.updatedMs = Number(row[4] ?? 0) || existing.updatedMs;
					continue;
				}
				out.push({ id, directory: typeof row[1] === 'string' ? row[1] : '', title: typeof row[2] === 'string' ? row[2] : '', createdMs: Number(row[3] ?? 0), updatedMs: Number(row[4] ?? 0), isV2: true });
			}
		}
		return out;
	}

	const parse = async (dbPath, id, isV2) => (isV2 ? { messages: await parseV2SessionMessages(db, dbPath, id), model: null } : parseV1SessionMessages(db, dbPath, id));

	return {
		source: 'opencode',
		owns: (summary) => summary.filePath.endsWith('.db'),

		async scan() {
			if (!db) return [];
			const summaries = [];
			for (const dbPath of candidates) {
				for (const row of await enumerate(dbPath)) {
					const { messages, model } = await parse(dbPath, row.id, row.isV2);
					if (messages.length === 0) continue;
					const firstUser = messages.find((message) => message.role === 'user' && message.content.trim());
					summaries.push({ source: 'opencode', externalId: row.id, title: truncateTitle(row.title || firstUser?.content || '') || row.id, projectPath: row.directory || null, model, createdAt: toIso(row.createdMs || null), updatedAt: toIso(row.updatedMs || null), messageCount: messages.length, filePath: dbPath });
				}
			}
			return summaries;
		},

		async convert(summary) {
			if (!db) throw new Error('OpenCode: SQLite cannot be read here');
			const own = (await enumerate(summary.filePath)).find((row) => row.id === summary.externalId);
			const { messages, model } = await parse(summary.filePath, summary.externalId, own?.isV2 ?? false);
			return { session: { title: summary.title, projectPath: summary.projectPath, modelId: model ?? summary.model, providerId: null, createdAt: summary.createdAt, updatedAt: summary.updatedAt }, messages };
		},
	};
}

// ==================== Codex ====================

function itemText(item) {
	if (!Array.isArray(item.content)) return '';
	return item.content
		.filter((part) => (part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string')
		.map((part) => part.text)
		.join('\n')
		.trim();
}

// What Codex adds as the author's words at the start (the repository's instructions, the IDE's context, the state of
// its tools): left out of the title. Matched by their exact beginnings, since the author's own may begin with "# ".
const SYNTHETIC_USER_PREFIXES = ['<', '# AGENTS.md', '# Context from my IDE setup', '# In app browser:', '# Browser comments:', '# Files mentioned by the user:', '# Diff comments:', '# Selected text:', '# Review findings:', 'You are Codex'];

const isCodexSyntheticUserText = (text) => SYNTHETIC_USER_PREFIXES.some((prefix) => text.startsWith(prefix));

const newScanMeta = () => ({ externalId: '', cwd: null, model: null, startedAt: null, lastAt: null, mtimeMs: null, itemCount: 0, sawItem: false, firstUserText: null });

/** What a line of Codex's says of its session, to list it (as reading it whole would). */
function applyCodexLine(line, meta) {
	const trimmed = line.trim();
	if (!trimmed) return;
	let entry;
	try {
		entry = JSON.parse(trimmed);
	} catch {
		return;
	}
	// The newer form: every line {timestamp, type, payload}.
	if (entry.type === 'session_meta' && entry.payload) {
		meta.externalId = entry.payload.id ?? meta.externalId;
		meta.cwd = entry.payload.cwd ?? meta.cwd;
		meta.startedAt = entry.payload.timestamp ?? entry.timestamp ?? meta.startedAt;
		return;
	}
	if (entry.type === 'turn_context' && typeof entry.payload?.model === 'string') {
		meta.model ??= entry.payload.model;
		return;
	}
	if (entry.type === 'response_item' && entry.payload) {
		if (meta.itemCount !== null) meta.itemCount += 1;
		meta.sawItem = true;
		if (entry.timestamp) meta.lastAt = entry.timestamp;
		const item = entry.payload;
		if (meta.firstUserText === null && item.type === 'message' && item.role === 'user') {
			const text = itemText(item);
			if (text && !isCodexSyntheticUserText(text)) meta.firstUserText = text;
		}
		return;
	}
	// The older form: a bare header first, bare lines after it.
	if (!meta.externalId && entry.id && entry.timestamp && !entry.type) {
		meta.externalId = entry.id;
		meta.startedAt = entry.timestamp;
		meta.cwd = entry.cwd ?? null;
		return;
	}
	if (entry.type === 'message' || entry.type === 'function_call' || entry.type === 'function_call_output') {
		if (meta.itemCount !== null) meta.itemCount += 1;
		meta.sawItem = true;
		if (entry.timestamp) meta.lastAt = entry.timestamp;
		if (meta.firstUserText === null && entry.type === 'message' && entry.role === 'user') {
			const text = itemText(entry);
			if (text && !isCodexSyntheticUserText(text)) meta.firstUserText = text;
		}
	}
}

async function parseCodexFile(fs, filePath) {
	const raw = await fs.readText(filePath);
	if (raw == null) return null;
	const parsed = { externalId: '', cwd: null, items: [] };
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		let entry;
		try {
			entry = JSON.parse(trimmed);
		} catch {
			continue;
		}
		if (entry.type === 'session_meta' && entry.payload) {
			parsed.externalId = entry.payload.id ?? parsed.externalId;
			parsed.cwd = entry.payload.cwd ?? parsed.cwd;
		} else if (entry.type === 'response_item' && entry.payload) {
			parsed.items.push({ item: entry.payload, timestamp: entry.timestamp ?? null });
		} else if (!parsed.externalId && entry.id && entry.timestamp && !entry.type) {
			parsed.externalId = entry.id;
			parsed.cwd = entry.cwd ?? null;
		} else if (entry.type === 'message' || entry.type === 'function_call' || entry.type === 'function_call_output') {
			parsed.items.push({ item: entry, timestamp: entry.timestamp ?? null });
		}
	}
	return parsed.items.length > 0 ? parsed : null;
}

/** Codex's files, the latest first (its folders are YYYY/MM/DD), `maxFiles` at most. */
export async function listCodexSessionFiles(fs, dir, maxFiles = CODEX_SCAN_MAX_FILES) {
	const out = [];
	let truncated = false;
	const walk = async (folder, depth) => {
		const entries = (await fs.listDir(folder)).sort().reverse();
		for (const entry of entries) {
			if (out.length >= maxFiles) {
				truncated = true;
				return;
			}
			const full = join(folder, entry);
			if (entry.endsWith('.jsonl')) out.push(full);
			else if (depth < 3) await walk(full, depth + 1);
		}
	};
	await walk(dir, 0);
	return { files: out, truncated };
}

/** A file of Codex's, to list it: read whole when small; else its head (read on, to its first words of the author's) and its tail. */
async function scanCodexFile(fs, filePath) {
	const ends = await fs.readEnds(filePath, HEAD_BYTES, TAIL_BYTES);
	if (!ends) return null;
	const meta = newScanMeta();
	meta.mtimeMs = ends.mtimeMs;
	const idOfFile = () => filePath.split(/[\\/]/u).pop()?.replace(/\.jsonl$/u, '') ?? '';
	if (ends.totalBytes <= FULL_PARSE_MAX_BYTES) {
		const raw = await fs.readText(filePath);
		if (raw != null) {
			for (const line of raw.split('\n')) applyCodexLine(line, meta);
			if (!meta.sawItem) return null;
			if (!meta.externalId) meta.externalId = idOfFile();
			return meta;
		}
	}
	meta.itemCount = null;
	for (const line of ends.head.split('\n')) applyCodexLine(line, meta);
	const headBoundary = ends.head.length > 0 ? Math.min(ends.totalBytes, HEAD_BYTES) : 0;
	if (meta.firstUserText === null && ends.totalBytes > headBoundary) {
		// Its first words of the author's past the head (a long preamble): read on, a piece at a time, so far.
		let offset = headBoundary;
		let carry = '';
		while (meta.firstUserText === null && offset < ends.totalBytes && offset - headBoundary < CODEX_SCAN_CONTINUE_MAX_BYTES) {
			const chunk = await fs.readRange(filePath, offset, READ_CHUNK_BYTES);
			if (!chunk) break;
			const lines = (carry + chunk).split('\n');
			carry = lines.pop() ?? '';
			for (const line of lines) applyCodexLine(line, meta);
			offset += READ_CHUNK_BYTES;
		}
		if (meta.firstUserText === null && carry.trim()) applyCodexLine(carry, meta);
	}
	if (meta.startedAt !== null) {
		// The last time of a line of the tail (a payload's own timestamp is not when the line was written).
		let last = null;
		for (const line of ends.tail.split('\n')) {
			try {
				const entry = JSON.parse(line.trim());
				if (typeof entry.timestamp === 'string' && entry.timestamp) last = entry.timestamp;
			} catch {
				// The lines at the edges of what was read may be cut.
			}
		}
		if (last !== null) meta.lastAt = last;
	}
	if (!meta.sawItem) return null;
	if (!meta.externalId) meta.externalId = idOfFile();
	return meta;
}

/** @returns {Promise<{ sessions: ExternalSessionSummary[], truncated: boolean }>} */
export async function scanCodexSessionsResult(fs, sessionsDir, maxFiles = CODEX_SCAN_MAX_FILES) {
	const { files, truncated } = await listCodexSessionFiles(fs, sessionsDir, maxFiles);
	const sessions = [];
	for (const filePath of files) {
		const meta = await scanCodexFile(fs, filePath);
		if (!meta || meta.firstUserText === null) continue;
		// A time that cannot be read: the file's own, not now.
		const fileTime = toIso(meta.mtimeMs ?? undefined);
		sessions.push({
			source: 'codex',
			externalId: meta.externalId,
			title: truncateTitle(meta.firstUserText) || meta.externalId,
			projectPath: meta.cwd,
			model: meta.model,
			createdAt: toIso(meta.startedAt, fileTime),
			updatedAt: toIso(meta.lastAt, toIso(meta.startedAt, fileTime)),
			messageCount: meta.itemCount,
			filePath,
		});
	}
	return { sessions, truncated };
}

/** @param {ImportFs} fs @param {string} sessionsDir Codex's `sessions/` (~/.codex/sessions) */
export function createCodexImporter(fs, sessionsDir) {
	return {
		source: 'codex',
		async scan() {
			return (await scanCodexSessionsResult(fs, sessionsDir)).sessions;
		},
		async convert(summary) {
			const parsed = await parseCodexFile(fs, summary.filePath);
			const messages = [];
			const pendingCalls = new Map();
			for (const { item, timestamp } of parsed?.items ?? []) {
				const createdAt = toIso(timestamp, summary.createdAt);
				if (item.type === 'message') {
					const text = itemText(item);
					// Its own words to itself (developer, system) are not the author's nor answers.
					if (!text || (item.role !== 'user' && item.role !== 'assistant') || (item.role === 'user' && isCodexSyntheticUserText(text))) continue;
					messages.push({ role: item.role, content: text, createdAt });
				} else if ((item.type === 'function_call' || item.type === 'custom_tool_call') && item.call_id) {
					let args = item.arguments ?? item.input;
					try {
						args = JSON.parse(args ?? '');
					} catch {
						// Kept as it is.
					}
					pendingCalls.set(item.call_id, { name: item.name ?? 'tool', args });
				} else if ((item.type === 'function_call_output' || item.type === 'custom_tool_call_output') && item.call_id) {
					const pending = pendingCalls.get(item.call_id);
					pendingCalls.delete(item.call_id);
					const output = typeof item.output === 'string' ? item.output : JSON.stringify(item.output);
					messages.push({ role: 'tool', content: output, createdAt, toolName: pending?.name, toolCallId: item.call_id, toolArgs: pending?.args });
				}
			}
			return { session: { title: summary.title, projectPath: summary.projectPath, modelId: summary.model, providerId: null, createdAt: summary.createdAt, updatedAt: summary.updatedAt }, messages };
		},
	};
}

// ==================== pi ====================

function contentText(content) {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	return content
		.filter((block) => block.type === 'text' && typeof block.text === 'string')
		.map((block) => block.text)
		.join('\n')
		.trim();
}

/**
 * The entries of the branch a session of pi's is on, in order: from the last entry back along its parents (as pi
 * opens it). A session gone back in (回退, /tree) keeps the turns left behind in its file; they are not shown. Entries
 * of an older form, with no parents: all of them. A last line of no tree (a kind not known) is not where it ends.
 */
export function piBranch(entries) {
	const last = entries.findLast((entry) => entry.id && entry.parentId !== undefined);
	if (!last) return entries;
	const byId = new Map(entries.filter((entry) => entry.id).map((entry) => [entry.id, entry]));
	const path = [];
	const seen = new Set();
	for (let entry = last; entry && !seen.has(entry.id); entry = entry.parentId ? byId.get(entry.parentId) : undefined) {
		seen.add(entry.id);
		path.push(entry);
	}
	return path.reverse();
}

function parsePiLines(lines) {
	if (!lines.length) return null;
	const [header, ...entries] = lines;
	if (header?.type !== 'session' || !header.id) return null;
	return { header, entries };
}

/** @param {ImportFs} fs @param {string} sessionsDir pi's `sessions/` (~/.pi/agent/sessions): a folder for each place it was run in, or its files there at once */
export function createPiImporter(fs, sessionsDir) {
	return {
		source: 'pi',

		async scan() {
			const files = [];
			for (const name of await fs.listDir(sessionsDir)) {
				if (name.endsWith('.jsonl')) files.push(join(sessionsDir, name));
				else for (const file of await fs.listDir(join(sessionsDir, name))) if (file.endsWith('.jsonl')) files.push(join(sessionsDir, name, file));
			}
			const summaries = [];
			for (const filePath of files) {
				const read = await linesToList(fs, filePath);
				const parsed = read && parsePiLines(read.lines);
				if (!parsed) continue;
				// Sampled, the branch cannot be told (its middle not read): all the entries read.
				const branch = read.whole ? piBranch(parsed.entries) : parsed.entries;
				const messageEntries = branch.filter((entry) => entry.type === 'message');
				if (messageEntries.length === 0) continue;
				const sessionName = parsed.entries.filter((entry) => entry.type === 'session_info' && entry.name).map((entry) => entry.name).pop();
				const firstUser = messageEntries.find((entry) => entry.message?.role === 'user' && contentText(entry.message.content));
				if (!firstUser && !sessionName) continue;
				const lastTs = messageEntries.at(-1)?.timestamp ?? parsed.header.timestamp;
				summaries.push({
					source: 'pi',
					externalId: parsed.header.id,
					title: truncateTitle(sessionName ?? contentText(firstUser?.message?.content) ?? '') || parsed.header.id,
					projectPath: parsed.header.cwd ?? null,
					model: messageEntries.find((entry) => entry.message?.role === 'assistant' && entry.message.model)?.message?.model ?? null,
					createdAt: toIso(parsed.header.timestamp),
					updatedAt: toIso(lastTs, toIso(parsed.header.timestamp)),
					messageCount: read.whole ? messageEntries.length : null,
					filePath,
				});
			}
			return summaries;
		},

		async convert(summary) {
			const parsed = parsePiLines(parseJsonLines((await fs.readText(summary.filePath)) ?? ''));
			const messages = [];
			const pendingCalls = new Map();
			let providerId = null;
			let modelId = null;
			for (const entry of piBranch(parsed?.entries ?? [])) {
				if (entry.type !== 'message' || !entry.message) continue;
				const message = entry.message;
				const createdAt = toIso(message.timestamp ?? entry.timestamp, summary.createdAt);
				if (message.role === 'user') {
					const text = contentText(message.content);
					if (text) messages.push({ role: 'user', content: text, createdAt });
				} else if (message.role === 'assistant') {
					providerId = message.provider ?? providerId;
					modelId = message.model ?? modelId;
					const text = contentText(message.content);
					if (text) messages.push({ role: 'assistant', content: text, createdAt });
					for (const block of Array.isArray(message.content) ? message.content : []) {
						if (block.type === 'toolCall' && block.id) pendingCalls.set(block.id, { name: block.name, args: block.arguments });
					}
				} else if (message.role === 'toolResult' && message.toolCallId) {
					const pending = pendingCalls.get(message.toolCallId);
					pendingCalls.delete(message.toolCallId);
					messages.push({ role: 'tool', content: contentText(message.content), createdAt, toolName: message.toolName ?? pending?.name, toolCallId: message.toolCallId, toolArgs: pending?.args, isError: message.isError === true || undefined });
				}
			}
			return { session: { title: summary.title, projectPath: summary.projectPath, modelId, providerId, createdAt: summary.createdAt, updatedAt: summary.updatedAt }, messages };
		},
	};
}

/**
 * The importers of the four, each reading where its agent keeps its sessions (`roots`; session-import.mjs's
 * sessionRoots finds them).
 * @param {ImportFs} fs
 * @param {{ claude: string, codex: string, pi: string, opencode: string }} roots
 * @param {ImportDb} [db]
 * @returns {SessionImporter[]}
 */
export function createSessionImporters(fs, roots, db) {
	return [createClaudeImporter(fs, roots.claude), createOpencodeImporter(fs, roots.opencode), createCodexImporter(fs, roots.codex), createPiImporter(fs, roots.pi), createOpencodeSqliteImporter(db, roots.opencode)];
}
