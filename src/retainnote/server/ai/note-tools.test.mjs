import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { hintsOf, OPERATIONS } from '../../ops/operations.mjs';
import { RetainNoteApi } from '../api.mjs';
import { noteToolRoutes } from '../routes/note-tools.mjs';
import { DelegationAccess } from './delegation-access.mjs';
import { letWrite, NOTE_WRITES, noteLeave, noteWriteTitle, takesAway } from './note-tools.mjs';

const MCP = fileURLToPath(new URL('../../../../bin/retainnote-mcp.mjs', import.meta.url));

/** A conversation at work, in `mode`; `answers` what its author says, each time asked. */
function conversation(mode, answers = [], more = {}) {
	const asked = [];
	return {
		id: 'chat-a', state: 'running', modes: mode ? { currentModeId: mode } : null, configOptions: [], asked,
		askAuthor: async (card) => (asked.push(card), answers.shift() ?? false),
		...more,
	};
}
const atDesk = () => true;
const edit = { name: 'edit_page', args: { slug: 'a', old: 'x', new: 'y' }, atDesk };
const remove = { name: 'delete_page', args: { slug: 'a' }, atDesk };

test('a write goes by the conversation’s permission mode', async () => {
	for (const mode of ['bypassPermissions', 'agent-full-access']) {
		const session = conversation(mode);
		await letWrite(session, edit);
		await letWrite(session, remove);
		assert.equal(session.asked.length, 0, mode);
	}
	for (const mode of ['acceptEdits', 'auto', 'agent', 'workspace-write']) {
		const session = conversation(mode, [true]);
		await letWrite(session, edit);
		assert.equal(session.asked.length, 0, mode);
		await letWrite(session, remove);
		assert.equal(session.asked.length, 1, mode);
	}
	// A mode not known, or none, is asked: never taken for a free one.
	for (const mode of ['default', 'read-only', 'something-new', '']) {
		const session = conversation(mode, [true, false]);
		await letWrite(session, edit);
		await assert.rejects(letWrite(session, edit), /作者没有同意/u);
		assert.equal(session.asked.length, 2, mode);
	}
	// Said by its options, as some agents do.
	const chosen = conversation('default', [], { configOptions: [{ id: 'mode', category: 'mode', currentValue: 'bypassPermissions' }] });
	await letWrite(chosen, edit);
	assert.equal(chosen.asked.length, 0);
});

test('one that only reads, only plans, is at rest or is a 子 AI writes nothing, whatever its mode', async () => {
	for (const session of [conversation('plan', [true]), ...[{ readOnly: true }, { delegatedFrom: { id: 'x' } }, { state: 'idle' }].map((more) => conversation('bypassPermissions', [true], more))]) {
		await assert.rejects(letWrite(session, edit), (error) => error.statusCode === 403);
		assert.equal(session.asked.length, 0);
	}
	await assert.rejects(letWrite(conversation('bypassPermissions'), { ...edit, name: 'publish_page' }), (error) => error.statusCode === 404);
	// Not begun here: by its mode, never asked.
	await letWrite(conversation('acceptEdits'), { ...edit, atDesk: () => false });
	const away = conversation('default', [true]);
	await assert.rejects(letWrite(away, { ...edit, atDesk: () => false }), /不是作者在这台电脑上开始的/u);
	assert.equal(away.asked.length, 0);
	// The turn stopped while the author was asked.
	const stopped = conversation('default');
	stopped.askAuthor = async () => { stopped.state = 'idle'; return true; };
	await assert.rejects(letWrite(stopped, edit), (error) => error.statusCode === 403);
});

test('这个对话里都允许 lasts for the conversation, not for what takes away, nor for another', async () => {
	const session = conversation('default', ['always', true]);
	await letWrite(session, edit);
	assert.ok(session.asked[0].always);
	await letWrite(session, { name: 'create_page', args: { title: '新页' }, atDesk });
	assert.equal(session.asked.length, 1);
	await letWrite(session, remove);
	assert.equal(session.asked.length, 2);
	assert.equal(session.asked[1].always, undefined);
	await assert.rejects(letWrite(conversation('default'), edit));
});

test('what takes away is told from what adds, and the card says what is done to which page', () => {
	assert.deepEqual([
		takesAway('update_page', { slug: 'a', title: 'b' }), takesAway('update_page', { slug: 'a', body: '' }),
		takesAway('add_file', { slug: 'a' }), takesAway('add_file', { slug: 'a', replace: true }),
		takesAway('edit_blocks', { edits: [] }), takesAway('edit_blocks', { child_pages: 'trash' }),
		takesAway('edit_database', { ops: [{ op: 'add_row' }] }), takesAway('edit_database', { ops: [{ op: 'add_row' }, { op: 'remove_row' }] }),
		takesAway('edit_database', { ops: '[{"op":"remove_row"}]' }),
	], [false, true, false, true, false, true, false, true, true]);
	assert.match(noteWriteTitle('delete_page', { slug: 'hf', children: 'delete' }), /删除笔记和它下面的页面.*hf/u);
	assert.match(noteWriteTitle('move_blocks', { slug: 'a', to: 'b' }), /a → b/u);
	assert.doesNotMatch(noteWriteTitle('create_page', { title: '一\n二\u202e三' }), /[\n\u202e]/u);
	// Each says something, and each is an operation there is, that writes.
	for (const name of NOTE_WRITES) {
		assert.ok(noteWriteTitle(name, {}), name);
		assert.equal(hintsOf(name).readOnlyHint, false, name);
		assert.ok(OPERATIONS.some((operation) => operation.name === name), name);
	}
	for (const name of ['publish_page', 'commit_page', 'remove_repo']) assert.equal(NOTE_WRITES.has(name), false, name);
});

