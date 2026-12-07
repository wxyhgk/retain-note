import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { asidePrompt } from '@blog/agents/ai-aside.mjs';
import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { SessionImport, sessionRoots } from '@blog/agents/session-import.mjs';
import { truncateTitle } from '@blog/agents/session-importers.mjs';
import { piInProcess } from './pi-agent.mjs';
import { retainnoteChatPage, retainnoteSideSession, retainnoteTell } from './retainnote-agents.mjs';

/** A service as OpenAI's chat completions (streamed) that says what it was told last; what it was asked, kept. */
async function fakeService(t) {
	const asked = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const piece of request) body += piece;
		const { messages } = JSON.parse(body);
		asked.push(messages);
		const last = messages.at(-1);
		const said = typeof last.content === 'string' ? last.content : last.content?.map?.((part) => part.text ?? '').join('') ?? '';
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const chunk = (delta, finish = null) => response.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm1', choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } } : {}) })}\n\n`);
		chunk({ role: 'assistant', content: `收到：${said.split('\n')[0]}` });
		chunk({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => server.close());
	return { url: `http://127.0.0.1:${server.address().port}/v1`, asked };
}

const until = (session, holds) =>
	new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`等不到：${holds}`)), 15000);
		const stop = session.subscribe(() => {
			if (!holds(session)) return;
			clearTimeout(timer);
			resolve();
			queueMicrotask(() => stop());
		});
	});

test('a session of pi’s imported goes on as it was: pi loads it where it was had, what was said there in what pi is told', async (t) => {
	process.env.PI_OFFLINE = '1';
	const home = await realpath(await mkdtemp(join(tmpdir(), 'pi-import-')));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const project = join(home, 'project');
	await mkdir(project);
	const service = await fakeService(t);
	// pi's own folder (PI_CODING_AGENT_DIR): the service its only model; a session of pi's had in `project` before.
	const piDir = join(home, '.pi', 'agent');
	await mkdir(join(piDir, 'sessions'), { recursive: true });
	await writeFile(join(piDir, 'models.json'), JSON.stringify({ providers: { fake: { baseUrl: service.url, api: 'openai-completions', apiKey: 'good', authHeader: true, models: [{ id: 'm1', name: 'm1', reasoning: false }] } } }));
	await writeFile(join(piDir, 'settings.json'), JSON.stringify({ defaultProvider: 'fake', defaultModel: 'm1' }));
	const entries = [
		{ type: 'session', version: 3, id: 'pi-kept-1', timestamp: '2026-11-01T10:00:00.000Z', cwd: project },
		{ type: 'model_change', id: 'e1', parentId: null, timestamp: '2026-11-01T10:00:01.000Z', provider: 'fake', modelId: 'm1' },
		{ type: 'message', id: 'e2', parentId: 'e1', timestamp: '2026-11-01T10:00:02.000Z', message: { role: 'user', content: [{ type: 'text', text: '苯的 HOMO 是多少' }], timestamp: 1793527202000 } },
		{ type: 'message', id: 'e3', parentId: 'e2', timestamp: '2026-11-01T10:00:03.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '大约 -9.2 eV' }], provider: 'fake', model: 'm1', api: 'openai-completions', usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'stop', timestamp: 1793527203000 } },
	];
	await writeFile(join(piDir, 'sessions', '2026-11-01T10-00-00-000Z_pi-kept-1.jsonl'), `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`);

	const store = new ChatStore(join(home, 'chats'), { page: retainnoteChatPage });
	const sessions = new SessionImport({ store, roots: sessionRoots({ home, own: false }), agents: { pi: { id: 'pi', name: 'pi', own: true } }, cwd: join(home, 'notes'), leftOut: retainnoteSideSession });
	const [found] = (await sessions.list()).sessions;
	assert.equal(found.title, '苯的 HOMO 是多少');
	const { conversations } = await sessions.import([{ source: 'pi', externalId: 'pi-kept-1' }]);

	// Spoken to in the panel: woken as one of its own is, pi's session loaded (not one begun anew).
	const panel = new AgentSessions({ binFolder: join(home, 'none'), env: process.env, inProcess: piInProcess, store, tell: retainnoteTell });
	t.after(() => panel.closeAll());
	const conversation = await panel.find(conversations[0].id);
	assert.equal(conversation.state, 'saved');
	assert.deepEqual(conversation.items.map((item) => item.kind), ['user', 'message']);
	await panel.wake(conversation, { agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: piDir } });
	assert.equal(conversation.cwd, project);
	conversation.prompt('再说一遍');
	await until(conversation, (session) => session.state === 'idle');
	assert.equal(conversation.items.at(-1).text, '收到：再说一遍');
	const told = JSON.stringify(service.asked.at(-1));
	assert.match(told, /苯的 HOMO 是多少/u, 'what was said in pi’s session, told by pi itself');
	assert.match(told, /大约 -9\.2 eV/u);
	// Not told the gist as another agent would be (handoff.mjs): it remembers.
	assert.doesNotMatch(told, /之前的对话/u);
	assert.equal(conversation.record().acpSessionId, 'pi-kept-1');
});

test('the sessions of 问问 and of the AI in the editor are not listed to import; the author’s are', () => {
	const aside = asidePrompt([{ kind: 'user', id: 'u', text: '问' }, { kind: 'message', id: 'm', text: '答' }], 'm', '答', '什么意思');
	assert.ok(retainnoteSideSession({ title: truncateTitle(aside) }));
	assert.ok(retainnoteSideSession({ title: truncateTitle(retainnoteTell.editing({ title: '甲', path: 'a/index.md' })) }));
	assert.ok(!retainnoteSideSession({ title: '帮我改一下这篇笔记' }));
});
