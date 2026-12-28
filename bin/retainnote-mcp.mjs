#!/usr/bin/env node
// RetainNote's operations as an MCP server (stdio): each one a tool, with what it takes as its input
// schema (src/retainnote/ops/operations.mjs). Messages are JSON-RPC 2.0, one per line; stdout carries them
// alone, anything else goes to stderr.
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheFolder, ownEnv } from '../src/retainnote/server/own-names.mjs';
import { retainnoteBlogRoot } from '../src/retainnote/server/articles/page-version.mjs';

import { errorDetail } from '../src/retainnote/ops/error-detail.mjs';
import { hintsOf, OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { IdempotencyLedger, idempotencyUuid } from '../src/retainnote/ops/idempotency-ledger.mjs';
import { McpAudit, sanitizeMcpAuditEvent } from '../src/retainnote/ops/mcp-audit.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const packageVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const path = { type: 'string', description: 'Absolute path in the live RetainNote control tree.' };
const controls = [
	['list', 'List live RetainNote control nodes. Start at /. For a requested skill, discover it under /skills and use control_read on its path.', { path }, []],
	['read', 'Read a state path returned by control_list. Use control_list for directories.', { path }, ['path']],
	['invoke', 'Call a read action by its operation ID from control_list, never a directory path.', { id: { type: 'string' }, args: { type: 'object' } }, ['id', 'args']],
	['write', 'Request a control write. This MCP connection has read-only access.', { path, value: {} }, ['path', 'value']],
].map(([method, description, properties, required]) => ({
	name: 'control_' + method, description, input: { type: 'object', properties, required, additionalProperties: false },
	run: (ops, args) => ops.controlTree(method, args),
}));
const controlsOnly = ownEnv('MCP_CONTROLS_ONLY') === '1';
const notesOnly = ownEnv('MCP_NOTES_ONLY') === '1';
const panelReadOnly = ownEnv('MCP_PANEL_READ_ONLY') === '1';
const noteOutput = {
	type: 'object',
	properties: {
		uri: { type: 'string' }, id: { type: 'string' }, slug: { type: 'string' }, title: { type: 'string' },
		body: { type: 'string' }, properties: { type: 'object' }, problems: { type: 'array' },
	},
	required: ['uri', 'id', 'slug', 'title', 'body', 'properties', 'problems'], additionalProperties: false,
};
const notesTools = [
	{
		name: 'notes.create',
		description: 'Create a draft RetainNote note and return its stable note:// URI. A parent can be another note URI. Supply the same idempotencyKey when retrying this exact request.',
		input: {
			type: 'object',
			properties: {
				title: { type: 'string', minLength: 1, maxLength: 500 },
				body: { type: 'string', maxLength: 1_000_000 },
				parent: { type: 'string', pattern: '^note://' },
				description: { type: 'string', maxLength: 5000 },
				tags: { type: 'array', items: { type: 'string', maxLength: 100 }, maxItems: 100 },
				idempotencyKey: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[A-Za-z0-9._~:-]+$' },
			},
			required: ['title', 'idempotencyKey'], additionalProperties: false,
		},
		output: noteOutput,
		run: (ops, args) => ledgerFor(ops).run(args.idempotencyKey, 'notes.create', args, ({ digest }) => ops.createNote({ ...args, id: idempotencyUuid(args.idempotencyKey, 'notes.create'), requestDigest: digest })),
	},
	{
		name: 'notes.search',
		description: 'Search note titles and text. Results include stable note:// URIs and a query-bound cursor for the next page.',
		input: {
			type: 'object',
			properties: {
				query: { type: 'string', minLength: 1, maxLength: 2000 },
				limit: { type: 'integer', minimum: 1, maximum: 100 },
				cursor: { type: 'string', maxLength: 500 },
			},
			required: ['query'], additionalProperties: false,
		},
		output: {
			type: 'object',
			properties: {
				results: { type: 'array', items: { type: 'object', properties: { uri: { type: 'string' }, slug: { type: 'string' }, title: { type: 'string' } }, required: ['uri', 'slug', 'title'], additionalProperties: true } },
				nextCursor: { anyOf: [{ type: 'string' }, { type: 'null' }] },
			},
			required: ['results', 'nextCursor'], additionalProperties: false,
		},
		run: (ops, args) => ops.searchNotes(args),
	},
	{
		name: 'notes.get',
		description: 'Read one note by its note:// URI.',
		input: { type: 'object', properties: { uri: { type: 'string', pattern: '^note://' } }, required: ['uri'], additionalProperties: false },
		output: noteOutput,
		run: (ops, args) => ops.getNote(args),
	},
	{
		name: 'notes.update',
		description: 'Update note body or properties. The same idempotencyKey can safely retry the exact request.',
		input: {
			type: 'object',
			properties: {
				uri: { type: 'string', pattern: '^note://' },
				body: { type: 'string', maxLength: 1_000_000 },
				title: { type: 'string', minLength: 1, maxLength: 500 },
				description: { type: 'string', maxLength: 5000 },
				tags: { type: 'array', items: { type: 'string', maxLength: 100 }, maxItems: 100 },
				idempotencyKey: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[A-Za-z0-9._~:-]+$' },
			},
			required: ['uri', 'idempotencyKey'],
			anyOf: [{ required: ['body'] }, { required: ['title'] }, { required: ['description'] }, { required: ['tags'] }],
			additionalProperties: false,
		},
		output: noteOutput,
		run: (ops, args) => ledgerFor(ops).run(args.idempotencyKey, 'notes.update', args, () => ops.updateNote(args)),
	},
];
const panelNoteOperations = new Set([
	'list_pages', 'page_tree', 'search_pages', 'search_passages', 'backlinks', 'read_page', 'read_database', 'preview_page', 'block_guide', 'list_templates', 'list_pending_review', 'page_changes',
	'list_files', 'search_files', 'read_page_file',
]);
const tools = panelReadOnly ? [...controls.filter(({ name }) => name !== 'control_write'), ...OPERATIONS.filter(({ name }) => panelNoteOperations.has(name))]
	: controlsOnly ? controls
		: notesOnly ? notesTools : [...OPERATIONS, ...controls, ...notesTools];
/** What each tool may do, for a client to know which it need not ask before; none said for those of the running RetainNote. */
const READS_ONLY = { readOnlyHint: true, openWorldHint: false };
const ANNOTATIONS = new Map([
	...OPERATIONS.map(({ name }) => [name, hintsOf(name)]),
	...controls.map(({ name }) => [name, READS_ONLY]),
	['notes.search', READS_ONLY],
	['notes.get', READS_ONLY],
	['notes.create', { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }],
	['notes.update', { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }],
]);
const hasResources = !controlsOnly && !panelReadOnly;
// The AI panel's AIs: besides reading, their delegation tools (delegate_to_agent, get_delegation_status,
// cancel_delegation: the same as pi's, src/retainnote/server/ai/delegation-tools.mjs) and their own timers (set_timer,
// list_timers, cancel_timer: timer-tools.mjs), called on the RetainNote server for the conversation it was started
// for, with that conversation's token (delegation-access.mjs); and those that write notes, below.
const delegationToken = ownEnv('DELEGATION_TOKEN');
const delegationConversation = ownEnv('CONVERSATION');
const delegates = panelReadOnly && Boolean(delegationToken && delegationConversation);
/** The longest a delegation call is waited for: a status check waits up to 60 s on the server. */
const DELEGATION_CALL_TIMEOUT = 90_000;
let delegationTools = null;
/**
 * 改装 (mods: changes to RetainNote itself, src/retainnote/server/mods/): the panel's AI reads the UI map and the mods, and
 * writes, checks, undoes and turns them on or off, by the running RetainNote, as its conversation (the delegation token):
 * a change is asked of the author there first (the conversation's 允许/拒绝 card), and leaves a card saying what changed.
 */
const modding = delegates;
/** How long a confirmed write waits for the author's answer. */
const APPROVAL_CALL_TIMEOUT = 15 * 60_000;
// Only for the panel's AI: the others' MCP starts without it.
const MODS_OPERATIONS = modding ? (await import('../src/retainnote/server/mods/mods-capability.mjs')).createModsCapability({ mods: null }).operations : null;
const modsTools = modding ? [
	['mods_ui_map', 'ui_map'], ['mods_list', 'list'], ['mods_check', 'check'], ['mods_write', 'write'], ['mods_undo', 'undo'], ['mods_toggle', 'toggle'],
].map(([name, operation]) => ({ name, description: MODS_OPERATIONS[operation].description, input: MODS_OPERATIONS[operation].inputSchema, mods: true })) : [];

const modelSetupTools = delegates ? await Promise.all([
	import('../src/retainnote/server/ai/chat-model-setup.mjs'),
	import('../src/retainnote/server/ai/agent-model-settings.mjs'),
]).then(([setup, agents]) => [
		{ name: setup.CHAT_MODEL_TOOL, description: setup.chatModelSetup.description, input: setup.chatModelSetup.inputSchema },
		...agents.agentModelTools.map(({ name, description, inputSchema }) => ({ name, description, input: inputSchema })),
	]) : [];

// Those that write notes: each asked of the running RetainNote first, which goes by the conversation's permission mode
// and asks the author where it says so (note-tools.mjs); then done here, as the command does it.
const noteWrites = delegates ? (await import('../src/retainnote/server/ai/note-tools.mjs')).NOTE_WRITES : new Set();
tools.push(...OPERATIONS.filter(({ name }) => noteWrites.has(name)));

async function approvedSessionRequest(path, body) {
	const address = ownEnv('URL');
	if (!address) throw Object.assign(new Error('请先启动 RetainNote'), { statusCode: 503 });
	const url = new URL('/api/retainnote/' + path, address);
	if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw Object.assign(new Error('该操作只能交给本机的 RetainNote'), { statusCode: 403 });
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-retainnote-delegation-token': delegationToken },
		body: JSON.stringify({ conversation: delegationConversation, ...body }),
		redirect: 'error',
		signal: AbortSignal.timeout(APPROVAL_CALL_TIMEOUT),
	}).catch(() => null);
	if (!response) throw Object.assign(new Error(`连不上 RetainNote（${address}）`), { statusCode: 503 });
	const result = await response.json().catch(() => ({}));
	if (!response.ok) throw Object.assign(new Error(result.error ?? `HTTP ${response.status}`), { statusCode: response.status, ...(typeof result.code === 'string' ? { code: result.code } : {}) });
	return result;
}

