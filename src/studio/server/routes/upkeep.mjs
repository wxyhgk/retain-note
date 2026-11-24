import { resolve } from 'node:path';

import { cacheFolderNow } from '../own-names.mjs';
import { PageErrors } from '../system/page-errors.mjs';

/**
 * 设置 › 维护: what keeps RetainNote well. 出错记录: what went wrong in its pages that nothing caught, told by them and
 * kept in the notes' cache (the browser tests' beside their blog/).
 * @param {import('../api.mjs').StudioApi} api
 * @param {import('./index.mjs').Studio} studio
 */
export function upkeepRoutes(api, { blogRoot, notesRoot, testing }) {
	const privateRoot = testing.blog ? blogRoot : notesRoot;
	const pageErrors = new PageErrors(cacheFolderNow(resolve(privateRoot), 'page-errors.json'));
	api.post('/page-errors', async ({ json }) => pageErrors.record((await json()) ?? {}));
	api.get('/page-errors', async () => ({ errors: await pageErrors.list() }));
	api.delete('/page-errors', () => pageErrors.clear());
}
