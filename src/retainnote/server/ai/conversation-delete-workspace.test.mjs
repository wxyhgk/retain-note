import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';
import { createChatWorkspace } from './chat-workspaces.mjs';
import { workspaceCheckpoints } from './workspace-checkpoints.mjs';

// A conversation deleted takes its own working folder (and the turns kept of it) with it, but never one another
// conversation still works in: one made from it (另开对话) shares its folder, as a 子 AI shares its parent's.

const agent = { id: 'claude', name: 'Claude' };

test('deleting a conversation made from another (另开对话), or the one it was made from, leaves the folder they share and its turns; the last one takes them', async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'retainnote-delete-shared-workspace-')));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const store = new ChatStore(join(root, 'chats'));
	const keptOf = workspaceCheckpoints(blogRoot);
	const conversations = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store, workspaceCheckpoints: keptOf });
	t.after(() => conversations.closeAll());
	const api = new RetainNoteApi();
	conversationRoutes(api, { blogRoot, conversations, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const remove = async (id) => assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/retainnote/conversations/${id}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 200);

	/** A conversation kept in chats/, in a folder of its own with a file in it and a turn kept; and one made from it. */
	const made = async () => {
		const cwd = await createChatWorkspace(blogRoot);
		await writeFile(join(cwd, 'result.txt'), '算完了\n');
		const kept = keptOf(cwd);
		const tree = await kept.take();
		const id = store.newId();
		const items = [{ kind: 'user', id: 'u', text: '算一下', workspaceCheckpoint: tree }, { kind: 'message', id: 'm', text: '算完了' }];
		await mkdir(join(store.root, id, 'ai'), { recursive: true });
		await writeFile(join(store.root, id, 'ai', 'conversation.json'), JSON.stringify({ agent, cwd, title: '计算', created: '2026-12-07T00:00:00.000Z', items }));
		const fork = await conversations.fork(id, 'm');
		assert.equal(JSON.parse(await readFile(join(store.root, fork.id, 'ai', 'conversation.json'), 'utf8')).cwd, cwd, 'one made from it works in the same folder');
		return { id, fork: fork.id, cwd, gitDir: kept.gitDir };
	};
	const there = ({ cwd, gitDir }) => existsSync(join(cwd, 'result.txt')) && existsSync(gitDir);

	// The one made from it deleted: the folder and its turns still the first one's.
	const first = await made();
	await remove(first.fork);
	assert.equal(there(first), true);
	assert.equal(existsSync(join(store.root, first.fork)), false);
	// Then the first one: nobody works there now, it goes.
	await remove(first.id);
	assert.equal(existsSync(first.cwd), false);
	assert.equal(existsSync(first.gitDir), false);

	// The other way round: the first one deleted, the one made from it keeps the folder (and can still undo its turns).
	const second = await made();
	await remove(second.id);
	assert.equal(there(second), true);
	await remove(second.fork);
	assert.equal(existsSync(second.cwd), false);
	assert.equal(existsSync(second.gitDir), false);
});

test('whether a folder is still worked in: by those going on and those kept, by where it really is, the one asked about left out', async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'retainnote-folder-in-use-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	const store = new ChatStore(join(root, 'chats'));
	const conversations = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store });
	t.after(() => conversations.closeAll());
	const cwd = join(root, 'chat-a');
	await mkdir(cwd);
	const id = store.newId();
	await mkdir(join(store.root, id, 'ai'), { recursive: true });
	await writeFile(join(store.root, id, 'ai', 'conversation.json'), JSON.stringify({ agent, cwd, title: 'a', created: '2026-12-07T00:00:00.000Z', items: [] }));
	assert.equal(await conversations.folderInUse(cwd), true);
	assert.equal(await conversations.folderInUse(`${cwd}/`), true);
	assert.equal(await conversations.folderInUse(cwd, { except: id }), false);
	assert.equal(await conversations.folderInUse(join(root, 'chat-b')), false);
	assert.equal(await conversations.folderInUse(''), false);
});
