import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';

test('conversation creation accepts an article or registered repo workspace and defaults to the panel workspace policy', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-conversation-workspace-route-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const blogRoot = join(root, 'blog');
	const article = join(blogRoot, 'note-one');
	const repo = join(root, 'repo');
	await mkdir(article, { recursive: true });
	await mkdir(repo);
	const starts = [];
	const panel = {
		async begun(agent, options) { starts.push({ agent, options }); return { agent: { id: agent }, cwd: options.cwd ?? join(root, 'isolated-chat') }; },
		async prepareNext() {},
	};
	let sequence = 0;
	const conversations = {
		async start(options) { return { id: `chat-${++sequence}`, cwd: options.cwd, summary() { return { id: this.id, cwd: this.cwd }; } }; },
		async makePage() {},
	};
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		blogRoot,
		conversations,
		panel,
		articles: { async list() { return [{ slug: 'note-one' }]; } },
		articleFolder: (slug) => join(blogRoot, slug),
		repositories: { async list() { return [{ id: 'repo-1', path: repo }]; } },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const endpoint = `http://127.0.0.1:${server.address().port}/api/retainnote/conversations`;
	const create = (body) => fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	assert.equal((await create({ agent: 'pi' })).status, 201);
	assert.equal(starts[0].options.cwd, undefined, 'panel policy gives the default chat a private directory');
	assert.equal((await create({ agent: 'pi', workspace: { type: 'article', slug: 'note-one' } })).status, 201);
	assert.equal(starts[1].options.cwd, await realpath(article));
	assert.equal(starts[1].options.slug, 'note-one');
	assert.equal((await create({ agent: 'pi', workspace: { type: 'repo', id: 'repo-1' } })).status, 201);
	assert.equal(starts[2].options.cwd, await realpath(repo));
	assert.equal((await create({ agent: 'pi', workspace: { type: 'repo', id: '../repo' } })).status, 404);
});

test('what is said goes with the names of the files attached to the page open and the pages named; nothing for a page with none', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-conversation-files-route-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const blogRoot = join(root, 'blog');
	for (const slug of ['tadf', 'plain']) await mkdir(join(blogRoot, slug, 'assets'), { recursive: true });
	await mkdir(join(blogRoot, 'tadf', 'ai', 'history'), { recursive: true });
	await writeFile(join(blogRoot, 'tadf', 'assets', 'MR-TADF分子数据表.xlsx'), 'x');
	await writeFile(join(blogRoot, 'tadf', 'ai', 'history', 'old.md'), 'x');
	const told = [];
	const session = { id: 'chat-1', cwd: join(root, 'chat'), state: 'idle', prompt: (_text, where) => told.push(where) };
	const api = new RetainNoteApi();
	conversationRoutes(api, {
		blogRoot,
		conversations: { find: async () => session },
		panel: { awake: async () => session },
		articles: { async list() { return [{ slug: 'tadf', title: '分子' }, { slug: 'plain', title: '没有附件' }]; } },
		articleFolder: (slug) => join(blogRoot, slug),
		repositories: { async list() { return []; } },
	});
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const say = async (context) => {
		const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/retainnote/conversations/chat-1/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '帮我把里面的分子可视化', context }) });
		assert.equal(answer.status, 202, await answer.text());
		return told.at(-1);
	};
	const attached = 'assets/MR-TADF分子数据表.xlsx';
	assert.equal((await say({ article: 'tadf' })).article.attached, attached);
	assert.equal((await say({ open: 'tadf' })).open.attached, attached);
	assert.deepEqual((await say({ article: 'plain', mentions: ['tadf'] })).mentions.map((page) => page.attached), [attached]);
	const plain = await say({ article: 'plain', open: 'plain' });
	assert.ok(!('attached' in plain.article) && !('attached' in plain.open));
});
