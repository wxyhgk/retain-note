// The open article's files (a script, an input, data, a PDF…): opened as the author chose for a click (设置 › 打开文件),
// shown as what they are, edited, their earlier versions; a file card's ⋯.
import { t } from '@blog/i18n/index.mjs';
import { textFileLanguage } from '@blog/markdown/code-files/languages.mjs';
import { openOfficeFile } from '@blog/office/viewer.ts';
import { AppWindow, Copy, Eye, FolderSearch, History } from '../icons/index.ts';
import { externalEditors, openArticleFileInApp, revealArticleFile } from '../api/client';
import { showContextMenu } from '../common/context-menu';
import { showToast } from '../common/toast';
import { openFileEditor } from '../files/file-editor';
import { openFileHistory } from '../files/file-history-view';
import { fileOpenWayFor, openExternalEditor, preferredEditor, type FileClick } from '../files/file-open';
import { openFilePreview } from '../files/file-preview';
import type { RetainNote } from './retainnote';

export type ArticleFiles = ReturnType<typeof createArticleFiles>;

/** Made before the editor and the file panel: each part read when a file is opened, long after. */
export function createArticleFiles(retainnote: RetainNote, attachText: (text: string) => void) {
	const failed = (error: unknown) => showToast(error instanceof Error ? error.message : String(error), true);
	/** A file of the article written again here: its previews in the article drawn again, the files listed anew. */
	const changed = (path: string) => {
		retainnote.editor.redrawCodeFile(path);
		void retainnote.filePanel.refresh();
	};

	/** A text file of the article open (a script, an input, data) to read and change; its previews drawn again once saved. */
	function edit(path: string, initial?: 'history'): void {
		const slug = retainnote.session.slug;
		if (!slug) return;
		openFileEditor({ slug, path, initial, attachText, toast: (message, error) => showToast(message, error), saved: changed });
	}

	/** A file of the article shown in the RetainNote as what it is (file-preview.ts): a PDF, a picture, a table, its editor… */
	function preview(path: string): void {
		const slug = retainnote.session.slug;
		if (!slug) return;
		openFilePreview({
			slug,
			path,
			toast: (message, error) => showToast(message, error),
			edit: (file) => edit(file),
			viewOffice: (url, name) => void openOfficeFile(url, name),
			restored: () => changed(path),
		});
	}

	/** A file's earlier versions (kept before it was written over): in its editor's 历史版本 tab, or alone for a file not edited here. */
	function history(path: string): void {
		const slug = retainnote.session.slug;
		if (!slug) return;
		if (textFileLanguage(path)) return edit(path, 'history');
		openFileHistory({ slug, path, toast: (message, error) => showToast(message, error), restored: () => changed(path) });
	}

	/** A file of the article opened as the author chose for this click (设置 › 打开文件): its editor here, its program, Finder. */
	function open(path: string, click: FileClick = 'click'): void {
		const slug = retainnote.session.slug;
		if (!slug) return;
		const way = fileOpenWayFor(path, click);
		if (way === 'retainnote') preview(path);
		else if (way === 'editor') {
			void externalEditors().then(async (list) => {
				const selected = preferredEditor(list);
				if (!selected) throw new Error(t('没有可用的外部编辑器'));
				await openExternalEditor(slug, path, selected.id);
			}).catch((error) => {
				failed(error);
				if (slug === retainnote.session.slug) edit(path);
			});
		}
		else if (way === 'app') openArticleFileInApp(slug, path).catch(failed);
		else revealArticleFile(slug, path).catch(failed);
	}

	/** A file card's ⋯ (article-links.ts): its file opened, shown, its history, its path. */
	function menu(path: string, anchor: HTMLElement): void {
		const slug = retainnote.session.slug;
		if (!slug) return;
		showContextMenu(
			[
				{ label: t('打开'), icon: Eye, action: () => preview(path) },
				{ label: t('用默认程序打开'), icon: AppWindow, action: () => void openArticleFileInApp(slug, path).catch(failed) },
				{ label: /Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示'), icon: FolderSearch, action: () => void revealArticleFile(slug, path).catch(failed) },
				{ label: t('历史版本…'), icon: History, action: () => history(path) },
				'separator',
				{ label: t('复制路径'), icon: Copy, action: () => void navigator.clipboard.writeText(`./${path}`).then(() => showToast(t('已复制路径')), failed) },
			],
			anchor,
		);
	}

	return { edit, preview, history, open, menu };
}
