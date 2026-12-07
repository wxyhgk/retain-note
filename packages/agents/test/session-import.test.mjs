// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/import/import.test.mjs and
// src/lib/import/importFixtures.test.mjs, MIT License, Copyright (c) 2026 ReinAgent Contributors. The sessions in
// fixtures/session-home are ReinAgent's fixtures (made up, of no one's; ReinAgent took them from Wake's tests, MIT).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ChatStore } from '../chat-store.mjs';
import { chatItemsOf, importedChatId, nodeImportDb, nodeImportFs, scanSessions, sessionRoots, SessionImport, toolKindOf } from '../session-import.mjs';
import { createClaudeImporter, createCodexImporter, createOpencodeImporter, createOpencodeSqliteImporter, createPiImporter, piBranch } from '../session-importers.mjs';

const FIXTURE_HOME = join(import.meta.dirname, 'fixtures', 'session-home');
const roots = sessionRoots({ home: FIXTURE_HOME, own: false });

/** The files as a map of their paths to what is in them (a folder: the paths that begin with it). */
function memoryFs(files) {
	return {
		async readText(path) {
			return Object.hasOwn(files, path) ? files[path] : null;
		},
		async listDir(path) {
			const prefix = `${path.replace(/\/+$/u, '')}/`;
			return [...new Set(Object.keys(files).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length).split('/')[0]))];
		},
		async readEnds(path, headLen, tailLen) {
			const full = await this.readText(path);
			if (full == null) return null;
			const total = full.length;
			let head = full.slice(0, Math.min(headLen, total));
			if (head.length < total) head = head.slice(0, head.lastIndexOf('\n') + 1);
			let tail = total > head.length ? full.slice(Math.max(0, total - tailLen)) : '';
			if (total - tail.length > 0) tail = tail.slice(tail.indexOf('\n') + 1);
			return { head, tail, totalBytes: total, mtimeMs: 1700000000000 };
		},
		async readRange(path, offset, length) {
			const full = await this.readText(path);
			return full == null ? null : full.slice(offset, offset + length);
		},
	};
}

const lines = (...entries) => entries.map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry))).join('\n');

