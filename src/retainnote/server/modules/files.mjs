import { resolve } from 'node:path';
import { ArticleFiles } from '../articles/article-files.mjs';
import { CodeFilePreviews } from '../articles/code-file-previews.mjs';
import { ArticleFileManager, TRASH_FOLDER } from '../files/file-manager.mjs';
import { FileRepository } from '../files/file-repository.mjs';
import { decodePathComponent, sendFile, sendJson } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';
import { articleFileRoutes } from '../routes/article-files.mjs';

export const filesModule = {
	name: 'files',
	handoff: {
		version: 1,
		methods: {
			files: ['list', 'open', 'read', 'snapshot', 'stream'],
			manager: [
				'uploadLimitFor', 'list', 'upload', 'copyFrom', 'createFolder', 'move', 'trash', 'restore',
				'trashArticle', 'trashPlace', 'restoreArticle', 'listTrash', 'purge', 'locate',
			],
			codeFiles: ['figure'], articleFiles: ['move'],
		},
		fields: { files: ['blogRoot', 'sizeLimit'], manager: ['blogRoot', 'trashRoot', 'history', 'uploadSizeLimit'] },
	},
	requires: ['blogRoot', 'articles', 'privateRoot'],
	provides: ['files', 'manager', 'codeFiles', 'articleFiles'],
	install: installFiles,
	routes: [
		{ register: articleFileRoutes, requires: ['files', 'manager', 'articleFiles', 'drive', 'testing', 'blogRoot'] },
	],
};

function installFiles({ blogRoot, articles, privateRoot }, life) {
	const files = new FileRepository(blogRoot);
	const codeFiles = new CodeFilePreviews(files, { kept: life.keep('previews', () => new Map()) });
	// Removed files wait here, outside blog/ and ignored by git, until someone empties it.
	const manager = new ArticleFileManager(blogRoot, {
		trashRoot: resolve(privateRoot, TRASH_FOLDER),
	});
	const articleFiles = new ArticleFiles(articles, manager);
	life.use(async (request, response, rawPathname) => {
		const publicFileMatch = rawPathname.match(/^\/article-assets\/([^/]+)\/([^/]+)\/(.+)$/u);
		if (!publicFileMatch || request.method !== 'GET') return false;
		try {
			const slug = decodePathComponent(publicFileMatch[1]);
			const root = decodePathComponent(publicFileMatch[2]);
			const resourcePath = decodePathComponent(publicFileMatch[3]);
			await sendFile(response, await life.services.files.stream(slug, root, resourcePath, { range: request.headers.range }));
		} catch (error) {
			const message = error instanceof Error ? error.message : t('页面资源读取失败');
			const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
			sendJson(response, status, { error: message });
		}
		return true;
	});
	return { files, manager, codeFiles, articleFiles };
}
