import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';
import { AnswerRendering } from './answer-rendering.mjs';

test('conversation clone routes export and import a wrapped bundle', async (t) => {
	const bundle = { format: 'retainnote.conversation-clone', version: 1 };
	const calls = [];
	const conversations = {
		async exportClone(id) { calls.push(['export', id]); return bundle; },
		async importClone(value, options) { calls.push(['import', value, options]); return { id: 'chat-imported', title: 'Imported' }; },
	};
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		blogRoot: '/notes/blog', conversations,
		panel: { used: async () => [], agents: async () => [], startOf: async () => ({}), awake: async () => ({}) },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const root = `http://127.0.0.1:${server.address().port}/api/retainnote`;
	const exported = await fetch(`${root}/conversations/chat-source/clone-bundle`);
	assert.deepEqual(await exported.json(), { bundle });
	const imported = await fetch(`${root}/conversations/import-bundle`, {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bundle }),
	});
	assert.equal(imported.status, 201);
	assert.deepEqual(await imported.json(), { conversation: { id: 'chat-imported', title: 'Imported' } });
	assert.deepEqual(calls, [['export', 'chat-source'], ['import', bundle, { cwd: '/notes/blog' }]]);
	const invalid = await fetch(`${root}/conversations/import-bundle`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
	assert.equal(invalid.status, 400);
});

test('the rendered answer route skips an interrupted final turn restored from disk', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-rendered-answers-'));
	const store = new ChatStore(join(root, 'chats'));
	const conversations = new AgentSessions({ binFolder: root, store });
	t.after(async () => {
		conversations.closeAll();
		await rm(root, { force: true, recursive: true });
	});

	const id = store.newId();
	const created = new Date().toISOString();
	const items = [
		{ kind: 'user', id: 'u1', text: 'First prompt', turn: { startedAt: 1, endedAt: 2, ended: 'failed' } },
		{ kind: 'message', id: 'm1', text: '$a+b$' },
		{ kind: 'user', id: 'u2', text: 'Second prompt', turn: { startedAt: 3 } },
		{ kind: 'message', id: 'm2', text: 'Interrupted answer' },
	];
	await store.save({ id, agent: { id: 'claude', name: 'Claude' }, cwd: root, slug: null, title: 'Saved chat', acpSessionId: null, created, updated: created, service: null, configOptions: [], items, pageThrough: 'm1' });
	const answerRendering = new AnswerRendering({ articles: { async list() { return []; }, async readMacros() { return null; } } });
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		blogRoot: root, conversations, answerRendering,
		panel: { used: async () => [], agents: async () => [], startOf: async () => ({}), awake: async () => ({}) },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const url = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/${id}/rendered-answers`;
	const latest = await fetch(url);
	assert.equal(latest.status, 200);
	const { answers } = await latest.json();
	assert.deepEqual(answers.map(({ id }) => id), ['m1']);
	assert.ok(answers[0].macrosHash);
	assert.ok(answers[0].html.includes(`data-rn-macros="${answers[0].macrosHash}"`));
	assert.equal((await conversations.find(id)).items[2].turn.endedAt, undefined);
	const single = await fetch(`${url}?item=m2`);
	assert.equal(single.status, 200);
	assert.deepEqual(await single.json(), { answers: [], skipped: [{ id: 'm2', reason: 'not_completed' }] });
	const mixed = await fetch(`${url}?item=m2&item=m1&item=missing`);
	assert.equal(mixed.status, 200);
	assert.deepEqual(await mixed.json(), { answers, skipped: [{ id: 'm2', reason: 'not_completed' }, { id: 'missing', reason: 'not_found' }] });
});
