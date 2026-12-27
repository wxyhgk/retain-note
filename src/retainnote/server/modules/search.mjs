import { watch } from 'node:fs';
import { NotesIndex } from '../articles/notes-index.mjs';
import { ArticleFilesText, articleFilesTextFolder } from '../articles/article-files-text.mjs';
import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { SemanticIndex, semanticIndexFile } from '../semantic/semantic-index.mjs';
import { semanticRoutes } from '../routes/semantic.mjs';
import { searchRoutes } from '../routes/search.mjs';

export const searchModule = {
	name: 'search',
	requires: ['blogRoot', 'privateRoot', 'embeddingSettings', 'driveText', 'watcher', 'testBlogRoot', 'warn'],
	provides: ['semantic', 'notesIndex', 'articleFilesText'],
	install: installSearch,
	routes: [
		{ register: searchRoutes, requires: ['articles', 'history', 'blogRoot', 'site', 'articleFilesText', 'notesIndex'] },
		{ register: semanticRoutes, requires: ['semantic'] },
	],
};

function installSearch({ blogRoot, privateRoot, embeddingSettings, driveText, watcher, testBlogRoot, warn }, life) {
	// The words of the files attached to the pages (img/, assets/), for ⌘K: read once something is searched for.
	const articleFilesText = new ArticleFilesText(blogRoot, articleFilesTextFolder(privateRoot));
	// Load publishing plugins only when indexing code or checking a page. Even the
	// first index needs the actual fences (a molecule or job is not source code).
	const notesIndex = new NotesIndex(blogRoot, {
		fences: () => import('../articles/markdown-pipeline.mjs').then((pipeline) => pipeline.blockFences, () => []),
	});
	// 按意思搜: the notes, the drive's words and the conversations, given vectors by the model of 设置 › AI › 按意思搜 (none
	// set: nothing done), in the background, kept in the notes' .retainnote-cache/ (the browser tests' beside their blog/).
	const semantic = new SemanticIndex({
		file: semanticIndexFile(privateRoot),
		settings: embeddingSettings,
		blogRoot,
		chatsRoot: chatsRootOf(blogRoot),
		driveText,
		warn,
	});
	// After an edit (a page, a conversation), once it has stayed a moment; as it starts, once it has settled.
	const unwatchPages = watcher.subscribe(() => semantic.schedule());
	let chatsWatcher = null;
	try {
		chatsWatcher = watch(chatsRootOf(blogRoot), { recursive: true }, () => semantic.schedule());
		chatsWatcher.unref?.();
		chatsWatcher.on('error', () => chatsWatcher?.close());
	} catch {
		// No chats/ yet: the next pass after an edit finds those begun meanwhile.
	}
	const firstPass = setTimeout(() => semantic.schedule(0), testBlogRoot ? 0 : 8000).unref();
	life.onClose(() => {
		clearTimeout(firstPass);
		unwatchPages();
		chatsWatcher?.close();
		semantic.close();
	});
	return { semantic, notesIndex, articleFilesText };
}
