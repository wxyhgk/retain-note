import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createChatWorkspace, removeChatWorkspace, resolveChatWorkspace } from './chat-workspaces.mjs';

test('ordinary conversations get separate empty folders and deleting one removes only its own folder', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-chat-workspaces-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const first = await createChatWorkspace(blogRoot);
	const second = await createChatWorkspace(blogRoot);
	assert.notEqual(first, second);
	assert.deepEqual(await readdir(first), []);
	assert.equal(await removeChatWorkspace(blogRoot, first), true);
	assert.equal(await removeChatWorkspace(blogRoot, blogRoot), false);
});

test('selected workspaces resolve only existing articles and registered repository IDs', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-chat-workspace-selection-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	const articlePath = join(blogRoot, 'project-note');
	const repoPath = join(root, 'repo');
	await mkdir(articlePath, { recursive: true });
	await mkdir(repoPath);
	await writeFile(join(articlePath, 'index.md'), '---\ntitle: Note\n---\n');
	const articles = { async list() { return [{ slug: 'project-note' }]; } };
	const repositories = { async list() { return [{ id: 'repo-1', path: repoPath }]; } };
	const articleFolder = (slug) => join(blogRoot, slug);
	assert.equal(await resolveChatWorkspace({ blogRoot, workspace: { type: 'article', slug: 'project-note' }, articles, articleFolder, repositories }), await realpath(articlePath));
	assert.equal(await resolveChatWorkspace({ blogRoot, workspace: { type: 'repo', id: 'repo-1' }, articles, articleFolder, repositories }), await realpath(repoPath));
	await assert.rejects(resolveChatWorkspace({ blogRoot, workspace: { type: 'article', slug: '../repo' }, articles, articleFolder, repositories }), { statusCode: 404 });
	await assert.rejects(resolveChatWorkspace({ blogRoot, workspace: { type: 'repo', id: '/etc' }, articles, articleFolder, repositories }), { statusCode: 404 });
});
