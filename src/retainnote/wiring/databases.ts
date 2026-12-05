import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { t } from '@blog/i18n/index.mjs';
import { addDatabaseRow, aiColumnStatus, articleFileUrl, cancelAiColumn, changeDatabaseColumns, fillAiColumn, createDatabase, databaseInfo, databaseRows, detachDatabase, getArticle, listTemplates, setArticleParent, setDatabaseConfig, setDatabaseTitle, setDatabaseValue, setDatabaseValues } from '../api/client';
import { showToast } from '../common/toast';
import { watchAiColumns } from '../common/disk-events';
import { RetainNoteApiError } from '../api/http';
import { openSettings } from '../shell/dialogs/ask';
import { setDatabaseSpace } from '../editor/database/database-block';
import { setDatabaseDrop } from '../editor/database/database-drop';
import { within } from '../pages/tree/page-tree';
import { trackWrite } from '../state/writes';
import type { createPeekEditor } from './peek-editor';
import type { RetainNote } from './retainnote';

/**
 * 数据库, wired to the RetainNote: pages dragged into one, and what its block asks (its rows, their values, its columns, a
 * database made or taken out of a page). `peekEditor`: where a row's text is being written (wiring/peek-editor.ts).
 */
export function wireDatabases(retainnote: RetainNote, peekEditor: ReturnType<typeof createPeekEditor>): void {
	// 数据库: a database is a page (`type: database`), its rows the pages under it (server/articles/databases.mjs); its
	// block in its own page is it, a block in another page shows it.
	// Pages dragged into a database (a page's line, a page from the tree): rows of it, in order, where they were let go.
	// Not the database itself nor a page it is under (the page open, chosen in the tree with the others by the first
	// ⌘-click, is often the one the database is in); not one under another of them (it goes along with that one).
	setDatabaseDrop(async (database, pages, place) => {
		const articles = retainnote.articleList.articles();
		const taken = pages.filter((page) => !within(articles, database, page));
		const moved = taken.filter((page) => !taken.some((other) => other !== page && within(articles, page, other)));
		const failed: string[] = [];
		let at = place;
		for (const page of moved) {
			try {
				await trackWrite(() => setArticleParent(page, database, at));
				at = { after: page };
			} catch (error) {
				failed.push(error instanceof Error ? error.message : t('未知错误'));
			}
		}
		if (failed.length) showToast(t('没能放进数据库：{error}', { error: [...new Set(failed)].join('；') }), true);
		void retainnote.articleList.load();
		window.dispatchEvent(new CustomEvent('retainnote:database-rows', { detail: database }));
	});

	setDatabaseSpace({
		page() {
			const article = retainnote.session.current.article;
			return article ? { slug: article.slug, database: article.properties?.type === 'database' } : null;
		},
		host: (slug) => ({
			rows: async () => (await databaseRows(slug)).rows,
			// A row whose text is being written in the side peek: that saved first, read again after (peek-editor.ts).
			setValue: async (row, column, value) => (await peekEditor.around(row, () => trackWrite(() => setDatabaseValue(row, column.name, column.type, value)))).value,
			setValues: async (row, entries) => (await peekEditor.around(row, () => trackWrite(() => setDatabaseValues(row, entries.map(({ column, value }) => ({ column: column.name, type: column.type, value })))))).values,
			setTitle: async (row, title) => {
				await peekEditor.around(row, () => trackWrite(() => setDatabaseTitle(row, title)));
				void retainnote.articleList.load();
			},
			async addRow(row) {
				const made = await trackWrite(() => addDatabaseRow(slug, row));
				void retainnote.articleList.load();
				return made.slug;
			},
			changeColumns: async (change) => void (await trackWrite(() => changeDatabaseColumns(slug, change))),
			async removeRow(row) {
				const article = retainnote.articleList.articles().find((entry) => entry.slug === row);
				if (article) await retainnote.articleActions.remove(article);
			},
			async removeRows(slugs) {
				const pages = retainnote.articleList.articles().filter((entry) => slugs.includes(entry.slug));
				if (pages.length) await retainnote.articleActions.removeMany(pages);
			},
			async moveRow(row, place) {
				await trackWrite(() => setArticleParent(row, slug, place));
				void retainnote.articleList.load();
			},
			open(row) {
				retainnote.showView('editor');
				void retainnote.session.open(row);
			},
			templates: async () => (await listTemplates()).templates,
			toast: (message, error) => showToast(message, error),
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
		saveConfig: async (slug, config) => void (await trackWrite(() => setDatabaseConfig(slug, config))),
		async rename(slug, title) {
			await trackWrite(() => setDatabaseTitle(slug, title));
			void retainnote.articleList.load();
		},
		async create() {
			const made = await trackWrite(() => createDatabase('', retainnote.session.slug ?? ''));
			void retainnote.articleList.load();
			return made.slug;
		},
		async detach(text) {
			const page = retainnote.session.slug;
			if (!page) throw new Error(t('没有打开页面'));
			const made = await trackWrite(() => detachDatabase(page, text));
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