async function delegationRequest(path, body, timeout) {
	const address = ownEnv('URL');
	if (!address) throw Object.assign(new Error('请先启动 RetainNote'), { statusCode: 503 });
	const url = new URL('/api/retainnote/agent-delegation/' + path, address);
	if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw Object.assign(new Error('委派只能交给本机的 RetainNote'), { statusCode: 403 });
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-retainnote-delegation-token': delegationToken },
		body: JSON.stringify({ conversation: delegationConversation, ...body }),
		redirect: 'error',
		signal: AbortSignal.timeout(timeout),
	}).catch(() => null);
	if (!response) throw Object.assign(new Error(`连不上 RetainNote（${address}）`), { statusCode: 503 });
	const result = await response.json().catch(() => ({}));
	if (!response.ok) throw Object.assign(new Error(result.error ?? `HTTP ${response.status}`), { statusCode: response.status, ...(typeof result.code === 'string' ? { code: result.code } : {}) });
	return result;
}

/** The delegation tools, as the server says them (their descriptions list the AIs open now); none when it cannot be reached. */
async function listDelegationTools() {
	if (!delegates) return [];
	try {
		const { tools: listed } = await delegationRequest('tools', {}, 15_000);
		delegationTools = (Array.isArray(listed) ? listed : []).map((tool) => ({
			name: tool.name,
			description: tool.description,
			input: tool.inputSchema,
			delegation: true,
		}));
	} catch (error) {
		process.stderr.write(`retainnote-mcp: delegation tools unavailable: ${error instanceof Error ? error.message : String(error)}\n`);
		delegationTools ??= [];
	}
	return delegationTools;
}
let ops;
let idempotency;
let audit;

