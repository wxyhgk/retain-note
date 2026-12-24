import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { otherReviewer, reviewBatch, reviewTask } from '../../ai/team-review.ts';
import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

const main = { id: 'pi', name: 'Pi' };
const items = [
	{ kind: 'user', id: 'u', text: 'question', turn: { agent: main, model: { value: 'small' }, ended: 'done' } },
	{ kind: 'message', id: 'a', text: 'first conclusion' },
	{ kind: 'thought', id: 't', text: 'private thoughts' },
	{ kind: 'user', id: 'later', text: 'later request' },
	{ kind: 'message', id: 'later-a', text: 'later answer' },
];
const row = { origin: 'author', id: 'child', parentItemId: 'u', status: 'completed', agentId: 'codex', model: 'large', result: 'second conclusion' };

test('reviews use the settled turn, latest answers only, without thoughts, failed attempts or review recursion', () => {
	const failed = { ...row, status: 'failed', result: 'partial' };
	const retry = { ...row, id: 'again', retryOf: 'child' };
	const ready = [failed, retry];
	assert.equal(reviewBatch(items, 'u', [failed], main), null);
	assert.equal(reviewBatch(items, 'u', [failed, { ...retry, status: 'running' }], main), null);
	assert.equal(reviewBatch(items, 'u', [...ready, { ...row, id: 'waiting', status: 'blocked' }], main), null);
	const batch = reviewBatch(items, 'u', ready, main);
	assert.deepEqual(batch.sources, ['again']);
	assert.equal(otherReviewer(batch, 'pi', 'small'), false);
	assert.equal(otherReviewer(batch, 'codex'), false);
	assert.equal(otherReviewer(batch, 'pi', 'different'), true);
	const prompt = reviewTask(batch);
	assert.match(prompt, /first conclusion/u);
	assert.match(prompt, /second conclusion/u);
	assert.doesNotMatch(prompt, /private|partial|later/u);
	const long = reviewTask(reviewBatch(items, 'u', [{ ...row, result: '🦊'.repeat(20_000) }], main));
	assert.ok(long.length <= 12_000 && long.isWellFormed());
	for (const status of ['completed', 'failed', 'interrupted', 'cancelled']) {
		assert.equal(reviewBatch(items, 'u', [...ready, { ...row, id: 'review', status, reviewOf: ['again'] }], main), null);
	}
});

test('only a manual local review of another model is issued, read-only, pinned to the requested turn', async (t) => {
	const calls = [];
	const records = [row];
	const session = { id: 'chat-20261130-120000', agent: main, state: 'idle', items };
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		panel: { agents: async () => [main] },
		conversations: { find: async () => session },
		delegations: { list: async () => records, start: async (value) => { calls.push(value); return { id: 'review' }; } },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.closeAllConnections(); server.close(); });
	const endpoint = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/${session.id}/delegations/review`;
	const post = (model, headers = {}) => fetch(endpoint, {
		method: 'POST', headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify({ turn: 'u', agent: 'pi', model, task: 'override', readOnly: false }),
	});
	assert.equal((await post('small')).status, 400);
	assert.equal((await post('new', { 'x-retainnote-remote': 'yes' })).status, 403);
	assert.equal(calls.length, 0);
	assert.equal((await post('new')).status, 200);
	assert.equal(calls[0].parentItemId, 'u');
	assert.equal(calls[0].readOnly, true);
	assert.equal(calls[0].origin, 'author');
	assert.deepEqual(calls[0].reviewOf, ['child']);
	assert.doesNotMatch(calls[0].task, /override/u);
	records.push({ ...row, id: 'review', reviewOf: ['child'] });
	assert.equal((await post('new')).status, 409);
	assert.equal(calls.length, 1);
});