test('Claude Code: the title, folder, model found; tool_use paired with its tool_result; its own lines left out', async () => {
	const fs = memoryFs({
		'/h/.claude/projects/p1/session-abc.jsonl': lines(
			{ type: 'user', timestamp: '2024-05-01T10:00:00Z', cwd: '/work/demo', message: { role: 'user', content: [{ type: 'text', text: '<system-reminder>noise</system-reminder>' }] } },
			{ type: 'user', timestamp: '2024-05-01T10:00:05Z', message: { role: 'user', content: '帮我看下这个 bug' } },
			{ type: 'assistant', timestamp: '2024-05-01T10:00:10Z', message: { role: 'assistant', model: 'claude-sonnet-4', content: [{ type: 'text', text: '我先读文件' }, { type: 'tool_use', id: 'tu1', name: 'read_file', input: { path: 'a.ts' } }] } },
			{ type: 'user', timestamp: '2024-05-01T10:00:15Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'file contents' }] } },
			{ type: 'assistant', timestamp: '2024-05-01T10:00:20Z', message: { role: 'assistant', content: '修好了' } },
			{ type: 'assistant', isSidechain: true, message: { role: 'assistant', content: 'sidechain noise' } },
		),
	});
	const importer = createClaudeImporter(fs, '/h/.claude/projects');
	const [summary, ...more] = await importer.scan();
	assert.equal(more.length, 0);
	assert.equal(summary.externalId, 'session-abc');
	assert.equal(summary.title, '帮我看下这个 bug');
	assert.equal(summary.projectPath, '/work/demo');
	assert.equal(summary.model, 'claude-sonnet-4');
	assert.equal(summary.messageCount, 5);
	const { messages } = await importer.convert(summary);
	assert.deepEqual(messages.map((message) => message.role), ['user', 'assistant', 'tool', 'assistant']);
	assert.equal(messages[2].toolName, 'read_file');
	assert.equal(messages[2].toolArgs.path, 'a.ts');
	assert.equal(messages[2].content, 'file contents');
});

test('Claude Code fixtures: the title the author gave first; the host’s lines, side chains, compaction, unknown lines left out; only pictures: left out; none of the author’s words: not listed', async () => {
	const importer = createClaudeImporter(nodeImportFs, roots.claude);
	const summaries = await importer.scan();
	assert.deepEqual(summaries.map((summary) => summary.externalId).sort(), ['11111111-aaaa-bbbb-cccc-000000000001', '44444444-aaaa-bbbb-cccc-000000000004']);
	const main = summaries.find((summary) => summary.externalId.startsWith('1111'));
	assert.equal(main.title, 'QR login revamp');
	assert.equal(main.projectPath, '/Users/tester/Github/wakefx');
	assert.equal(main.model, 'claude-opus-4-1');
	const { messages } = await importer.convert(main);
	assert.deepEqual(messages.map((message) => message.role), ['user', 'assistant', 'tool', 'assistant']);
	assert.match(messages[0].content, /二维码扫描登录/u);
	assert.equal(messages[2].toolName, 'Read');
	assert.match(messages[3].content, /已完成/u);
	const pictures = await importer.convert(summaries.find((summary) => summary.externalId.startsWith('4444')));
	assert.deepEqual(pictures.messages.map((message) => message.role), ['user', 'assistant']);
});

test('Claude Code: a large file listed from its head and tail (its count not known), its title given at the end found', async () => {
	const pad = { type: 'progress', data: 'x'.repeat(1024) };
	const fs = memoryFs({
		'/h/p/big.jsonl': lines(
			{ type: 'user', timestamp: '2024-05-01T10:00:00Z', cwd: '/work/big', message: { role: 'user', content: '开头的问题' } },
			...Array.from({ length: 6000 }, () => pad),
			{ type: 'assistant', timestamp: '2024-05-02T10:00:00Z', message: { role: 'assistant', model: 'm', content: '最后' } },
			{ type: 'custom-title', customTitle: '改过的名字' },
		),
	});
	const [summary] = await createClaudeImporter(fs, '/h').scan();
	assert.equal(summary.title, '改过的名字');
	assert.equal(summary.messageCount, null);
	assert.equal(summary.updatedAt, '2024-05-02T10:00:00.000Z');
});

test('Codex: both forms read, function_call paired with its output, its own context left out; its model from the turn context', async () => {
	const fs = memoryFs({
		'/h/.codex/sessions/2024/06/01/roll-1.jsonl': lines(
			{ timestamp: '2024-06-01T08:00:00Z', type: 'session_meta', payload: { id: 'cx-new', cwd: '/repo/x', timestamp: '2024-06-01T08:00:00Z' } },
			{ timestamp: '2024-06-01T08:00:00Z', type: 'turn_context', payload: { model: 'gpt-5.2-codex' } },
			{ timestamp: '2024-06-01T08:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md\nrules here' }] } },
			{ timestamp: '2024-06-01T08:00:02Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'fix the test' }] } },
			{ timestamp: '2024-06-01T08:00:03Z', type: 'response_item', payload: { type: 'function_call', call_id: 'c1', name: 'shell', arguments: '{"cmd":"ls"}' } },
			{ timestamp: '2024-06-01T08:00:04Z', type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: 'a.ts\nb.ts' } },
			{ timestamp: '2024-06-01T08:00:05Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done' }] } },
		),
		'/h/.codex/sessions/2024/05/01/roll-2.jsonl': lines({ id: 'cx-old', timestamp: '2024-05-01T09:00:00Z', cwd: '/repo/y' }, { timestamp: '2024-05-01T09:00:01Z', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello codex' }] }),
	});
	const importer = createCodexImporter(fs, '/h/.codex/sessions');
	const byId = new Map((await importer.scan()).map((summary) => [summary.externalId, summary]));
	assert.equal(byId.size, 2);
	assert.equal(byId.get('cx-new').title, 'fix the test');
	assert.equal(byId.get('cx-new').model, 'gpt-5.2-codex');
	assert.equal(byId.get('cx-old').title, 'hello codex');
	assert.equal(byId.get('cx-old').projectPath, '/repo/y');
	const { messages } = await importer.convert(byId.get('cx-new'));
	assert.deepEqual(messages.map((message) => message.role), ['user', 'tool', 'assistant']);
	assert.equal(messages[1].toolName, 'shell');
	assert.equal(messages[1].toolArgs.cmd, 'ls');
	assert.equal(messages[1].content, 'a.ts\nb.ts');
});

