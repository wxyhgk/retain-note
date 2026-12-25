import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '../agent-sessions.mjs';
import { InlineAi, promptFor } from '../inline-ai.mjs';

const standIn = fileURLToPath(new URL('../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const article = { title: '方法', path: 'method/index.md' };

test('what the AI in the editor is told: the article, what is around, what to change, and to give back Markdown alone', () => {
	const told = promptFor({ mode: 'rewrite', instruction: '改得更简洁', article, before: '## 引言\n前一段。', selected: '要改的 `一段`。', after: '后一段。' });
	// What it helps change, as the host's tell says (none given: plainly, the file).
	assert.match(told, /^你在帮作者改一个 Markdown 文件：method\/index\.md。\n\n/u);
	assert.match(promptFor({ mode: 'write', instruction: '写', article }, { editing: (it) => `edit ${it.title}` }), /^edit 方法\n\n要在这里/u);
	assert.match(told, /前文（最后 60 行以内）：\n\n````markdown\n## 引言\n前一段。\n````/u);
	assert.match(told, /要改的是这一段：\n\n````markdown\n要改的 `一段`。\n````/u);
	assert.match(told, /要求：改得更简洁/u);
	assert.match(told, /只输出改好的这一段 Markdown/u);
	assert.match(promptFor({ mode: 'write', instruction: '写一句', article, before: 'a', after: 'b' }), /要在这里（前文和后文之间）写新的内容。[\s\S]*只输出要放进去的 Markdown/u);
});

test('asked, it answers with the Markdown alone, in a session of its own, another made ready after', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'inline-ai-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});
	let started = 0;
	// Told what it helps change as the sessions' tell says (the host's), unless given its own.
	assert.equal(new InlineAi({ sessions, cwd, start: async () => ({}) }).tell, sessions.tell);
	const editing = [];
	const tell = { ...sessions.tell, editing: (it) => (editing.push(it.path), `改 ${it.path}。`) };
	const hosted = new AgentSessions({ binFolder: cwd, tell });
	assert.equal(new InlineAi({ sessions: hosted, cwd, start: async () => ({}) }).tell, tell);
	hosted.closeAll();
	const inline = new InlineAi({
		tell,
		sessions,
		cwd,
		start: async () => (started++, { agent: { id: 'claude', name: 'Claude', acp: standIn }, env: { PATH: process.env.PATH }, models: null }),
	});
	const asked = { id: 'one', agent: 'claude', mode: 'rewrite', instruction: '改', article, selected: '旧的。', before: '', after: '' };
	const draft = [];
	await inline.warmWriting(asked.agent);
	assert.deepEqual(await inline.ask(asked, text => draft.push(text)), { markdown: '这是 AI 改写后的段落（第 1 次）。' });
	assert.ok(draft.length > 1);
	assert.equal(draft.join(''), '这是 AI 改写后的段落（第 1 次）。');
	assert.deepEqual(await inline.ask({ ...asked, id: 'two', mode: 'write' }), { markdown: 'AI 写的新段落。' });
	// One for each ask, and one ready for the next; none of them the panel's conversations.
	assert.equal(started, 3);
	assert.deepEqual(editing, ['method/index.md', 'method/index.md']);
	assert.deepEqual(await sessions.list(), []);
});

test('writing sessions stay in read-only mode even when the panel allows editing and a model is chosen', async () => {
	const configured = [];
	const sessions = {
		start: async ({ env }) => {
			assert.equal(env.RETAINNOTE_READ_ONLY, '1');
			const session = {
				configOptions: [
					{ id: 'permission', category: 'mode', type: 'select', currentValue: 'edit', options: [{ value: 'edit' }, { value: 'plan' }] },
					{ id: 'model', category: 'model', type: 'select', currentValue: 'm1', options: [{ value: 'm2' }] },
				],
				async configure(id, value) {
					this.configOptions.find(option => option.id === id).currentValue = value;
					configured.push([id, value]);
				},
				state: 'idle',
				subscribe(listener) { this.notify = listener; return () => {}; },
				prompt() {
					assert.equal(this.configOptions[0].currentValue, 'plan');
					assert.equal(this.configOptions[1].currentValue, 'm2');
					this.state = 'running';
					this.items = [{ kind: 'user' }, { kind: 'message', id: 'r', text: '完成' }];
					this.notify({ type: 'item', item: this.items[1] });
					this.state = 'idle';
					this.notify({ type: 'state' });
				},
				close() {},
			};
			return session;
		},
	};
	const inline = new InlineAi({ sessions, cwd: '.', start: async () => ({ env: {} }) });
	await inline.warmWriting('agent');
	const result = await inline.ask({ id: 'draft', agent: 'agent', mode: 'write', article, instruction: '写', options: { permission: 'edit', model: 'm2' } });
	assert.equal(result.markdown, '完成');
	assert.deepEqual(configured.slice(0, 2), [['permission', 'plan'], ['model', 'm2']]);
	assert.ok(!configured.some(([, value]) => value === 'edit'));
});

test('cancel during startup does not submit a prompt, a duplicate id cannot hijack a run', async () => {
	let closed = false;
	let submitted = false;
	const sessions = {
		start: async ({ env }) => {
			assert.equal(env.RETAINNOTE_READ_ONLY, '1');
			return {
				configOptions: [], prompt() { submitted = true; },
				close() { closed = true; },
			};
		},
	};
	const inline = new InlineAi({ sessions, cwd: '.', start: async () => ({ env: {} }) });
	const asked = { id: 'pending', agent: 'claude', mode: 'write', article, instruction: '写' };
	const first = inline.ask(asked);
	const duplicate = inline.ask(asked);
	inline.cancel(asked.id);
	await assert.rejects(first, /已停止/u);
	await assert.rejects(duplicate, /已在进行中/u);
	assert.ok(closed);
	assert.equal(submitted, false);
});

test('once: asked in a session of its own that only reads, closed after; what it said, its thinking left out', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'inline-ai-once-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});
	const envs = [];
	const inline = new InlineAi({
		sessions,
		cwd,
		start: async () => ({ agent: { id: 'claude', name: 'Claude', acp: standIn }, env: { PATH: process.env.PATH }, models: null }),
	});
	const started = sessions.start.bind(sessions);
	sessions.start = (options) => (envs.push(options.env), started(options));
	const said = await inline.once('claude', '给欢迎页的建议。\n\n<recent-pages>\n- 《方法》\n</recent-pages>', { timeout: 20_000 });
	assert.match(said, /"label":"假 AI：理一理最近","prompt":"把《方法》整理成表"/u);
	// Begun only reading; none of the panel's conversations, none left open.
	assert.equal(envs[0].RETAINNOTE_READ_ONLY, '1');
	assert.deepEqual(await sessions.list(), []);
	assert.deepEqual(sessions.live?.() ?? [], []);
	// Nothing said back in time: refused, the session stopped and closed.
	await assert.rejects(inline.once('claude', '没回应，一直', { timeout: 300 }), /太久没有回答/u);
});
