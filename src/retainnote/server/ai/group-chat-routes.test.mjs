import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

test('creates shared rooms only from enabled Agents and sends ordinary text into the room', async (t) => {
	const created = [];
	const messages = [];
	const room = {
		id: 'group-1',
		groupChat: { members: [{ id: 'pi', name: 'pi' }, { id: 'codex', name: 'Codex' }], maxRounds: 3, roomState: 'waiting', round: 0, currentAgentId: null },
		state: 'idle',
		summary() { return { id: this.id, groupChat: this.groupChat }; },
	};
	const api = new RetainNoteApi();
	const groupChats = {
		async create(agents, maxRounds) { created.push({ agents, maxRounds }); return room; },
		async say(id, text) { messages.push({ id, text }); return { running: Promise.resolve() }; },
		cancel() { return true; }, close() {},
	};
	const conversations = {
		async find(id) { assert.equal(id, room.id); return room; },
		get(id) { assert.equal(id, room.id); return room; },
		close() {},
	};
	conversationRoutes(api, {
		conversations,
		groupChats,
		panel: { used: async () => [], agents: async () => [], startOf: async () => ({}), awake: async () => room },
		agentSettings: { config: async () => ({ listed: [{ id: 'pi' }, { id: 'codex' }] }), shown: async () => ({}) },
		delegations: null,
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const root = `http://127.0.0.1:${server.address().port}/api/retainnote`;
	const create = (body) => fetch(`${root}/group-chats`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const made = await create({ agents: ['pi', 'codex'], maxRounds: 3 });
	assert.equal(made.status, 201);
	assert.deepEqual(created, [{ agents: ['pi', 'codex'], maxRounds: 3 }]);
	assert.equal((await create({ agents: ['pi', 'disabled'] })).status, 403);
	assert.equal((await fetch(`${root}/conversations/group-1/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Discuss this' }) })).status, 202);
	assert.deepEqual(messages, [{ id: 'group-1', text: 'Discuss this' }]);
});