test('Codex: a file over 5 MB listed from its head, read on for its title, and its tail; its count not known', async () => {
	const fs = memoryFs({
		'/h/s/2024/07/01/big.jsonl': lines(
			{ timestamp: '2024-07-01T08:00:00Z', type: 'session_meta', payload: { id: 'cx-big', cwd: '/repo/big', timestamp: '2024-07-01T08:00:00Z' } },
			'x'.repeat(6 * 1024 * 1024),
			{ timestamp: '2024-07-01T08:59:00Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'deep title' }] } },
		),
	});
	const [summary] = await createCodexImporter(fs, '/h/s').scan();
	assert.equal(summary.externalId, 'cx-big');
	assert.equal(summary.title, 'deep title');
	assert.equal(summary.messageCount, null);
});

test('Codex fixtures: each with words of the author’s listed (not one of only its own context), read with what was said', async () => {
	const importer = createCodexImporter(nodeImportFs, roots.codex);
	const summaries = await importer.scan();
	assert.deepEqual(summaries.map((summary) => summary.externalId.slice(0, 4)).sort(), ['2222', '3333', '5555']);
	for (const summary of summaries) {
		const { messages } = await importer.convert(summary);
		assert.ok(messages.some((message) => message.role === 'user' || message.role === 'assistant'), summary.externalId);
	}
	assert.equal(summaries.find((summary) => summary.externalId.startsWith('2222')).model, 'gpt-5.2-codex');
});

test('pi: the session’s name its title; toolCall paired with its toolResult; the fixture read', async () => {
	const fs = memoryFs({
		'/h/s/d1/pi-1.jsonl': lines(
			{ type: 'session', id: 'pi-1', cwd: '/work/pi', timestamp: '2024-04-01T12:00:00Z' },
			{ type: 'session_info', name: '周报整理' },
			{ type: 'message', timestamp: '2024-04-01T12:00:05Z', message: { role: 'user', content: '整理这份周报' } },
			{ type: 'message', timestamp: '2024-04-01T12:00:10Z', message: { role: 'assistant', provider: 'anthropic', model: 'claude-sonnet-4', content: [{ type: 'toolCall', id: 'tc1', name: 'read', arguments: { path: 'w.md' } }] } },
			{ type: 'message', timestamp: '2024-04-01T12:00:15Z', message: { role: 'toolResult', toolCallId: 'tc1', toolName: 'read', isError: false, content: 'weekly report text' } },
		),
	});
	const importer = createPiImporter(fs, '/h/s');
	const [summary] = await importer.scan();
	assert.equal(summary.title, '周报整理');
	assert.equal(summary.model, 'claude-sonnet-4');
	const converted = await importer.convert(summary);
	assert.equal(converted.session.providerId, 'anthropic');
	assert.deepEqual(converted.messages.map((message) => [message.role, message.toolName]), [['user', undefined], ['tool', 'read']]);
	assert.equal(converted.messages[1].toolArgs.path, 'w.md');

	const fixture = createPiImporter(nodeImportFs, roots.pi);
	const [kept] = await fixture.scan();
	assert.equal(kept.externalId, '66666666-aaaa-bbbb-cccc-000000000006');
	assert.equal(kept.model, 'gpt-5.5');
	assert.deepEqual((await fixture.convert(kept)).messages.map((message) => message.role), ['user', 'tool', 'assistant']);
});

test('pi: a session gone back in shows the branch it is on, not the turns left behind; one in pi’s sessions folder itself found too', async () => {
	const fs = memoryFs({
		'/h/s/flat.jsonl': lines(
			{ type: 'session', version: 3, id: 'pi-2', cwd: '/work', timestamp: '2024-04-01T12:00:00Z' },
			{ type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: '第一问' } },
			{ type: 'message', id: 'a1', parentId: 'u1', message: { role: 'assistant', content: [{ type: 'text', text: '第一答' }] } },
			{ type: 'message', id: 'u2', parentId: 'a1', message: { role: 'user', content: '退回去的问题' } },
			{ type: 'message', id: 'a2', parentId: 'u2', message: { role: 'assistant', content: [{ type: 'text', text: '退回去的回答' }] } },
			{ type: 'message', id: 'u3', parentId: 'a1', message: { role: 'user', content: '改过的问题' } },
			{ type: 'message', id: 'a3', parentId: 'u3', message: { role: 'assistant', content: [{ type: 'text', text: '改过的回答' }] } },
		),
	});
	const importer = createPiImporter(fs, '/h/s');
	const [summary] = await importer.scan();
	assert.equal(summary.messageCount, 4);
	assert.deepEqual((await importer.convert(summary)).messages.map((message) => message.content), ['第一问', '第一答', '改过的问题', '改过的回答']);
	assert.deepEqual(piBranch([{ type: 'message', message: {} }]).length, 1, 'an old one with no tree: all of it');
});

