import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

test('one conversation as the list says it, by its id (the panel opening it without the whole list read); none, 404', async (t) => {
	const asked = [];
	const conversations = {
		find: async (id) => {
			asked.push(id);
			if (id !== 'chat-20261201-120000') throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return { summary: () => ({ id, title: '甲', state: 'saved' }) };
		},
		list: async () => assert.fail('the list of all is not read'),
	};
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const endpoint = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations`;
	const found = await fetch(`${endpoint}/chat-20261201-120000/summary`);
	assert.equal(found.status, 200);
	assert.deepEqual(await found.json(), { id: 'chat-20261201-120000', title: '甲', state: 'saved' });
	const gone = await fetch(`${endpoint}/chat-20261201-130000/summary`);
	assert.equal(gone.status, 404);
	assert.deepEqual(asked, ['chat-20261201-120000', 'chat-20261201-130000']);
});
