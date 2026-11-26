import { basename, dirname, relative, resolve, sep } from 'node:path';

import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';

export function assertArticleSlug(slug) {
	if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) {
		throw new RetainNotePathError('slug 只能包含小写字母、数字和连字符');
	}
	return slug;
}

export function resolveInside(root, ...segments) {
	const resolvedRoot = resolve(root);
	const target = resolve(resolvedRoot, ...segments);
	const pathFromRoot = relative(resolvedRoot, target);
	if (pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`) || pathFromRoot.includes('\0')) {
		throw new RetainNotePathError('路径超出允许的文章目录');
	}
	return target;
}

/**
 * Where the AI panel's conversations are kept (@blog/agents/chat-store.mjs): `chats/` beside `blog/` (or, for another folder of articles, as the browser
 * tests' copy, the folder of that name with `-chats`).
 */
export function chatsRootOf(blogRoot) {
	const root = resolve(blogRoot);
	return basename(root) === 'blog' ? resolve(dirname(root), 'chats') : `${root}-chats`;
}

/**
 * The author's preferences the agents read first (`.agents/memory/preferences.md` at the notes' root, beside `blog/`;
 * out of git): for another folder of articles, as the browser tests' copy, the folder of that name with `-agents`.
 */
export function preferencesFileOf(blogRoot) {
	const root = resolve(blogRoot);
	return basename(root) === 'blog' ? resolve(dirname(root), '.agents', 'memory', 'preferences.md') : resolve(`${root}-agents`, 'memory', 'preferences.md');
}

/** The RetainNote's own code repositories (代码仓库): `repos/` beside blog/, out of its git as chats/ is. */
export function reposRootOf(blogRoot) {
	const root = resolve(blogRoot);
	return basename(root) === 'blog' ? resolve(dirname(root), 'repos') : `${root}-repos`;
}

export function articleBundlePaths(blogRoot, slug) {
	const safeSlug = assertArticleSlug(slug);
	const directory = resolveInside(blogRoot, safeSlug);
	return Object.freeze({
		directory,
		markdown: resolveInside(directory, 'index.md'),
		views: resolveInside(directory, 'article.views.json'),
		img: resolveInside(directory, 'img'),
		assets: resolveInside(directory, 'assets'),
		ai: resolveInside(directory, 'ai'),
	});
}

export class RetainNotePathError extends Error {
	constructor(message) {
		super(message);
		this.name = 'RetainNotePathError';
		this.statusCode = 400;
	}
}
