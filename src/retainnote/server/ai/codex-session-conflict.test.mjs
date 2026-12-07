import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { panelConversations } from './panel-conversations.mjs';

for (const switchService of [false, true]) {
	test(`recovering from a Codex identity conflict (${switchService ? 'switch service' : 'retry'}) resends the original turn with its attachment`, { timeout: 10_000 }, async (t) => {
		const cwd = await mkdtemp(join(tmpdir(), 'retainnote-codex-session-'));
		const log = join(cwd, 'acp.jsonl');
		const sessions = new AgentSessions({ binFolder: cwd, store: new ChatStore(join(cwd, 'chats')) });
		t.after(async () => {
			sessions.closeAll();
			await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		});
		const adapter = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/codex-acp', import.meta.url));
		const agent = { id: 'codex', name: 'Codex', acp: JSON.stringify(adapter) };
		const env = { PATH: process.env.PATH, FAKE_ACP_SESSION_LOG: log, CODEX_CONFIG: '{}' };
		const serviceModels = (id) => ({ id, name: id, choices: [] });
		const panel = panelConversations({
			blogRoot: cwd, conversations: sessions, agentSettings: { config: async () => ({ list: [agent] }) },
			aiServices: { start: async (_kind, id) => ({ env, models: serviceModels(id) }) }, drive: { root: async () => null }, programEnv: () => ({}),
		});
		const session = await sessions.start({ agent, cwd, env, models: serviceModels('first') });
		const picture = session.keepPicture(await readFile(new URL('../../../../tests/e2e/fixtures/plot.png', import.meta.url)), 'image/png');
		session.addItem({ kind: 'user', id: 'original', text: '看图', pictures: [picture], turn: { startedAt: 1, endedAt: 2, ended: 'failed' } });
		session.addItem({ kind: 'error', id: 'failure', message: '{"error":{"code":"codex_session_identity_conflict"}}' }, 'original');
		assert.equal(await panel.awake(session.id), session);
		if (switchService) {
			session.sleep();
			await panel.awake(session.id, { service: 'second' });
			assert.equal(session.models.id, 'second');
		}
		assert.equal(await panel.awake(session.id, { retry: true }), session);
		session.again();
		await new Promise((done) => {
			const stop = session.subscribe((event) => {
				if (event.type !== 'session' || session.state !== 'idle') return;
				stop();
				done();
			});
		});
		const methods = (await readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line).method);
		assert.deepEqual(methods, ['session/new', 'session/new']);
		assert.deepEqual(session.items.filter((item) => item.kind === 'user').map(({ id }) => id), ['original']);
		assert.match(session.items.findLast((item) => item.kind === 'message')?.text ?? '', /看到 1 张图/u);
	});
}
