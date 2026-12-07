import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { checkpointsGitDir } from '@blog/agents/turn-checkpoints.mjs';
import { t } from '@blog/i18n/index.mjs';

const workspaceCache = (blogRoot) => resolve(dirname(blogRoot), '.retainnote-cache', 'conversation-workspaces');

/**
 * Where the conversations' own folders are: the notes folder's private cache (beside blog/). Counted as the notes' (what
 * another device may look at, chat-file-view.mjs) wherever blog/ is: a test server's blog/ is in the system's temporary
 * folder, not in the notes folder.
 */
export const chatWorkspacesRoot = (blogRoot) => workspaceCache(blogRoot);

/**
 * Where each conversation's own folder is kept as it was before and after each turn (turn-checkpoints.mjs, a repository
 * for each folder): beside the folders, out of them (never seen by the AI working there).
 */
export const chatCheckpointsFolder = (blogRoot) => resolve(dirname(blogRoot), '.retainnote-cache', 'conversation-checkpoints');

/** A conversation's own empty working folder, outside the articles and their local instructions. */
export async function createChatWorkspace(blogRoot) {
	const root = workspaceCache(blogRoot);
	await mkdir(root, { recursive: true });
	return mkdtemp(join(root, 'chat-'));
}

/** Removes only a direct chat workspace created beneath this notes folder's private cache. */
export async function removeChatWorkspace(blogRoot, cwd) {
	if (typeof cwd !== 'string' || !cwd) return false;
	const root = await realpath(workspaceCache(blogRoot)).catch(() => null);
	const target = await realpath(cwd).catch(() => null);
	if (!root || !target) return false;
	const fromRoot = relative(root, target);
	if (!fromRoot || fromRoot.startsWith(`..${sep}`) || fromRoot === '..' || fromRoot.includes(sep) || !basename(fromRoot).startsWith('chat-')) return false;
	await rm(target, { recursive: true, force: true });
	// Its turns kept as they were, with it.
	await rm(checkpointsGitDir(target, chatCheckpointsFolder(blogRoot)), { recursive: true, force: true }).catch(() => {});
	return true;
}

/** Whether an existing session runs in one of the isolated chat workspaces. */
export function isChatWorkspace(blogRoot, cwd) {
	if (typeof cwd !== 'string' || !cwd) return false;
	const fromRoot = relative(workspaceCache(blogRoot), resolve(cwd));
	return Boolean(fromRoot && fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !fromRoot.includes(sep) && basename(fromRoot).startsWith('chat-'));
}

/**
 * `cwd`, where it really is, if it is one of the conversations' own folders (a folder, not a link to one, directly in
 * their root, which may itself be reached by a link: /var is /private/var on a Mac); else null.
 */
export function chatWorkspaceOf(blogRoot, cwd) {
	if (typeof cwd !== 'string' || !cwd) return null;
	const root = workspaceCache(blogRoot);
	let realRoot = root;
	try {
		realRoot = realpathSync(root);
	} catch {
		return null;
	}
	const folder = resolve(cwd);
	const fromRoot = [root, realRoot].map((each) => relative(each, folder)).find((tail) => tail && tail !== '..' && !tail.startsWith(`..${sep}`) && !tail.includes(sep));
	if (!fromRoot || !fromRoot.startsWith('chat-')) return null;
	try {
		if (!lstatSync(folder).isDirectory()) return null;
		return realpathSync(folder);
	} catch {
		return null;
	}
}

/** Resolve an explicitly selected article or registered repository to its working directory. */
export async function resolveChatWorkspace({ blogRoot, workspace, articles, articleFolder, repositories }) {
	if (workspace === undefined || workspace?.type === 'chat') return createChatWorkspace(blogRoot);
	if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace)) throw refuseWorkspace();

	let path;
	if (workspace.type === 'article' && typeof workspace.slug === 'string') {
		const found = (await articles.list()).some((article) => article.slug === workspace.slug);
		if (!found) throw Object.assign(new Error(t('没有这一页')), { statusCode: 404, code: 'WORKSPACE_NOT_FOUND' });
		path = articleFolder(workspace.slug);
	} else if (workspace.type === 'repo' && typeof workspace.id === 'string') {
		const repo = (await repositories.list()).find((entry) => entry.id === workspace.id);
		if (!repo) throw Object.assign(new Error(t('没有这个代码仓库')), { statusCode: 404, code: 'WORKSPACE_NOT_FOUND' });
		path = repo.path;
	} else {
		throw refuseWorkspace();
	}

	const resolved = await realpath(path).catch(() => null);
	if (!resolved || !(await stat(resolved).catch(() => null))?.isDirectory()) {
		throw Object.assign(new Error(t('这个工作目录已经不存在')), { statusCode: 404, code: 'WORKSPACE_NOT_FOUND' });
	}
	return resolved;
}

function refuseWorkspace() {
	return Object.assign(new Error(t('工作目录必须是对话、笔记页面或已登记的代码仓库')), { statusCode: 400, code: 'INVALID_WORKSPACE' });
}
