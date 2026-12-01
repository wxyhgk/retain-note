import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

test('delegation event route validates cursors and scopes reads to the parent conversation', async (t) => {
	const calls = [];
	const record = { id: 'task-1', parentConversationId: 'chat-1' };
	const delegations = {
		async get(id, parentId) { return id === record.id && parentId === record.parentConversationId ? record : null; },
		async listEvents(id, parentId, options) {
			calls.push({ id, parentId, options });
			return [{ id: 4, taskId: id, action: 'status_changed' }];
		},
	};
	const api = new RetainNoteApi();
	conversationRoutes(api, { delegations, conversations: {}, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const endpoint = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/chat-1/delegations/task-1/events`;
	const get = (query = '') => fetch(endpoint + query);

	const page = await get('?beforeId=8&limit=10');
	assert.equal(page.status, 200);
	assert.deepEqual(await page.json(), { events: [{ id: 4, taskId: 'task-1', action: 'status_changed' }] });
	assert.deepEqual(calls[0], { id: 'task-1', parentId: 'chat-1', options: { beforeId: 8, limit: 10 } });

	for (const query of ['?beforeId=0', '?beforeId=1.5', '?beforeId=9007199254740992', '?limit=0', '?limit=201', '?limit=no']) {
		assert.equal((await get(query)).status, 400, query);
	}
	const unknown = await fetch(endpoint.replace('/chat-1/', '/another-chat/') + '?limit=10');
	assert.equal(unknown.status, 404);
	assert.equal(calls.length, 1);
});

test('delegation event route reports when the manager is unavailable', async (t) => {
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations: {}, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const response = await fetch(`http://127.0.0.1:${server.address().port}/api/retainnote/conversations/chat-1/delegations/task-1/events`);
	assert.equal(response.status, 503);
});
