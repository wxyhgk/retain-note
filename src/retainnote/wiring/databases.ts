import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { t } from '@blog/i18n/index.mjs';
import { freeSlug } from '@blog/document/page-names.ts';
import { addDatabaseRow, aiColumnStatus, articleFileUrl, cancelAiColumn, changeDatabaseColumns, fillAiColumn, createDatabase, databaseInfo, databaseRows, detachDatabase, duplicateArticle, getArticle, listTemplates, setArticleParent, setDatabaseConfig, setDatabaseTitle, setDatabaseValue, setDatabaseValues, type PagePlace } from '../api/client';
import { showToast } from '../common/toast';
import { watchAiColumns } from '../common/disk-events';
import { RetainNoteApiError } from '../api/http';
import { openSettings } from '../shell/dialogs/ask';
import { setDatabaseSpace } from '../editor/database/database-block';
import { setDatabaseDrop } from '../editor/database/database-drop';
import { setRowMove } from '../common/row-drag';
import { within } from '../pages/tree/page-tree';
import type { createPeekEditor } from './peek-editor';
import type { RetainNote } from './retainnote';

/**
 * 数据库, wired to the RetainNote: pages dragged into one, and what its block asks (its rows, their values, its columns, a
 * database made or taken out of a page). `peekEditor`: where a row's text is being written (wiring/peek-editor.ts).
 */
export function wireDatabases(retainnote: RetainNote, peekEditor: ReturnType<typeof createPeekEditor>, attachText: (text: string) => void, openInNewTab: (slug: string) => void, movePagesTo: (slugs: string[]) => Promise<void>, movePages: (slugs: string[], parent: string, place?: PagePlace) => Promise<void>): void {
	/** The rows moved, one whose text is being written in the side peek saved first. */
	const saved = (rows: string[], move: () => Promise<void>) => rows.reduce((then, row) => () => peekEditor.around(row, then), move)();
	// 数据库: a database is a page (`type: database`), its rows the pages under it (server/articles/databases.mjs); its
	// block in its own page is it, a block in another page shows it.
	// Pages dragged into a database (a page's line, a page from the tree): rows of it, in order, where they were let go.
	// Not the database itself nor a page it is under (the page open, chosen in the tree with the others by the first
	// ⌘-click, is often the one the database is in); not one under another of them (it goes along with that one).
	setDatabaseDrop(async (database, pages, place) => {
		const articles = retainnote.articleList.articles();
		const taken = pages.filter((page) => !within(articles, database, page));
		const moved = taken.filter((page) => !taken.some((other) => other !== page && within(articles, page, other)));
		if (moved.length) await movePages(moved, database, place);
	});
	// Rows dragged out of a database: onto a page of the tree, among the lines of the page open.
	setRowMove({
		accepts(rows, parent) {
			const articles = retainnote.articleList.articles();
			return !rows.some((row) => within(articles, parent, row)) && articles.some((article) => rows.includes(article.slug) && article.parent !== parent);
		},
		move: (rows, parent, place) => saved(rows, () => movePages(rows, parent, place)),
		page() {
			const article = retainnote.session.current.article;
			return article && article.properties?.type !== 'database' ? article.slug : null;
		},
	});

	setDatabaseSpace({
		page() {
			const article = retainnote.session.current.article;
			return article ? { slug: article.slug, database: article.properties?.type === 'database' } : null;
		},
		host: (slug) => ({
			askAi: attachText,
			title: () => retainnote.articleList.articles().find(page => page.slug === slug)?.title || slug,
			rows: async () => (await databaseRows(slug)).rows,
			// A row whose text is being written in the side peek: that saved first, read again after (peek-editor.ts).
			setValue: async (row, column, value) => (await peekEditor.around(row, () => setDatabaseValue(row, column.name, column.type, value))).value,
			setValues: async (row, entries) => (await peekEditor.around(row, () => setDatabaseValues(row, entries.map(({ column, value }) => ({ column: column.name, type: column.type, value }))))).values,
			setTitle: async (row, title) => {
				await peekEditor.around(row, () => setDatabaseTitle(row, title));
				void retainnote.articleList.load();
			},
			async addRow(row) {
				const made = await addDatabaseRow(slug, row);
				void retainnote.articleList.load();
				return made.slug;
			},
			changeColumns: async (change) => void (await changeDatabaseColumns(slug, change)),
			async removeRow(row) {
				const article = retainnote.articleList.articles().find((entry) => entry.slug === row);
				if (article) await retainnote.articleActions.remove(article);
			},
			async removeRows(slugs) {
				const pages = retainnote.articleList.articles().filter((entry) => slugs.includes(entry.slug));
				if (pages.length) await retainnote.articleActions.removeMany(pages);
			},
			async duplicateRow(row) {
				const to = freeSlug(`${row}-copy`, (await retainnote.articleList.load()).map((page) => page.slug));
				await peekEditor.around(row, () => duplicateArticle(row, to));
				await setArticleParent(to, slug, { after: row });
				void retainnote.articleList.load();
			},
			relocateRows: (rows) => saved(rows, () => movePagesTo(rows)),
			takeRows: (rows, place) => saved(rows, () => movePages(rows, slug, place)),
			async moveRow(row, place) {
				await setArticleParent(row, slug, place);
				void retainnote.articleList.load();
			},
			openInNewTab: (row) => openInNewTab(row),
			open(row) {
				retainnote.showView('editor');
				void retainnote.session.open(row);
			},
			templates: async () => (await listTemplates()).templates,
			toast: (message, error, undo) => showToast(message, { error, ...(undo ? { action: { label: t('撤销'), run: undo } } : {}) }),
			rowBody: async (row) => parseRetainNoteDocument((await getArticle(row)).source).body.raw,
			fileUrl: (row, src) => articleFileUrl(row, src),
			writeRow: peekEditor,
			// AI 列 (server/articles/ai-columns.mjs): filled on the server by the cheap model; none chosen, said so with the way to one.
			ai: {
				status: () => aiColumnStatus(slug),
				async fill(asked) {
					try {
						return await fillAiColumn(slug, asked);
					} catch (error) {
						if (!(error instanceof RetainNoteApiError) || error.code !== 'no-model') throw error;
						showToast(error.message, { error: true, action: { label: t('去填 key'), run: () => openSettings('auto', 'cheap-model') } });
						return null;
					}
				},
				cancel: async (column) => void (await cancelAiColumn(slug, column)),
				watch: (onEvent, again) => watchAiColumns((event) => event.database === slug && onEvent(event), again),
				chooseModel: () => openSettings('auto', 'cheap-model'),
			},
		}),
		info: (slug) => databaseInfo(slug),
		saveConfig: async (slug, config) => void (await setDatabaseConfig(slug, config)),
		async rename(slug, title) {
			await setDatabaseTitle(slug, title);
			void retainnote.articleList.load();
		},
		async create() {
			const made = await createDatabase('', retainnote.session.slug ?? '');
			void retainnote.articleList.load();
			return made.slug;
		},
		async detach(text) {
			const page = retainnote.session.slug;
			if (!page) throw new Error(t('没有打开页面'));
			const made = await detachDatabase(page, text);
			void retainnote.articleList.load();
			return made.slug;
		},
		open(slug) {
			retainnote.showView('editor');
			void retainnote.session.open(slug);
		},
		toast: (message, error) => showToast(message, error),
	});
}
