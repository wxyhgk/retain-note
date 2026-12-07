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
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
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
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const sessions = { startGroupHost() { throw new Error('must validate before host creation'); } };
	const manager = new GroupChatManager({ sessions, cwd, resolveAgent: (id) => ({ id, name: id }), startAgent: async () => ({}) });
	await assert.rejects(manager.create(['pi']), /2 to 4/u);
	await assert.rejects(manager.create(['pi', 'pi']), /2 to 4/u);
	await assert.rejects(manager.create(['pi', 'codex'], 11), /maxRounds/u);
	manager.closeAll();
});

test('a group can allocate a private workspace per room and starts its child Agents in that same room workspace', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'group-chat-workspace-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const sessions = new AgentSessions({ binFolder: join(root, 'none'), env: process.env, store: new ChatStore(join(root, 'chats')) });
	t.after(() => sessions.closeAll());
	const definitions = new Map(['pi', 'codex'].map((id) => [id, { id, name: id, acp: fakeAgent }]));
	let next = 0;
	const manager = new GroupChatManager({
		sessions,
		cwd: async () => mkdtemp(join(root, `room-${++next}-`)),
		resolveAgent: (id) => definitions.get(id),
		startAgent: async (agent) => ({ agent, cwd: root, env: { PATH: process.env.PATH }, shellSandbox: true }),
	});
	t.after(() => manager.closeAll());
	const first = await manager.create(['pi', 'codex'], 1);
	const second = await manager.create(['pi', 'codex'], 1);
	assert.notEqual(first.cwd, second.cwd);
	const { running } = await manager.say(first.id, 'Say hello to the room.');
	await running;
	assert.deepEqual(first.items.filter((item) => item.kind === 'message').map((item) => item.speaker.id), ['pi', 'codex']);
});
