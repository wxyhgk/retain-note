import { resolve } from 'node:path';

import { cacheFolderNow } from '../own-names.mjs';
import { checkNoteFiles } from '../files/files-check.mjs';
import { PageErrors } from '../system/page-errors.mjs';

/**
 * 设置 › 维护: what keeps RetainNote well. 出错记录: what went wrong in its pages that nothing caught, told by them and
 * kept in the notes' cache (the browser tests' beside their blog/). 文件检查: the pages' files nothing points at, and
 * what they point at that is not there (moved to the trash by the article files' own route, one at a time).
 * @param {import('../api.mjs').StudioApi} api
 * @param {import('./index.mjs').Studio} studio
 */
export function upkeepRoutes(api, { blogRoot, notesRoot, testing }) {
	const privateRoot = testing.blog ? blogRoot : notesRoot;
	const pageErrors = new PageErrors(cacheFolderNow(resolve(privateRoot), 'page-errors.json'));
	api.post('/page-errors', async ({ json }) => pageErrors.record((await json()) ?? {}));
	api.get('/page-errors', async () => ({ errors: await pageErrors.list() }));
	api.delete('/page-errors', () => pageErrors.clear());
	api.get('/upkeep/files', () => checkNoteFiles(blogRoot));
}