test('OpenCode: its folders (subagents left out), and its SQLite of both generations', async () => {
	const files = memoryFs({
		'/d/opencode/storage/session/p1/ses_a.json': JSON.stringify({ id: 'ses_a', title: '旧版会话', directory: '/work/oc', time: { created: 1786000000000, updated: 1786000100000 } }),
		'/d/opencode/storage/session/p1/ses_child.json': JSON.stringify({ id: 'ses_child', parentID: 'ses_a', title: '子代理' }),
		'/d/opencode/storage/message/ses_a/m1.json': JSON.stringify({ id: 'm1', role: 'user', time: { created: 1786000000000 } }),
		'/d/opencode/storage/message/ses_a/m2.json': JSON.stringify({ id: 'm2', role: 'assistant', modelID: 'kimi', providerID: 'moonshot', time: { created: 1786000050000 } }),
		'/d/opencode/storage/message/ses_child/m9.json': JSON.stringify({ id: 'm9', role: 'user' }),
		'/d/opencode/storage/part/m1/p1.json': JSON.stringify({ id: 'p1', type: 'text', text: '旧版的问题' }),
		'/d/opencode/storage/part/m2/p1.json': JSON.stringify({ id: 'p1', type: 'text', text: '旧版的回答' }),
		'/d/opencode/storage/part/m2/p2.json': JSON.stringify({ id: 'p2', type: 'tool', tool: 'bash', callID: 'c1', state: { status: 'completed', input: { command: 'ls' }, output: 'a.txt' } }),
	});
	const folders = createOpencodeImporter(files, '/d/opencode');
	const [summary, ...more] = await folders.scan();
	assert.equal(more.length, 0);
	assert.equal(summary.title, '旧版会话');
	const converted = await folders.convert(summary);
	assert.equal(converted.session.modelId, 'kimi');
	assert.deepEqual(converted.messages.map((message) => message.role), ['user', 'assistant', 'tool']);

	const folder = await mkdtemp(join(tmpdir(), 'opencode-'));
	try {
		const { DatabaseSync } = await import('node:sqlite');
		const made = new DatabaseSync(join(folder, 'opencode.db'));
		made.exec(`
			CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, directory TEXT, title TEXT);
			CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
			CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
			CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
			INSERT INTO session VALUES ('ses_v1', 'p1', NULL, '/work/a', 'v1 会话');
			INSERT INTO message VALUES ('mm1', 'ses_v1', 1786000001000, 1786000002000, '{"role":"user","time":{"created":1786000001000}}');
			INSERT INTO message VALUES ('mm2', 'ses_v1', 1786000003000, 1786000004000, '{"role":"assistant","modelID":"glm","time":{"created":1786000003000}}');
			INSERT INTO part VALUES ('pp1', 'mm1', 'ses_v1', 1, 1, '{"type":"text","text":"v1 的问题"}');
			INSERT INTO part VALUES ('pp2', 'mm2', 'ses_v1', 1, 1, '{"type":"text","text":"先看看"}');
			INSERT INTO part VALUES ('pp3', 'mm2', 'ses_v1', 1, 1, '{"type":"tool","tool":"read","callID":"c1","state":{"input":{"filePath":"/work/a/x.md"},"output":"内容"}}');
			INSERT INTO session VALUES ('ses_v2', 'p1', NULL, '/work/b', 'v2 会话');
			INSERT INTO session_message VALUES ('sm1', 'ses_v2', 'user', 1, 1786000100000, 1786000100000, '{"text":"v2 的问题","time":{"created":1786000100000}}');
			INSERT INTO session_message VALUES ('sm2', 'ses_v2', 'assistant', 2, 1786000200000, 1786000200000, '{"content":[{"type":"text","text":"v2 的回答"}],"time":{"created":1786000200000}}');
			INSERT INTO session VALUES ('ses_child', 'p1', 'ses_v1', '/work/a', '子代理');
		`);
		made.close();
		const db = nodeImportDb();
		try {
			const sqlite = createOpencodeSqliteImporter(db, folder);
			const byId = new Map((await sqlite.scan()).map((entry) => [entry.externalId, entry]));
			assert.deepEqual([...byId.keys()].sort(), ['ses_v1', 'ses_v2']);
			assert.equal(byId.get('ses_v1').model, 'glm');
			assert.ok(byId.get('ses_v1').createdAt.startsWith('2026-08-06'), 'its times from its messages');
			assert.deepEqual((await sqlite.convert(byId.get('ses_v1'))).messages.map((message) => message.role), ['user', 'assistant', 'tool']);
			assert.deepEqual((await sqlite.convert(byId.get('ses_v2'))).messages.map((message) => message.content), ['v2 的问题', 'v2 的回答']);
		} finally {
			await db.close();
		}
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

test('all found under the roots, the latest first; the files read whole lines at their ends', async () => {
	const { sessions } = await scanSessions({ roots });
	assert.deepEqual([...new Set(sessions.map((session) => session.source))].sort(), ['claude-code', 'codex', 'pi']);
	assert.deepEqual(sessions.map((session) => session.updatedAt), sessions.map((session) => session.updatedAt).sort().reverse());

	const folder = await mkdtemp(join(tmpdir(), 'ends-'));
	try {
		await writeFile(join(folder, 'a.jsonl'), 'first line\nsecond line\nthird line\n');
		const ends = await nodeImportFs.readEnds(join(folder, 'a.jsonl'), 14, 12);
		assert.deepEqual([ends.head, ends.tail, ends.totalBytes], ['first line\n', 'third line\n', 34]);
		assert.equal(await nodeImportFs.readRange(join(folder, 'a.jsonl'), 11, 6), 'second');
		assert.equal(await nodeImportFs.readText(join(folder, 'none')), null);
		assert.deepEqual(await nodeImportFs.listDir(join(folder, 'none')), []);
	} finally {
		await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

test('a session as a conversation’s items: the author’s words, the answers, each tool a step of its kind, done or failed', () => {
	const items = chatItemsOf([
		{ role: 'user', content: ' 问题 ' },
		{ role: 'assistant', content: '回答' },
		{ role: 'tool', content: 'ok', toolName: 'Bash', toolArgs: { command: 'ls -la' } },
		{ role: 'tool', content: 'x'.repeat(20_000), toolName: 'Read', toolArgs: { file_path: '/w/a.md' }, isError: true },
		{ role: 'assistant', content: '  ' },
	]);
	assert.deepEqual(items.map((item) => item.kind), ['user', 'message', 'tool', 'tool']);
	assert.equal(items[0].text, '问题');
	assert.deepEqual([items[2].title, items[2].toolKind, items[2].status, items[2].output], ['ls -la', 'execute', 'completed', 'ok']);
	assert.deepEqual([items[3].title, items[3].toolKind, items[3].status, items[3].locations], ['Read /w/a.md', 'read', 'failed', [{ path: '/w/a.md' }]]);
	assert.equal(items[3].output.length, 10_001);
	assert.deepEqual(['shell', 'exec_command', 'Grep', 'apply_patch', 'WebFetch', 'TodoWrite', 'mystery'].map(toolKindOf), ['execute', 'execute', 'search', 'edit', 'fetch', 'edit', 'other']);
});

test('imported: a conversation of chats/ with an id of where it came from, linked to its agent’s session where it was had; again: the same one, not another; the store’s own not listed', async () => {
	const notes = await mkdtemp(join(tmpdir(), 'session-import-'));
	try {
		const store = new ChatStore(join(notes, 'chats'));
		const agents = { 'claude-code': { id: 'claude', name: 'Claude', own: true }, codex: { id: 'codex', name: 'Codex', own: true }, pi: { id: 'pi', name: 'pi', own: true } };
		// One the store had in the panel, with Codex: its session not listed.
		await store.save({ id: 'chat-20260101-000000', agent: { id: 'codex', name: 'Codex' }, acpSessionId: '33333333-aaaa-bbbb-cccc-000000000003', cwd: notes, slug: null, title: '面板里的', created: '2026-01-01', updated: '2026-01-01', service: null, configOptions: [], items: [{ kind: 'user', id: 'u', text: '你好' }], pageThrough: 'u' });
		const sessions = new SessionImport({ store, roots, agents, cwd: notes, leftOut: (summary) => summary.title.startsWith('QR') });
		const listed = await sessions.list();
		const keys = listed.sessions.map((session) => `${session.source}:${session.externalId}`);
		assert.ok(!keys.includes('codex:33333333-aaaa-bbbb-cccc-000000000003'), 'the store’s own');
		assert.ok(!keys.includes('claude-code:11111111-aaaa-bbbb-cccc-000000000001'), 'left out by the host');
		assert.ok(keys.includes('pi:66666666-aaaa-bbbb-cccc-000000000006'));
		assert.ok(listed.sessions.every((session) => session.imported === null && !('filePath' in session)));

		const picked = [{ source: 'pi', externalId: '66666666-aaaa-bbbb-cccc-000000000006' }, { source: 'codex', externalId: '22222222-aaaa-bbbb-cccc-000000000002' }];
		const first = await sessions.import(picked);
		assert.deepEqual(first.conversations.map((entry) => entry.imported), [true, true]);
		const [pi, codex] = first.conversations.map((entry) => entry.id);
		assert.equal(pi, importedChatId('pi', '66666666-aaaa-bbbb-cccc-000000000006', '2026-08-06T10:00:00.000Z'));
		assert.match(pi, /^chat-20260806-100000-\d{8}$/u);
		const record = await store.read(pi);
		assert.deepEqual(record.agent, { id: 'pi', name: 'pi' });
		// The folder it was had in is not on this machine: gone on with here, told the gist (no session to load).
		assert.equal(record.acpSessionId, null);
		assert.equal(record.cwd, notes);
		assert.equal(record.named, true);
		assert.deepEqual(record.items.map((item) => item.kind), ['user', 'tool', 'message']);
		assert.equal(record.items[1].title, 'rg useEffect src/');
		assert.equal(record.pageThrough, record.items.at(-1).id);
		assert.deepEqual(record.imported, { from: 'pi', session: '66666666-aaaa-bbbb-cccc-000000000006', model: 'gpt-5.5' });
		const page = readFileSync(store.page(pi), 'utf8');
		assert.match(page, /> Pi 查一下二维码组件的 useEffect\(\) 清理/u);
		assert.match(page, /找到泄漏点/u);
		assert.equal((await store.read(codex)).items.filter((item) => item.kind === 'tool').length, 1);

		// Again: the same ones, as they are (gone on with since, perhaps), nothing added.
		await store.save({ ...record, items: [...record.items, { kind: 'user', id: 'later', text: '接着说的' }] });
		const again = await sessions.import(picked);
		assert.deepEqual(again.conversations, [{ id: pi, title: record.title, imported: false }, { id: codex, title: (await store.read(codex)).title, imported: false }]);
		assert.equal((await store.read(pi)).items.at(-1).text, '接着说的');
		assert.equal((await store.list()).length, 3);
		const after = await sessions.list();
		assert.equal(after.sessions.find((session) => session.externalId.startsWith('6666')).imported, pi);
		// When it began read otherwise now (another id for it): still the one imported, by where it came from.
		sessions.found.get('pi:66666666-aaaa-bbbb-cccc-000000000006').createdAt = '2030-01-01T00:00:00.000Z';
		assert.deepEqual((await sessions.import([picked[0]])).conversations, [{ id: pi, title: record.title, imported: false }]);
	} finally {
		await rm(notes, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

test('a failed page write can be retried from the saved record after reopening the importer', async (t) => {
	const notes = await mkdtemp(join(tmpdir(), 'session-import-'));
	t.after(() => rm(notes, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const store = new ChatStore(join(notes, 'chats'));
	const agents = { pi: { id: 'pi', name: 'pi', own: true } };
	const makeImporter = () => new SessionImport({ store, roots, agents, cwd: notes });
	const first = makeImporter();
	const [source] = (await first.list()).sessions;
	const picked = [{ source: source.source, externalId: source.externalId }];
	const id = importedChatId(source.source, source.externalId, source.createdAt);
	const page = store.page(id);
	await mkdir(page, { recursive: true });

	await assert.rejects(first.import(picked));
	const saved = await store.read(id);
	await rm(page, { recursive: true });

	const reopened = makeImporter();
	assert.equal((await reopened.list()).sessions[0].imported, null);
	const [retry, repeated] = await Promise.all([reopened.import(picked), reopened.import(picked)]);
	assert.deepEqual(retry.conversations, [{ id, title: saved.title, imported: true }]);
	assert.deepEqual(repeated.conversations, [{ id, title: saved.title, imported: false }]);
	assert.match(await readFile(page, 'utf8'), /找到泄漏点/u);
	assert.deepEqual(await store.list(), [saved]);
	assert.equal((await reopened.list()).sessions[0].imported, id);

	const edited = '用户编辑过的内容\n';
	await writeFile(page, edited);
	await reopened.import(picked);
	assert.equal(await readFile(page, 'utf8'), edited);
});

test('imported where the folder it was had in is there: linked to its agent’s session, gone on with there; OpenCode’s with the agent given for it, not linked', async () => {
	const home = await mkdtemp(join(tmpdir(), 'session-home-'));
	try {
		const project = join(home, 'project');
		await mkdir(join(home, '.pi', 'agent', 'sessions', 'p'), { recursive: true });
		await mkdir(project);
		await writeFile(join(home, '.pi', 'agent', 'sessions', 'p', 's.jsonl'), lines({ type: 'session', version: 3, id: 'pi-here', cwd: project, timestamp: '2026-08-06T10:00:00.000Z' }, { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: '在这里' } }));
		await mkdir(join(home, '.local', 'share', 'opencode', 'storage', 'session', 'p'), { recursive: true });
		await writeFile(join(home, '.local', 'share', 'opencode', 'storage', 'session', 'p', 'ses.json'), JSON.stringify({ id: 'ses_x', title: 'OpenCode 的', directory: project, time: { created: 1786000000000 } }));
		await mkdir(join(home, '.local', 'share', 'opencode', 'storage', 'message', 'ses_x'), { recursive: true });
		await writeFile(join(home, '.local', 'share', 'opencode', 'storage', 'message', 'ses_x', 'm1.json'), JSON.stringify({ id: 'm1', role: 'user', time: { created: 1786000000000 } }));
		await mkdir(join(home, '.local', 'share', 'opencode', 'storage', 'part', 'm1'), { recursive: true });
		await writeFile(join(home, '.local', 'share', 'opencode', 'storage', 'part', 'm1', 'p1.json'), JSON.stringify({ type: 'text', text: 'OpenCode 的问题' }));
		const store = new ChatStore(join(home, 'chats'));
		const sessions = new SessionImport({ store, roots: sessionRoots({ home, own: false }), agents: { pi: { id: 'pi', name: 'pi', own: true }, opencode: { id: 'pi', name: 'pi' } }, cwd: join(home, 'notes') });
		const listed = await sessions.list();
		assert.deepEqual(listed.sessions.map((session) => session.source).sort(), ['opencode', 'pi']);
		const { conversations } = await sessions.import(listed.sessions.map(({ source, externalId }) => ({ source, externalId })));
		const records = await Promise.all(conversations.map((entry) => store.read(entry.id)));
		const pi = records.find((record) => record.imported.from === 'pi');
		assert.deepEqual([pi.acpSessionId, pi.cwd], ['pi-here', project]);
		const opencode = records.find((record) => record.imported.from === 'opencode');
		assert.deepEqual([opencode.agent.id, opencode.acpSessionId, opencode.cwd], ['pi', null, project]);
		assert.ok(existsSync(store.page(opencode.id)));
		await assert.rejects(sessions.import([{ source: 'pi', externalId: 'none' }]), /没有找到这个对话/u);
		// One that cannot be among those that can: the others imported, it said.
		const some = await sessions.import([{ source: 'pi', externalId: 'none' }, { source: 'pi', externalId: 'pi-here' }]);
		assert.deepEqual(some.conversations.map((entry) => entry.imported), [false]);
		assert.deepEqual(some.failed.map((entry) => entry.key), ['pi:none']);
	} finally {
		await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});
