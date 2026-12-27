import { basename, dirname, resolve } from 'node:path';
import { assertArticleSlug } from '../../../articles/bundle-paths.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ProgramLockBusyError, withProgramLock } from '../files/program-lock.mjs';
import { cacheFolder } from '../own-names.mjs';

/**
 * One lock per page, held by whichever program of the RetainNote's writes it: read, worked out and written while no
 * other one does. In the notes' cache, never in the page's folder (that can be renamed, or go to the trash, while its
 * lock is held). Editors and git know nothing of it: what they write is looked for again right before the page is
 * replaced (`ArticleRepository`), which leaves only the instant between the two.
 */
export const pageLockPath = (blogRoot, slug) =>
	cacheFolder(dirname(resolve(blogRoot)), 'locks', basename(resolve(blogRoot)), `${assertArticleSlug(slug)}.lock`);

/** Another program has been writing the page for as long as this one could wait. Nothing was written; asked again, it may do. */
export class PageBusyError extends Error {
	constructor(slug) {
		super(t('页面 {slug} 正被另一个程序改着，没有写入，请稍后再试', { slug }));
		this.name = 'PageBusyError';
		this.statusCode = 503;
		this.code = 'PAGE_BUSY';
	}
}

/**
 * Runs `task` holding the locks of `slugs`, taken in the order of their names: two that need the same pages then
 * never each hold the one the other waits for. Not to be asked for a page inside a task holding another.
 * @template T
 * @param {string} blogRoot
 * @param {string | string[]} slugs
 * @param {() => T | Promise<T>} task
 * @param {{ wait?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withPageLocks(blogRoot, slugs, task, options) {
	const [first, ...rest] = [...new Set([slugs].flat())].sort();
	if (first === undefined) return task();
	try {
		return await withProgramLock(pageLockPath(blogRoot, first), () => withPageLocks(blogRoot, rest, task, options), options);
	} catch (error) {
		if (error instanceof ProgramLockBusyError) throw new PageBusyError(first);
		throw error;
	}
}
