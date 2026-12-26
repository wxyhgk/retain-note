import { join, resolve } from 'node:path';

import { chatsRootOf, reposRootOf } from '../../../articles/bundle-paths.mjs';
import { TEXT_FOLDER } from '../drive/drive-text.mjs';
import { cacheFolder, codeCache } from '../own-names.mjs';
import { checkNoteFiles } from '../files/files-check.mjs';
import { PageErrors } from '../system/page-errors.mjs';
import { storageUse } from '../system/storage-use.mjs';

/**
 * 设置 › 维护: what keeps RetainNote well. 出错记录: what went wrong in its pages that nothing caught, told by them and
 * kept in the notes' cache (the browser tests' beside their blog/). 文件检查: the pages' files nothing points at, and
 * what they point at that is not there (moved to the trash by the article files' own route, one at a time). 存储占用:
 * the space the notes and what is kept beside them take.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'blogRoot' | 'notesRoot' | 'projectRoot' | 'testing' | 'manager' | 'drive'>} retainnote
 */
export function upkeepRoutes(api, { blogRoot, notesRoot, projectRoot, testing, manager, drive }) {
	const privateRoot = testing.blog ? blogRoot : notesRoot;
	const pageErrors = new PageErrors(cacheFolder(privateRoot, 'page-errors.json'));
	api.post('/page-errors', async ({ json }) => pageErrors.record((await json()) ?? {}));
	api.get('/page-errors', async () => ({ errors: await pageErrors.list() }));
	api.delete('/page-errors', () => pageErrors.clear());
	api.get('/upkeep/files', () => checkNoteFiles(blogRoot));
	api.get('/upkeep/storage', async () => {
		const driveRoot = await drive.root().catch(() => null);
		return storageUse({
			blogRoot,
			chatsRoot: chatsRootOf(blogRoot),
			// The browser tests' notes are the code's own folder: its apps/ are the RetainNote's, not theirs.
			appsRoot: testing.blog ? null : join(notesRoot, 'apps'),
			reposRoot: reposRootOf(blogRoot),
			trashRoot: manager.trashRoot,
			notesCaches: [cacheFolder(privateRoot)],
			driveText: driveRoot ? join(driveRoot, TEXT_FOLDER) : null,
			// The code's, when it is not where the notes are (it is, for notes and code in one folder: counted once).
			codeCaches: resolve(projectRoot) === resolve(privateRoot) ? [] : [codeCache(projectRoot)],
		});
	});
}
