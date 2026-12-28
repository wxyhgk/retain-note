import { readFile } from 'node:fs/promises';
import { articleSummary } from '../../../articles/schemas.mjs';
import { resolve } from 'node:path';
import { ArticleGit } from '../articles/article-git.mjs';
import { ArticleHistory } from '../articles/article-history.mjs';
import { ArticleTemplates } from '../articles/templates.mjs';
import { ArticleLibrary } from '../articles/article-library.mjs';
import { ArticleRepository } from '../articles/article-repository.mjs';
import { ReadingBookmarks } from '../articles/reading-bookmarks.mjs';
import { BlogWatcher } from '../articles/blog-watcher.mjs';
import { textIndexFile } from '../articles/text-index.mjs';
import { DiskBackups } from '../articles/disk-backups.mjs';
import { ToReview } from '../articles/to-review.mjs';
import { articleBundlePaths, chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { OpenPage } from '../articles/open-page.mjs';
import { articleRoutes } from '../routes/articles.mjs';
import { bookmarkRoutes } from '../routes/bookmarks.mjs';
import { templateRoutes } from '../routes/templates.mjs';
import { articleTransferRoutes } from '../routes/article-transfer.mjs';

/** How often the server looks for a change to several pages that another program (a command, an AI) was cut off in. */
const INTERRUPTED_EVERY = 30_000;

export const articlesModule = {
	name: 'articles',
	handoff: {
		version: 1, forward: ['articles', 'history', 'readingBookmarks', 'watcher', 'toReview'],
		methods: {
			templates: ['list', 'render', 'copy', 'save'], articleGit: ['status', 'commit'],
			library: ['addDoi'], openPage: ['set', 'read'],
		},
		functions: ['articleTitle'],
		snapshot: ({ openPage }) => openPage.snapshot(),
	},
	requires: ['notesRoot', 'blogRoot', 'settingsFile', 'testBlogRoot', 'articleFolder'],
	provides: [
		'articles', 'history', 'readingBookmarks', 'templates', 'articleGit', 'library', 'watcher',
		'toReview', 'openPage', 'articleTitle',
	],
	install: installArticles,
	routes: [
		{
			register: articleRoutes,
			requires: [
				'site', 'blogRoot', 'articles', 'migrated', 'history', 'manager', 'articleGit', 'library',
				'codeFiles', 'toReview', 'openPage', 'liveArticles', 'sharing',
			],
		},
		{ register: templateRoutes, requires: ['templates', 'articles'] },
		{ register: articleTransferRoutes, requires: ['articles', 'blogRoot', 'manager', 'site'] },
		{ register: bookmarkRoutes, requires: ['readingBookmarks'] },
	],
};

function installArticles({ notesRoot: notes, blogRoot, settingsFile, testBlogRoot, articleFolder }, life) {
	const { articles, history, readingBookmarks, watcher, toReview } = life.resource('notes', (owner, previous) => {
		const history = new ArticleHistory(blogRoot);
		// What the RetainNote rewrites in other pages (links that follow a page) is kept as a version first; links
		// follow a title once it has stayed a few seconds as typed.
		// 书签 in the margin (reading-bookmarks.mjs): kept in the settings, following an article renamed.
		const readingBookmarks = new ReadingBookmarks(settingsFile);
		// Search looks in the pages' words kept in the notes' .retainnote-cache/ (the browser tests': beside their blog/).
		const articles = new ArticleRepository(blogRoot, { keep: (slug, source) => history.keep(slug, source, 'before-change'), retitleAfter: 3000, searchCache: textIndexFile(testBlogRoot ?? notes), renamed: (from, to) => Promise.all([readingBookmarks.renamed(from, to), backups.renamed(from, to), toReview.renamed(from, to)]) });
		const watcher = new BlogWatcher(blogRoot);
		watcher.adopt(previous?.watcher);
		articles.adopt(previous?.articles);
		articles.textIndex.adopt(previous?.articles.textIndex);
		owner.onClose(() => watcher.close());
		// Only the pages changed are read again for the next search; ready (from what was kept) before the first.
		const unwatchText = articles.textIndex.watch(watcher);
		owner.onActive(() => owner.track(articles.textIndex.refresh()));
		// A page put under another by someone else (an AI editing its file): a page block for it there, as when it is
		// moved in the RetainNote.
		let unfollow = () => {};
		// What an article was before an AI (or anything else) changed it on disk, kept whether it is open or not. Not for
		// the browser tests: each puts its article back from outside, and would find the last test's text kept.
		// 待看 (to-review.mjs): the pages an AI made or changed, till the author has looked at them; kept beside the
		// conversations (chats/to-review.json, out of git), nothing written into the pages. Those changed outside
		// RetainNote (an AI in the terminal, retainnote, MCP) told by the backups; the AI panel's by its turns (assemble.mjs).
		const toReview = new ToReview({ file: resolve(chatsRootOf(blogRoot), 'to-review.json'), blogRoot });
		const backups = new DiskBackups(blogRoot, history, watcher, { outside: (slug, files) => void toReview.touched(slug, { files, by: { outside: true } }).catch(() => {}) });
		toReview.adopt(previous?.toReview);
		backups.adopt(previous?.backups);
		if (!testBlogRoot) owner.onActive(() => owner.track(backups.start()));
		owner.onClose(() => {
			unfollow();
			unwatchText();
			backups.stop();
		});
		// Before anything is learned of the pages: half a change would be taken for the author's own.
		owner.onActive(() => {
			const looking = setInterval(() => void owner.track(articles.finishInterrupted()), INTERRUPTED_EVERY);
			looking.unref?.();
			owner.onClose(() => clearInterval(looking));
		});
		owner.onActive(() => owner.track(articles.finishInterrupted().then(() => articles.followParents())).then(() => {
			if (owner.stopped) return;
			unfollow = watcher.subscribe((changes) => {
				const written = changes.filter((change) => change.paths.includes('') || change.paths.includes('index.md')).map((change) => change.slug);
				if (written.length) articles.followParents(written).catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
			});
		}).catch(error => console.warn(error)));
		return { articles, history, readingBookmarks, watcher, toReview, backups };
	});
	// Page templates: the notes' templates/; the browser tests' beside their copy of blog/.
	const templates = ArticleTemplates.forNotes(notes, testBlogRoot);
	const articleGit = new ArticleGit(blogRoot);
	const library = new ArticleLibrary(blogRoot, articles);
	// The title of an article, as its page says it (a plugin's notice).
	const articleTitle = async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null;
	const openPage = new OpenPage({ articles, blogRoot, articleFolder }, life.state);
	return { articles, history, readingBookmarks, templates, articleGit, library, watcher, toReview, openPage, articleTitle };
}
