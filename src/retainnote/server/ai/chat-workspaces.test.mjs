import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { chatCheckpointsFolder, chatWorkspaceOf, chatWorkspacesRoot, createChatWorkspace, removeChatWorkspace, resolveChatWorkspace } from './chat-workspaces.mjs';
import { WORKSPACE_LIMITS, workspaceCheckpoints } from './workspace-checkpoints.mjs';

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

test('only a conversation’s own folder is kept turn by turn, by where it really is; its turns taken away with it', async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'retainnote-chat-workspace-checkpoints-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const own = await createChatWorkspace(blogRoot);
	const keptOf = workspaceCheckpoints(blogRoot);
	assert.equal(chatWorkspaceOf(blogRoot, own), own);
	// Not one: the notes, an article's folder, the folders' root, one beside them, a link to one.
	await mkdir(join(blogRoot, 'note'));
	await mkdir(join(chatWorkspacesRoot(blogRoot), 'other'));
	await symlink(own, join(chatWorkspacesRoot(blogRoot), 'chat-link'));
	for (const cwd of [blogRoot, join(blogRoot, 'note'), chatWorkspacesRoot(blogRoot), join(chatWorkspacesRoot(blogRoot), 'other'), join(chatWorkspacesRoot(blogRoot), 'chat-link'), join(own, 'sub'), '']) {
		assert.equal(keptOf(cwd), null, cwd);
	}
	const kept = keptOf(own);
	assert.equal(keptOf(own), kept, 'one for each folder');
	assert.equal(kept.root, own);
	assert.equal(kept.limits.budget, WORKSPACE_LIMITS.budget);
	assert.equal(kept.limits.secret('.env'), true);
	assert.equal(kept.limits.secret('out/result.txt'), false);
	await writeFile(join(own, 'result.txt'), '1\n');
	await kept.take();
	assert.equal(kept.gitDir.startsWith(chatCheckpointsFolder(blogRoot)), true);
	assert.equal(existsSync(kept.gitDir), true);
	assert.equal(await removeChatWorkspace(blogRoot, own), true);
	assert.equal(existsSync(kept.gitDir), false);
});
