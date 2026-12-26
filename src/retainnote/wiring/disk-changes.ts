// Something changed in the notes (blog/): the terminal, Finder, another editor, an AI. What each part does about it.
import { retainnoteFileUrl } from '@blog/document/file-url.mjs';
import { BIBLIOGRAPHY_PATH } from '@blog/markdown/references/bibtex.mjs';
import { officeFilesChanged } from '@blog/office/card.ts';
import { watchDisk } from '../common/disk-events';
import { databasesTouched } from '../editor/database/database-changes';
import type { createBacklinks } from '../pages/backlinks';
import type { createPageSnapshot } from '../pages/page-snapshot';
import type { createMiniApps } from '../panels/mini-apps';
import { retainnotePlugins } from '../plugins';
import { ARTICLE_TEXT_FILES } from '../disk-change.mjs';
import { isOwnWriter } from '../api/http';
import { wroteJustNow } from '../state/writes';
import type { createAiChat } from './ai-chat';
import type { createLibrary } from './library';
import type { RetainNote } from './retainnote';
import type { connectWindows } from './windows';

type Parts = {
	miniApps: ReturnType<typeof createMiniApps>;
	windows: ReturnType<typeof connectWindows>;
	snapshot: ReturnType<typeof createPageSnapshot>;
	backlinks: ReturnType<typeof createBacklinks>;
	chat: ReturnType<typeof createAiChat>;
	library: ReturnType<typeof createLibrary>;
	/** Asks git, a moment after, which articles have changes not committed. */
	refreshGit(): void;
};

export function followDisk(retainnote: RetainNote, { miniApps, windows, snapshot, backlinks, chat, library, refreshGit }: Parts): void {
	const { session, articleList, filePanel } = retainnote;
	function refreshDerived() {
		miniApps.notesChanged();
		windows.tell('notes-changed');
		snapshot.changed();
		backlinks.changed();
		refreshGit();
	}
	watchDisk((changes) => {
		for (const change of changes) session.invalidatePage(change.slug);
		refreshDerived();
		articleList.changedOnDisk(changes);
		// Every article's, for the plugins that follow more than the open one (a calculation that ended on another page).
		retainnotePlugins.emit('retainnote/disk-changed', changes);
		// A database's rows or settings changed (an AI's set_row_props, edit_database): the views showing it read them
		// again (DatabaseView.tsx, DatabaseLinked.tsx); not for the RetainNote's own writes (the view wrote them itself).
		if (!wroteJustNow()) for (const database of databasesTouched(articleList.articles(), changes)) window.dispatchEvent(new CustomEvent('retainnote:database-rows', { detail: database }));
		const change = changes.find((entry) => entry.slug === session.slug);
		if (!change) return;
		void filePanel.refresh();
		// The AI at work, writing the article bit by bit: its text looked over once its turn is over, not at each bit; its
		// other files (a widget's page, the data one reads, an output) shown as they are now, as it works on them.
		const text = change.paths.filter((path) => ARTICLE_TEXT_FILES.includes(path));
		const otherText = text.filter((path) => !isOwnWriter(change.writers?.[path]));
		// The invitation room applies external changes. Its hidden owner editor reloads once on leaving.
		if (text.length && !document.querySelector('[data-page-share]') && !chat.hold({ slug: change.slug, paths: otherText })) session.changedOnDisk(change.paths);
		retainnotePlugins.emit('retainnote/files-changed', change.slug, change.paths);
		officeFilesChanged(change.paths.map((path) => retainnoteFileUrl(change.slug, path)));
		if (change.paths.includes(BIBLIOGRAPHY_PATH)) void library.load(change.slug);
	}, () => {
		session.invalidatePage();
		// The server restarted or the cursor expired. Read current state and let the editor merge any unsaved changes.
		refreshDerived();
		void articleList.load().catch(() => {});
		const slug = session.slug;
		if (!slug) return;
		void filePanel.refresh();
		void library.load(slug);
		if (!document.querySelector('[data-page-share]') && !chat.hold({ slug, paths: ARTICLE_TEXT_FILES })) session.changedOnDisk(ARTICLE_TEXT_FILES);
	});
}