function operations() {
	return ops ??= import('../src/retainnote/ops/retainnote-ops.mjs').then(({ createRetainNoteOps }) => createRetainNoteOps({ root }));
}
function ledgerFor(operations) {
	return idempotency ??= new IdempotencyLedger(cacheFolder(operations.cacheRoot, 'mcp-idempotency.json'));
}
function auditFor(operations) {
	return audit ??= new McpAudit(cacheFolder(operations.cacheRoot, 'mcp-audit.jsonl'));
}
function safeRequestId(id) {
	if (typeof id === 'number' && Number.isFinite(id)) return id;
	if (typeof id !== 'string') return null;
	return id.length <= 128 ? id : `sha256:${createHash('sha256').update(id).digest('hex').slice(0, 16)}`;
}
function resultCode(error) {
	if (typeof error?.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/u.test(error.code)) return error.code;
	if (Number.isInteger(error?.statusCode)) return `HTTP_${error.statusCode}`;
	return 'INTERNAL_ERROR';
}
function auditIdentifiers(name, args, result) {
	if (typeof result?.uri === 'string') return { uri: result.uri, ...(typeof result.slug === 'string' ? { slug: result.slug } : {}) };
	if (name === 'notes.update' && typeof args?.uri === 'string') return { uri: args.uri };
	if (name === 'notes.create' && typeof args?.idempotencyKey === 'string' && /^[A-Za-z0-9._~:-]{1,200}$/u.test(args.idempotencyKey)) {
		const id = idempotencyUuid(args.idempotencyKey, name);
		return { uri: `note://${id}`, slug: `note-${id}` };
	}
	return {};
}
function idempotencyKeyDigest(args) {
	const key = args?.idempotencyKey;
	return typeof key === 'string' && /^[A-Za-z0-9._~:-]{1,200}$/u.test(key)
		? createHash('sha256').update(key).digest('hex')
		: undefined;
}
function writeStderrEvent(event) {
	process.stderr.write(`${JSON.stringify(sanitizeMcpAuditEvent(event))}\n`);
}
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = [
	'RetainNote 的每篇笔记保存在 blog/<文件夹名>/index.md，使用普通 Markdown，开头是 YAML 属性。',
	'页面可以挂在别的页面下面（属性 parent），组成一棵树；新建的都是草稿。',
	'要写分子、提示块、视频这类不熟悉的块，先用 block_guide 查写法；有自带的块就不要自己写交互模块，也不要翻 RetainNote 的源码或安装目录。',
	// The author's own rules, when there are any: named only then, so that none is looked for.
	...(existsSync(join(retainnoteBlogRoot(root), 'AGENTS.md')) ? ['作者自己的写作约定见 blog/AGENTS.md。'] : []),
	'改页面优先用这些工具：它们会顺带改好链接、存历史版本、复制图片。',
	'作者现在在 RetainNote 里开着哪篇、选中了哪几行：control_read 读 /pages/open（作者说「当前」「这篇」时先读它，不要截屏去看）。',
	'页面的附件（表格、PDF、分子文件……）用 list_files、search_files、read_page_file 找和读，不要在硬盘上搜；放一个新附件用 add_file。',
	'想知道一页最近改了什么，用 page_changes。',
	'Agent API 另有 notes.create、notes.search、notes.get、notes.update；note:// URI 指向笔记。notes.create/update 必须带 idempotencyKey，重试同一请求时复用原 key。',
].join('\n');

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(message) {
	const { id, method, params } = message;
	const isRequest = id !== undefined && id !== null;
	switch (method) {
		case 'initialize': {
			const asked = params?.protocolVersion;
			return reply(id, {
				protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
				capabilities: { tools: {}, ...(hasResources ? { resources: { subscribe: false, listChanged: false } } : {}) },
				serverInfo: { name: 'retainnote', version: packageVersion },
				instructions: panelReadOnly ? `${delegates ? 'RetainNote note and control tools' : 'Read-only RetainNote note and control tools'}. Start with search_pages for a title or phrase, list_pages with fields ["slug","title","description"] for a compact catalog, or control_list for live controls. Which note the author has open now in RetainNote (and the lines selected): control_read /pages/open — read it when they say "this page" / 「当前」「这篇」, instead of looking at the screen.${delegates ? ' Use delegate_to_agent, get_delegation_status and cancel_delegation to hand independent sub-tasks to other AIs of RetainNote. Use set_timer (list_timers, cancel_timer) to be reminded in this conversation later, instead of waiting in a turn. Use configure_chat_model for Pi, OpenCode, Claude Code or Codex. For an ACP agent such as Qwen Code, use agents.list and agents.set_model. Configuration writes require local confirmation.' : ''}${delegates ? ' To write notes call create_page, edit_page, edit_blocks, update_page, set_cell, set_row_props, edit_database, move_page, add_file and the others directly: RetainNote asks the author itself when this conversation\'s permission mode says so, which may take minutes; if they refuse, do not write it another way. Publishing and commits are only in the retainnote command, for when the author asks. Only if a tool is missing, use that command in your terminal.' : ' These tools only read pages: to create, change or publish a page use the retainnote command in your terminal (create-page, update-page, edit-page, edit-blocks, set-cell, set-row-props, edit-database; on Windows bin/retainnote.cmd or bin/retainnote.ps1 when bin/ is on PATH).'} Before writing a kind of block you do not know (molecules, callouts, video), call block_guide; use a built-in block rather than writing a widget, and never search RetainNote's source or install folder. Read the target page before editing. With the command: for new pages use retainnote create-page --title "Title" --body "@body.md". For an existing page with only frontmatter use retainnote update-page --slug SLUG --body "@body.md". For partial edits use retainnote edit-page --slug SLUG --edits "@edits.json". Use UTF-8 files and quote the whole @path, especially in PowerShell. Verify the write before reporting success. A database (数据库) is read with read_database.${modding ? ' To change RetainNote itself (a button, a card, its words, its look) when the author asks: mods_* tools (改装): mods_ui_map shows the slots on screen and their ids, mods_write writes a mod (the author is asked first), mods_check and mods_list say how it loaded, mods_undo undoes it. Never edit RetainNote\'s own code for that.' : ''}` : INSTRUCTIONS,
			});
		}
		case 'ping':
			return reply(id, {});
		case 'tools/list':
			return reply(id, { tools: [...tools, ...modsTools, ...modelSetupTools, ...(await listDelegationTools())].map((operation) => ({
				name: operation.name,
				description: operation.description,
				inputSchema: operation.input,
				...(operation.output ? { outputSchema: operation.output } : {}),
				...(ANNOTATIONS.has(operation.name) ? { annotations: ANNOTATIONS.get(operation.name) } : {}),
			})) });
		case 'resources/list': {
			if (!hasResources) return fail(id, -32601, '当前 MCP 连接没有开放笔记资源');
			const { cursor } = params ?? {};
			const offset = cursor ? decodeCollectionCursor(cursor) : 0;
			const notes = await (await operations()).listNotes();
			const selected = notes.slice(offset, offset + 100);
			const listed = selected.map((note) => ({ uri: note.uri, name: note.title, mimeType: 'text/markdown', description: note.description || undefined }));
			return reply(id, { resources: listed, ...(offset + selected.length < notes.length ? { nextCursor: encodeCollectionCursor(offset + selected.length) } : {}) });
		}
		case 'resources/templates/list':
			if (!hasResources) return fail(id, -32601, '当前 MCP 连接没有开放笔记资源');
			return reply(id, { resourceTemplates: [{ uriTemplate: 'note://{id}', name: 'RetainNote note', mimeType: 'text/markdown', description: 'A note addressed by its stable URI.' }] });
		case 'resources/read': {
			if (!hasResources) return fail(id, -32601, '当前 MCP 连接没有开放笔记资源');
			const note = await (await operations()).getNote({ uri: params?.uri });
			return reply(id, { contents: [{ uri: note.uri, mimeType: 'text/markdown', text: note.body }] });
		}
		case 'tools/call': {
			const delegation = delegates && (delegationTools ?? (await listDelegationTools())).find((entry) => entry.name === params?.name);
			if (delegation) {
				try {
					const { text, details } = await delegationRequest('call', { name: delegation.name, arguments: params?.arguments ?? {} }, DELEGATION_CALL_TIMEOUT);
					return reply(id, { content: [{ type: 'text', text: String(text ?? '') }], ...(details && typeof details === 'object' ? { structuredContent: details } : {}), isError: false });
				} catch (error) {
					const detail = { code: resultCode(error), message: error instanceof Error ? error.message : String(error) };
					return reply(id, { content: [{ type: 'text', text: JSON.stringify(detail) }], structuredContent: { error: detail }, isError: true });
				}
			}
			const modsTool = modsTools.find((entry) => entry.name === params?.name);
			const modelSetupTool = modelSetupTools.find((entry) => entry.name === params?.name);
			if (modsTool || modelSetupTool) {
				try {
					const result = await approvedSessionRequest(modsTool ? 'mods-tools/call' : 'chat-model-setup', { name: params.name, arguments: params.arguments ?? {} });
					const structured = result && typeof result === 'object' && !Array.isArray(result) ? result : { result };
					return reply(id, { content: [{ type: 'text', text: JSON.stringify(result ?? null, null, 2) }], structuredContent: structured, isError: false });
				} catch (error) {
					const detail = { code: resultCode(error), message: error instanceof Error ? error.message : String(error) };
					return reply(id, { content: [{ type: 'text', text: JSON.stringify(detail) }], structuredContent: { error: detail }, isError: true });
				}
			}
			const operation = tools.find((entry) => entry.name === params?.name);
			if (!operation) return fail(id, -32602, `没有这个工具：${params?.name}`);
			const args = params?.arguments ?? {};
			const missing = (operation.input.required ?? []).filter((key) => args[key] === undefined);
			const audited = operation.name === 'notes.create' || operation.name === 'notes.update';
			let currentOps;
			try {
				if (audited) currentOps = await operations();
				if (missing.length) throw Object.assign(new Error(`缺少参数：${missing.join('、')}`), { code: 'INVALID_ARGUMENTS', statusCode: 400 });
				if (noteWrites.has(operation.name)) await approvedSessionRequest('note-tools/allow', { name: operation.name, arguments: args });
				currentOps ??= await operations();
				const result = await operation.run(currentOps, args, id);
				if (audited) {
					const event = {
						time: new Date().toISOString(),
						operation: operation.name,
						outcome: 'success',
						resultCode: 'OK',
						requestId: safeRequestId(id),
						...auditIdentifiers(operation.name, args, result),
						...(idempotencyKeyDigest(args) ? { idempotencyKeyDigest: idempotencyKeyDigest(args) } : {}),
					};
					try {
						await auditFor(currentOps).record(event);
					} catch {
						writeStderrEvent({ type: 'retainnote.mcp.audit_write_failed', ...event, outcome: 'failure', resultCode: 'MCP_AUDIT_WRITE_FAILED' });
						throw Object.assign(new Error('MCP 审计写入失败'), { code: 'MCP_AUDIT_WRITE_FAILED', statusCode: 503 });
					}
				}
				const content = [{ type: 'text', text: JSON.stringify(result ?? null, null, 2) }];
				// An object goes as structured content too; a list is wrapped, as that must be an object.
				const structured = result && typeof result === 'object' ? (Array.isArray(result) ? { items: result } : result) : undefined;
				return reply(id, { content, ...(structured ? { structuredContent: structured } : {}), isError: false });
			} catch (error) {
				const detail = {
					code: resultCode(error),
					message: error instanceof Error ? error.message : String(error),
					...errorDetail(error),
				};
				if (audited) {
					const event = {
						time: new Date().toISOString(),
						operation: operation.name,
						outcome: 'failure',
						resultCode: detail.code,
						requestId: safeRequestId(id),
						...auditIdentifiers(operation.name, args),
						...(idempotencyKeyDigest(args) ? { idempotencyKeyDigest: idempotencyKeyDigest(args) } : {}),
					};
					if (currentOps) {
						try {
							await auditFor(currentOps).record(event);
						} catch {
						writeStderrEvent({ type: 'retainnote.mcp.audit_write_failed', ...event, resultCode: 'MCP_AUDIT_WRITE_FAILED' });
					}
					}
					writeStderrEvent({ type: 'retainnote.mcp.operation', ...event });
				}
				return reply(id, { content: [{ type: 'text', text: JSON.stringify(detail) }], structuredContent: { error: detail }, isError: true });
			}
		}
		default:
			// Notifications (initialized, cancelled) need no answer.
			if (isRequest) return fail(id, -32601, `不支持的方法：${method}`);
	}
}

function encodeCollectionCursor(offset) {
	return Buffer.from(JSON.stringify({ version: 1, offset })).toString('base64url');
}

function decodeCollectionCursor(cursor) {
	try {
		const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
		if (value.version !== 1 || !Number.isInteger(value.offset) || value.offset < 0 || value.offset > 1_000_000) throw new Error();
		return value.offset;
	} catch {
		throw Object.assign(new Error('资源分页游标无效'), { code: 'INVALID_CURSOR', statusCode: 400 });
	}
}

const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
	if (!line.trim()) return;
	let message;
	try {
		message = JSON.parse(line);
	} catch {
		return fail(null, -32700, '不是 JSON');
	}
	handle(message).catch((error) => {
		console.error(error);
		if (message?.id !== undefined) fail(message.id, -32603, error instanceof Error ? error.message : String(error));
	});
});
