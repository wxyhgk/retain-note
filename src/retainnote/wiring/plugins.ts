// The project's plugins (plugins/*/retainnote.ts: the calculation block, RetainMol…), given the article open, its files and
// their API; told when its file changes; put in again when one is edited.
import { t } from '@blog/i18n/index.mjs';
import { retainnoteFileUrl } from '@blog/document/file-url.mjs';
import { listMiniApps, listPlugins, pluginApi, trashArticleFile, uploadArticleFile } from '../api/client';
import { appBlockFrame } from '../panels/mini-apps';
import { showToast } from '../common/toast';
import { systemNotice } from '../common/system-notice';
import { setFileBlocks } from '../files/article-files';
import { showPluginUi } from '../plugin-ui';
import type { SafeMode } from '../safe-mode';
import { blockForFile, fileHeadWanted, startRetainNotePlugins, retainnotePlugins } from '../plugins';
import { startMods } from '../mods';
import type { ArticlePayload } from '../types';
import type { RetainNote } from './retainnote';

/**
 * `shown`: the article the editor shows, or is about to (the plugins' `ctx.retainnote.shown()`; one beside it while it
 * draws); `shownAt`: the article shown where an element is (`ctx.retainnote.shownAt`); `open`: a page opened in the
 * editor (`ctx.retainnote.pages.open`).
 */
export function startPlugins(retainnote: RetainNote, { shown, shownAt, safe, askAI, open }: { shown(): ArticlePayload | null; shownAt(element: Element): string | null; safe: SafeMode; askAI(text: string): void; open(slug: string): Promise<void> }): void {
	const { shell, session, editor, sidePanel, articleList } = retainnote;

	// Those turned off (插件) are left out; if the list cannot be read, all are put in.
	void listPlugins()
		.then(
			(plugins) => ({ off: plugins.filter((plugin) => !plugin.enabled).map((plugin) => plugin.id), present: plugins.filter((plugin) => plugin.entries.includes('retainnote.ts')).map((plugin) => plugin.id) }),
			() => ({ off: [], present: [] }),
		)
		.then(({ off, present }) => startRetainNotePlugins({
			slug: () => session.slug,
			fileUrl: retainnoteFileUrl,
			save: () => void session.flush(),
			article: () => (session.slug ? { slug: session.slug, title: retainnote.title() || session.slug } : null),
			source() {
				if (!session.slug) return null;
				editor.settle();
				return session.current.source;
			},
			editor: {
				view: () => editor.view(),
				insert: (markdown) => editor.insertMarkdown(markdown),
				insertText(text) {
					const view = editor.view();
					if (!view) return;
					view.dispatch(view.state.tr.insertText(text).scrollIntoView());
					view.focus();
				},
			},
			upload: (slug, folder, file, options) => uploadArticleFile(slug, folder, file, options),
			trash: async (slug, path) => void (await trashArticleFile(slug, path)),
			toast: (message, options = false) => showToast(message, options),
			notice: (title, body = '') => systemNotice(title, body),
			pages: { title: (slug) => articleList.articles().find((article) => article.slug === slug)?.title ?? null, open },
			showPanel: (key) => sidePanel.show(key),
			askAI,
			shown: () => shown()?.slug ?? null,
			shownAt,
			views: {
				get: () => shown()?.chemistryViews ?? {},
				save: (key, entry) => {
					const { format, view, display } = entry as { format: string; view: number[]; display?: unknown };
					return session.saveView(key, format, view, display);
				},
			},
			apps: { frame: appBlockFrame, list: () => listMiniApps().catch(() => []) },
			api: pluginApi,
		}, off, present, { safe: safe.safe }))
		.then((problems) => {
			// Their tabs in the right column, their commands in the left one and on their keys.
			showPluginUi({ setPanels: (panels) => sidePanel.setPanels(panels) });
			if (problems.length) showToast(problems.join('；'), true);
			// 改装 (mods.ts): after the plugins, in their context; the slots followed (in 安全模式 too, the RetainNote's own only).
			startMods({ safe: safe.safe });
		});
	// A file of the article a plugin's block shows (a structure file) is put in as that block, and marked in the file list.
	setFileBlocks(blockForFile, fileHeadWanted);

	// They are told the article's file changed (`retainnote/source-changed`), a moment after the last change.
	let told = { slug: '', source: '' };
	let timer = 0;
	session.subscribe(({ article, source }) => {
		window.clearTimeout(timer);
		if (!article || (article.slug === told.slug && source === told.source)) return;
		timer = window.setTimeout(() => {
			told = { slug: article.slug, source };
			retainnotePlugins.emit('retainnote/source-changed', article.slug, source);
		}, 250);
	});

	// A plugin edited (by hand or by an AI in the terminal) is put in again at once: said here; the article drawn again if its blocks changed.
	retainnotePlugins.on('retainnote/plugins-reloaded', (changed, problems) => {
		showToast(problems.length ? problems.join('；') : t('已重新载入插件：{plugins}', { plugins: changed.join('、') }), problems.length > 0);
	});
	retainnotePlugins.on('retainnote/editor-changed', () => void session.remount());
}
