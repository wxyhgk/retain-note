import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '../agent-sessions.mjs';
import { ChatStore } from '../chat-store.mjs';
import { GroupChatManager } from '../group-chat-manager.mjs';

const fakeAgent = fileURLToPath(new URL('../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));

test('a group conversation persists and speaks through enabled read-only child sessions', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'group-chat-manager-'));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store: new ChatStore(join(cwd, 'chats')) });
	t.after(() => sessions.closeAll());
	const definitions = new Map(['pi', 'codex'].map((id) => [id, { id, name: id, acp: fakeAgent }]));
	const manager = new GroupChatManager({
		sessions,
		cwd,
		resolveAgent: (id) => definitions.get(id),
		startAgent: async (agent) => ({ agent, cwd, env: { PATH: process.env.PATH }, shellSandbox: true }),
	});
	t.after(() => manager.closeAll());
	const room = await manager.create(['pi', 'codex'], 1);
	assert.equal(room.groupChat.roomState, 'waiting');
	const { running } = await manager.say(room.id, 'Say hello to the room.');
	const result = await running;
	assert.equal(result.state.stopReason, 'max-rounds', JSON.stringify(result.replies));
	assert.equal(room.groupChat.roomState, 'stopped');
	assert.deepEqual(room.items.filter((item) => item.kind === 'message').map((item) => item.speaker.id), ['pi', 'codex']);
	const stored = await sessions.store.read(room.id);
	assert.deepEqual(stored.groupChat.members.map(({ id }) => id), ['pi', 'codex']);
	assert.equal(stored.items[0].text, 'Say hello to the room.');
});

test('a group may only include unique enabled Agent IDs within the member and round limits', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'group-chat-limits-'));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const sessions = { startGroupHost() { throw new Error('must validate before host creation'); } };
	const manager = new GroupChatManager({ sessions, cwd, resolveAgent: (id) => ({ id, name: id }), startAgent: async () => ({}) });
	await assert.rejects(manager.create(['pi']), /2 to 4/u);
	await assert.rejects(manager.create(['pi', 'pi']), /2 to 4/u);
	await assert.rejects(manager.create(['pi', 'codex'], 11), /maxRounds/u);
	manager.closeAll();
});
