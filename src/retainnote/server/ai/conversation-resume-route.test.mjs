import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { ConversationEvents } from '@blog/agents/conversation-events.ts';
import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

/** The first `count` events of a conversation's stream, each its id (the cursor) and its data. */
async function firstEvents(url, count, headers = {}) {
	const controller = new AbortController();
	const response = await fetch(url, { headers, signal: controller.signal });
	assert.equal(response.status, 200);
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	const events = [];
	let text = '';
	while (events.length < count) {
		const { value, done } = await reader.read();
		if (done) break;
		text += value;
		let end;
		while ((end = text.indexOf('\n\n')) >= 0) {
			const block = text.slice(0, end);
			text = text.slice(end + 2);
			const id = /^id: (.*)$/mu.exec(block)?.[1] ?? null;
			const data = /^data: (.*)$/mu.exec(block)?.[1];
			if (data) events.push({ id, event: JSON.parse(data) });
		}
	}
	controller.abort();
	return events;
}

test('a conversation\'s stream: each event with its cursor as its id; back with the last (Last-Event-ID, or since), only what was missed', async (t) => {
	const events = new ConversationEvents(() => {});
	const summary = { id: 'chat-1', title: '甲', state: 'idle' };
	const session = { subscribe: (listener, { since } = {}) => events.subscribe(listener, summary, [], [], { since }) };
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations: { find: async () => session }, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const url = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/chat-1/events`;

	events.transcript({ type: 'item', item: { kind: 'message', id: 'm1', text: '你' } });
	const first = await firstEvents(url, 1);
	assert.equal(first[0].event.type, 'all');
	assert.equal(first[0].id, events.cursor);

	// Missed while away.
	const had = events.cursor;
	events.transcript({ type: 'append', id: 'm1', text: '好' });
	events.session({ ...summary, state: 'idle', title: '乙' });

	// The browser's own retry says what it had.
	const retried = await firstEvents(url, 3, { 'Last-Event-ID': had });
	assert.deepEqual(retried.map(({ event }) => event.type), ['append', 'session', 'resumed']);
	assert.equal(retried[0].event.text, '好');
	assert.deepEqual(retried.map(({ id }) => id), [`${events.epoch}.2`, `${events.epoch}.3`, `${events.epoch}.3`]);

	// A stream opened again by the page.
	const reopened = await firstEvents(`${url}?since=${encodeURIComponent(had)}`, 3);
	assert.deepEqual(reopened.map(({ event }) => event.type), ['append', 'session', 'resumed']);

	// What it had cannot be gone on from (the server started again since): all of it.
	const restarted = await firstEvents(url, 1, { 'Last-Event-ID': '0badbeef.7' });
	assert.equal(restarted[0].event.type, 'all');
});

test('a page taking pages and digests: the latest page first, the earlier ones and an item whole when it asks', async (t) => {
	const { pageBefore } = await import('@blog/agents/conversation-pages.ts');
	const events = new ConversationEvents(() => {});
	const summary = { id: 'chat-1', title: '甲', state: 'idle' };
	const items = [];
	for (let turn = 0; turn < 30; turn += 1) items.push({ kind: 'user', id: `u${turn}`, text: '问' }, { kind: 'message', id: `m${turn}`, text: '答' }, { kind: 'message', id: `n${turn}`, text: '答' });
	items.push({ kind: 'tool', id: 'big', title: 'run', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: null, output: 'x\n'.repeat(1000), exitCode: 0 });
	const session = {
		subscribe: (listener, { since, features } = {}) => events.subscribe(listener, summary, items, [], { since, features }),
		pageBefore: (before, options) => pageBefore(items, before, options),
		item: (id) => items.find((item) => item.id === id),
	};
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations: { find: async () => session }, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const base = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations/chat-1`;

	const [{ event: all }] = await firstEvents(`${base}/events?features=pages,digests,output`, 1);
	assert.ok(all.items.length < items.length);
	assert.equal(all.older, all.items[0].id);
	assert.equal(all.items.at(-1).output, '');
	assert.equal(all.items.at(-1).digest.output.lines, 1000);

	const earlier = await (await fetch(`${base}/items?before=${all.older}&digests=1`)).json();
	assert.equal(earlier.items.at(-1).id, items[items.findIndex(({ id }) => id === all.older) - 1].id);
	assert.equal(earlier.older, null);
	const whole = await (await fetch(`${base}/items/big`)).json();
	assert.equal(whole.item.output.length, 2000);
	assert.equal((await fetch(`${base}/items/nothing`)).status, 404);
	assert.equal((await fetch(`${base}/items?before=nothing`)).status, 404);
});