test('the leave an agent asks itself for these is given, for ours only', () => {
	const options = [{ optionId: 'always', kind: 'allow_always' }, { optionId: 'yes', kind: 'allow_once' }];
	assert.equal(noteLeave({ title: 'mcp__retainnote__edit_page' }, options), 'yes');
	assert.equal(noteLeave({ toolCallId: 'c1' }, options, { title: 'mcp.retainnote.create_page' }), 'yes');
	for (const title of ['mcp__other__edit_page', 'edit_page', 'mcp__retainnote__control_invoke', 'mcp__retainnote__edit_page; rm -rf x']) assert.equal(noteLeave({ title }, options), null, title);
	assert.equal(noteLeave({ title: 'mcp__retainnote__edit_page', _meta: { claudeCode: { mcpServer: { name: 'other' } } } }, options), null);
});

test('the panel’s MCP writes a note once it may, and nothing when refused, with a wrong token or with no RetainNote', async (t) => {
	const base = await mkdtemp(join(tmpdir(), 'retainnote-note-tools-'));
	t.after(() => rm(base, { recursive: true, force: true }));
	const blog = join(base, 'blog');
	await mkdir(blog);
	const access = new DelegationAccess();
	const session = conversation('default', [true, true, false]);
	const api = new RetainNoteApi();
	noteToolRoutes(api, { delegationAccess: access, isDesktopTurn: () => true, conversations: { get: () => session } });
	const server = createServer((request, response) => void api.handle(request, response).then((handled) => { if (!handled) response.writeHead(404).end(); }));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.close(); server.closeAllConnections(); });
	const url = `http://127.0.0.1:${server.address().port}`;
	const start = (env = {}) => {
		const child = spawn(process.execPath, [MCP], {
			env: { ...process.env, RETAINNOTE_BLOG_DIR: blog, RETAINNOTE_NOTES_DIR: base, RETAINNOTE_MCP_PANEL_READ_ONLY: '1', RETAINNOTE_URL: url, RETAINNOTE_CONVERSATION: 'chat-a', RETAINNOTE_DELEGATION_TOKEN: access.tokenOf('chat-a'), ...env },
			stdio: ['pipe', 'pipe', 'ignore'],
		});
		t.after(() => child.kill());
		const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
		let id = 0;
		return async (method, params) => {
			child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: id += 1, method, params })}\n`);
			return JSON.parse((await lines.next()).value).result;
		};
	};
	const ask = start();
	const call = (name, args, by = ask) => by('tools/call', { name, arguments: args });
	const names = (await ask('tools/list')).tools.map(({ name }) => name);
	for (const name of NOTE_WRITES) assert.ok(names.includes(name), name);
	for (const name of ['publish_page', 'commit_page', 'remove_repo']) assert.equal(names.includes(name), false, name);

	const file = join(blog, 'fresh', 'index.md');
	assert.equal((await call('create_page', { title: '新页', slug: 'fresh', body: '第一版。' })).isError, false);
	assert.match(readFileSync(file, 'utf8'), /第一版。/u);
	assert.equal((await call('edit_page', { slug: 'fresh', old: '第一版', new: '第二版' })).isError, false);
	const kept = readFileSync(file, 'utf8');
	assert.match(kept, /第二版。/u);
	assert.equal(session.asked.length, 2);

	const no = await call('edit_page', { slug: 'fresh', old: '第二版', new: '第三版' });
	assert.equal(no.isError, true);
	assert.match(no.content[0].text, /作者没有同意/u);
	assert.equal((await call('edit_page', { slug: 'fresh', old: '第二版', new: '第三版' }, start({ RETAINNOTE_DELEGATION_TOKEN: access.tokenOf('chat-b') }))).isError, true);
	assert.equal((await call('create_page', { title: 'x', slug: 'x' }, start({ RETAINNOTE_URL: 'http://127.0.0.1:9' }))).isError, true);
	assert.equal(readFileSync(file, 'utf8'), kept);
	assert.equal(existsSync(join(blog, 'x')), false);
	// From another device, passed on by the RetainNote: never.
	const remote = await fetch(`${url}/api/retainnote/note-tools/allow`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-retainnote-remote': '1', 'x-retainnote-delegation-token': access.tokenOf('chat-a') }, body: JSON.stringify({ conversation: 'chat-a', name: 'edit_page', arguments: {} }) });
	assert.equal(remote.status, 403);
});
