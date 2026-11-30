import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

test('conversation routes opt into queuing busy prompts and expose cancel and resume operations', async (t) => {
	const queued = [];
	const prompts = [];
	let saves = 0;
	const session = {
		id: 'chat-20261130-120000',
		state: 'running',
		queuePrompt(text, context, with_, source) {
			const entry = { id: `queue-${queued.length + 1}`, text, context, with_, source };
			queued.push(entry);
			return { id: entry.id, pendingCount: queued.length };
		},
		prompt(text, context, with_) {
			prompts.push({ text, context, with_ });
			this.state = 'running';
		},
		cancelQueuedPrompt(id) {
			const index = queued.findIndex((entry) => entry.id === id);
			if (index < 0) return false;
			queued.splice(index, 1);
			return true;
		},
		resumeQueuedPrompts() {
			return this.state === 'idle' && queued.length > 0;
		},
	};
	const conversations = { find: async () => session, saveNow: async () => { saves += 1; } };
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations, panel: { awake: async () => session } });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const endpoint = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/${session.id}`;
	const post = async (path, value) => fetch(`${endpoint}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(value),
	});

	const accepted = await post('/prompt', { text: '等这一轮结束再说', context: {}, queue: true, quotes: ['引用'] });
	assert.equal(accepted.status, 202);
	assert.deepEqual(await accepted.json(), { id: session.id, queued: true, queueId: 'queue-1', pendingCount: 1 });
	assert.equal(queued[0].text, '等这一轮结束再说');
	assert.deepEqual(queued[0].with_.quotes, ['引用']);
	assert.deepEqual(queued[0].source, { desktop: true });
	assert.equal(prompts.length, 0);
	assert.equal(saves, 1);

	const cancelled = await post('/queue/queue-1/cancel', {});
	assert.equal(cancelled.status, 200);
	assert.deepEqual(await cancelled.json(), { id: session.id, queueId: 'queue-1', cancelled: true });
	assert.equal(queued.length, 0);
	assert.equal(saves, 2);

	const direct = await post('/prompt', { text: '直接发送', context: {} });
	assert.equal(direct.status, 202);
	assert.equal(prompts[0].text, '直接发送');

	queued.push({ id: 'queue-resume', text: '恢复' });
	session.state = 'idle';
	const resumed = await post('/queue/resume', {});
	assert.equal(resumed.status, 202);
	assert.deepEqual(await resumed.json(), { id: session.id, resumed: true });
	assert.equal(saves, 3);
});
