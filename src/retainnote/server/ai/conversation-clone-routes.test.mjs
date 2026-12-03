import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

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

test('completed answer HTML is served as an optional batch, with incomplete answer IDs rejected', async (t) => {
	const session = { id: 'chat-answer', state: 'idle', items: [{ kind: 'user', id: 'u1', text: '问' }, { kind: 'message', id: 'm1', text: '答' }] };
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		blogRoot: '/notes/blog',
		conversations: { async find(id) { assert.equal(id, session.id); return session; } },
		answerRendering: { async renderFor(found, ids) { assert.equal(found, session); return { answers: [{ id: ids?.[0] ?? 'm1', html: '<div>答</div>', htmlVersion: 'r1.rules-a.hash' }] }; } },
		panel: { used: async () => [], agents: async () => [], startOf: async () => ({}), awake: async () => ({}) },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const root = `http://127.0.0.1:${server.address().port}/api/retainnote`;
	const batch = await fetch(`${root}/conversations/${session.id}/rendered-answers?item=m1`);
	assert.deepEqual(await batch.json(), { answers: [{ id: 'm1', html: '<div>答</div>', htmlVersion: 'r1.rules-a.hash' }] });
	const fallback = await fetch(`${root}/conversations/${session.id}/rendered-answers`);
	assert.equal(fallback.status, 200);
});
