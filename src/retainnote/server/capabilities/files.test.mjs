import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { CHAT_FILE_LIMIT, copyGeneratedFile, openGeneratedFile } from '@blog/agents/attachments.mjs';
import { conversationFilesCapability } from './files.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-attachment-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const page = join(root, 'chats', 'chat-20261127-120000', 'index.md');
	const items = [];
	const session = { page, addItem: (item) => items.push(item) };
	const { workspace, show } = conversationFilesCapability().operations;
	const { path } = await workspace.execute({}, { session });
	return { root, path, page, items, show: (file) => show.execute({ path: file }, { session }) };
}

test('file publication keeps a downloadable copy and a fork keeps its own copy', async (t) => {
	const { root, path, page, items, show } = await fixture(t);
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
