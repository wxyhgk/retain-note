import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { CHAT_FILE_LIMIT, copyGeneratedFile, openGeneratedFile } from '@blog/agents/attachments.mjs';
import { RetainNoteApi } from '../api.mjs';
import { conversationRoutes } from '../routes/conversations.mjs';
import { FileRepository } from '../files/file-repository.mjs';
import { NoticeInbox } from '../notify/notice-inbox.mjs';
import { QQ_DIRECT_FILE_LIMIT } from '../notify/qq-bot.mjs';
import { conversationFilesCapability } from './files.mjs';
import { CapabilityRegistry } from './registry.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-attachment-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const page = join(root, 'chats', 'chat-20261127-120000', 'index.md');
	const items = [];
	const session = { page, addItem: (item) => items.push(item) };
	const registry = new CapabilityRegistry();
	registry.register(conversationFilesCapability());
	const [publish, workspace] = registry.listControls('/files');
	const { path } = await registry.invoke(workspace.id, {}, { session });
	return { root, path, page, items, registry, publish, show: (file) => registry.invoke(publish.id, { path: file }, { session }) };
}

test('[TREE-02] file publication discovered in the tree keeps a downloadable copy', async (t) => {
	const { root, path, page, items, registry, publish, show } = await fixture(t);
	const name = '计算结果 (终稿).pdf';
	const source = join(path, name);
	await writeFile(source, '%PDF-1.4\n');
	const result = await show(source);
	assert.deepEqual(items, [{ kind: 'attachment', ...result }]);
	assert.equal(result.name, name);
	assert.equal(result.size, 9);
	await writeFile(source, 'new contents');
	const target = join(root, 'chats', 'chat-20261127-120001', 'index.md');
	await copyGeneratedFile(page, target, items[0]);
	await rm(dirname(page), { recursive: true });
	const { size, handle } = await openGeneratedFile(target, items[0]);
	try {
		assert.equal(size, result.size);
		assert.equal(await handle.readFile('utf8'), '%PDF-1.4\n');
	} finally {
		await handle.close();
	}
	assert.equal(publish.path, '/files/show');
	assert.deepEqual(publish.inputSchema.required, ['path']);
	registry.setEnabled('files', false);
	assert.throws(() => registry.listControls('/files'), { code: 'unavailable' });
	await assert.rejects(show(source), { code: 'unavailable' });
});

test('file publication rejects paths outside this conversation, links, directories and oversized files', async (t) => {
	const { root, path, page, items, show } = await fixture(t);
	const outside = join(root, 'outside.pdf');
	await writeFile(outside, 'private test fixture');
	await assert.rejects(show(outside), { statusCode: 404 });
	await assert.rejects(show('../conversation.json'), { statusCode: 404 });
	await symlink(outside, join(path, 'link.pdf'));
	await assert.rejects(show('link.pdf'), { statusCode: 404 });
	await link(outside, join(path, 'hardlink.pdf'));
	await assert.rejects(show('hardlink.pdf'), { statusCode: 404 });
	await symlink(root, join(path, 'linked-folder'));
	await assert.rejects(show('linked-folder/outside.pdf'), { statusCode: 404 });
	await mkdir(join(path, 'folder.pdf'));
	await assert.rejects(show('folder.pdf'), { statusCode: 404 });
	await writeFile(join(path, '.env'), 'private test fixture');
	await assert.rejects(show('.env'), { statusCode: 400 });
	const large = join(path, 'large.pdf');
	await writeFile(large, '');
	await truncate(large, CHAT_FILE_LIMIT + 1);
	await assert.rejects(show('large.pdf'), { statusCode: 413 });
	assert.equal(items.length, 0);
	await assert.rejects(openGeneratedFile(page, { kind: 'attachment', id: '../work', name: 'outside.pdf' }), { statusCode: 404 });
});

test('QQ delivery sends selected note attachments or registered conversation files and records the delivery', async (t) => {
	const { root, path, page, items, show } = await fixture(t);
	const blog = join(root, 'blog');
	const assets = join(blog, 'sample-note', 'assets');
	await mkdir(assets, { recursive: true });
	await writeFile(join(assets, 'paper.pdf'), '%PDF-1.4\npaper');
	const sent = [];
	const inbox = new NoticeInbox();
	const files = new FileRepository(blog);
	const qq = { sendFile: async (file) => void sent.push(file) };
	const registry = new CapabilityRegistry({ approve: () => true });
	registry.register(conversationFilesCapability({ delivery: { files, qq, inbox } }));
	const session = { id: 'test-chat', page, items };
	const send = (args, options) => registry.invoke('files.send_to_qq', args, { session }, options);
	const selection = { slug: 'sample-note', path: 'assets/paper.pdf' };
	await assert.rejects(send(selection, { readOnly: true }), { code: 'denied' });
	await assert.rejects(send({ ...selection, openid: 'someone' }), { code: 'invalid_input' });
	await assert.rejects(send({ ...selection, path: join(assets, 'paper.pdf') }));
	await assert.rejects(send({ ...selection, path: 'assets/../paper.pdf' }));
	await assert.rejects(send({ ...selection, path: 'ai/paper.pdf' }), { statusCode: 400 });
	await assert.rejects(send({ ...selection, path: 'assets/.secret.pdf' }), { statusCode: 400 });
	await symlink(join(assets, 'paper.pdf'), join(assets, 'symbolic.pdf'));
	await assert.rejects(send({ ...selection, path: 'assets/symbolic.pdf' }));
	await link(join(assets, 'paper.pdf'), join(assets, 'hard.pdf'));
	await assert.rejects(send(selection), { statusCode: 400 });
	await rm(join(assets, 'hard.pdf'));
	await writeFile(join(assets, 'large.pdf'), '');
	await truncate(join(assets, 'large.pdf'), QQ_DIRECT_FILE_LIMIT + 1);
	await assert.rejects(send({ ...selection, path: 'assets/large.pdf' }), { statusCode: 413 });
	await assert.rejects(send({ attachmentId: 'another-chat-file' }), { statusCode: 404 });
	assert.equal(sent.length, 0);
	assert.equal((await inbox.list()).items.length, 0);

	assert.deepEqual(await send(selection), { sent: true, name: 'paper.pdf', size: 14, logged: true });
	await writeFile(join(path, 'report.pdf'), '%PDF-1.4\nreport');
	const attachment = await show('report.pdf');
	assert.deepEqual(await send({ attachmentId: attachment.id }), { sent: true, name: 'report.pdf', size: 15, logged: true });
	assert.deepEqual(sent.map(({ name, bytes }) => [name, bytes.toString()]), [['paper.pdf', '%PDF-1.4\npaper'], ['report.pdf', '%PDF-1.4\nreport']]);
	assert.deepEqual((await inbox.list()).items.map(({ outcome, page, conversation }) => [outcome, page, conversation]), [['sent', null, 'test-chat'], ['sent', 'sample-note', 'test-chat']]);
});

test('[FILE-02] the attachment route resolves only registered files in the requested saved conversation', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-file-routes-'));
	const store = new ChatStore(root);
	const conversations = new AgentSessions({ store, binFolder: root });
	const api = new RetainNoteApi();
	conversationRoutes(api, { conversations, panel: {} });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(async () => {
		conversations.closeAll();
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
		await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});

	async function saved(step) {
		const id = store.newId();
		const page = store.page(id);
		const items = [];
		const session = { id, page, addItem: (item) => items.push(item) };
		const { workspace, show } = conversationFilesCapability().operations;
		const { path } = await workspace.execute({}, { session });
		const name = 'results.csv';
		const content = 'step,energy\n' + step + ',-76.41\n';
		await writeFile(join(path, name), content);
		const attachment = await show.execute({ path: name }, { session });
		// Keep a copy at the expected path without adding an attachment entry to the transcript.
		const unlisted = await show.execute({ path: name }, { session: { ...session, addItem: () => {} } });
		const now = new Date().toISOString();
		await store.save({
			id, cwd: root, title: 'Fixture ' + step, named: true, agent: { id: 'pi', name: 'pi' },
			acpSessionId: null, created: now, updated: now, configOptions: [], slug: null, service: null, pageThrough: null, items,
		});
		return { id, attachment, unlisted, content };
	}

	const first = await saved(1);
	const second = await saved(2);
	assert.notEqual(first.attachment.id, second.attachment.id);
	const get = (chat, item) => fetch(
		'http://127.0.0.1:' + server.address().port + '/api/retainnote/conversations/' +
		chat.id + '/attachments/' + item.id + '/' + encodeURIComponent(item.name),
	);
	for (const chat of [first, second]) {
		const response = await get(chat, chat.attachment);
		assert.equal(response.status, 200);
		assert.equal(await response.text(), chat.content);
		const hidden = await get(chat, chat.unlisted);
		assert.equal(hidden.status, 404);
		await hidden.body.cancel();
	}
	for (const response of [await get(first, second.attachment), await get(second, first.attachment)]) {
		assert.equal(response.status, 404);
		await response.body.cancel();
	}
});
