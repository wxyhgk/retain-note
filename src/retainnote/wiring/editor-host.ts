import type { EditorView } from '@milkdown/prose/view';
import { Columns2, FileText, SquareArrowOutUpRight } from '@blog/icons/index.ts';
import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { t } from '@blog/i18n/index.mjs';
import { articleFileHead, articleFileUrl, articleGlance, codeFileFigure, copyPageFiles, uploadArticleFile } from '../api/client';
import { showContextMenu } from '../common/context-menu';
import { showToast } from '../common/toast';
import type { RetainNoteEditorHost } from '../editor/retainnote-editor';
import { linkPath } from '../files/article-files';
import { uploadFolderFor } from '../files/file-tree';
import type { createQuickFind } from '../shell/dialogs/ask';
import type { createDrive } from './drive';
import type { createLibrary } from './library';
import type { createPages } from './pages';
import type { RetainNote } from './retainnote';

/** What the editors' host uses besides the RetainNote's parts: read when used (some are made after the editor). */
export type EditorHostParts = {
	readonly drive: ReturnType<typeof createDrive>;
	readonly quickFind: ReturnType<typeof createQuickFind>;
	readonly pages: ReturnType<typeof createPages>;
	readonly library: ReturnType<typeof createLibrary>;
	insertTemplate(view: EditorView): void;
	/** 在旁边打开: a page in the column beside the article open (wiring/side-article.ts), read only; at a heading of it. */
	openBeside(slug: string, heading?: string): void;
	/** 在新标签页打开: the page open stays in its own tab (shell/new-tab.ts). */
	openInNewTab(slug: string, heading?: string): void;
	/** Page blocks cut from `from` and pasted in the open page: their pages under it (wiring/move-blocks.ts). */
	cutPages(from: string, pages: string[]): void;
};

/**
 * What an editor of a page asks of the RetainNote, for the page `slugOf()` names: the open article's (the editor in the
 * middle), or a database row's (the one in its side peek, wiring/peek-editor.ts). `own`: what differs between them.
 */
export type OwnEditorHost = Pick<RetainNoteEditorHost, 'subPage' | 'moveBlocks' | 'editFile' | 'openFile' | 'fileMenu' | 'changed' | 'selectionChanged' | 'openArticle' | 'makePage' | 'enterPage' | 'askAI' | 'writeWithAI' | 'ocrPdf' | 'recognize' | 'reviewing' | 'shown' | 'reading' | 'linkMenu' | 'pictureSizes' | 'drawing'>;

/** The hosts of the RetainNote's editors (the article's in the middle, a database row's in its side peek). */
export function editorHosts(retainnote: RetainNote, parts: EditorHostParts): (slugOf: () => string | null, own: OwnEditorHost) => RetainNoteEditorHost {
	return function editorHost(slugOf: () => string | null, own: OwnEditorHost): RetainNoteEditorHost {
		// The 文件 panel lists the open article's files: the peek's row has its own, not listed there.
		const listed = () => (slugOf() !== null && slugOf() === retainnote.session.slug ? retainnote.filePanel.entries() : []);
		return {
			// Files dropped or pasted into the editor, and its image uploads, go into its page's folder.
			files: {
				async upload(files) {
					const slug = slugOf();
					if (!slug) throw new Error(t('页面尚未载入'));
					const paths: string[] = [];
					try {
						for (const file of files) paths.push((await uploadArticleFile(slug, uploadFolderFor(null, file), file)).path);
					} finally {
						void retainnote.filePanel.refresh();
					}
					return paths;
				},
				fromDrive: (path) => parts.drive.copyFromDrive(path),
				withPictures: (markdown) => parts.drive.withArticlePictures(markdown),
				head: async (path) => {
					const slug = slugOf();
					return slug ? articleFileHead(slug, path) : null;
				},
				page: () => slugOf(),
				async fromPage(from, paths) {
					const slug = slugOf();
					if (!slug) throw new Error(t('页面尚未载入'));
					try {
						return await copyPageFiles(slug, from, paths);
					} finally {
						void retainnote.filePanel.refresh();
					}
				},
				// (The article's in the middle only: a database row's in the side peek saves its own page, not yet written then.)
				cutPages: (from, pages) => {
					if (slugOf() !== null && slugOf() === retainnote.session.slug) parts.cutPages(from, pages);
				},
				pageLinks: (slugs) =>
					slugs.flatMap((slug) => {
						const article = slug === slugOf() ? undefined : retainnote.articleList.articles().find((entry) => entry.slug === slug);
						return article ? [`[${(article.title || t('无标题')).replace(/[[\]\\]/gu, '\\$&')}](${articleAddress(article.kind, article.slug)})`] : [];
					}),
				report: showToast,
			},
			fileUrl: (src) => {
				const slug = slugOf();
				return slug ? articleFileUrl(slug, src) : src;
			},
			codeFile: (reference, language, meta) => {
				const slug = slugOf();
				return slug ? codeFileFigure(slug, reference, language, meta) : Promise.reject(new Error(t('页面尚未载入')));
			},
			fileSize: (path) => listed().find((entry) => entry.path === path)?.size ?? null,
			insertTemplate: (view) => parts.insertTemplate(view),
			async pickArticle() {
				const open = slugOf();
				const picked = await parts.quickFind.pick(open);
				if (picked && 'create' in picked) return parts.pages.makeLinkedPage(picked.create);
				const article = retainnote.articleList.articles().find((entry) => entry.slug === picked?.slug);
				if (!article || !picked) return null;
				const href = articleAddress(article.kind, article.slug);
				// One of its headings (`页面#标题`): its words, after the page's unless it is this page.
				if (picked.heading) return { title: article.slug === open ? picked.heading.text : `${article.title} › ${picked.heading.text}`, href: `${href}#${picked.heading.id}` };
				return { title: article.title, href };
			},
			glance: (slug, heading) => articleGlance(slug, heading),
			async pickMention() {
				const slug = slugOf();
				const files = listed().filter((entry) => entry.kind === 'file' && /^(?:img|assets)\//u.test(entry.path)).map(({ path, size }) => ({ path, size }));
				const picked = await parts.quickFind.mention(files);
				if (!picked) return null;
				if ('date' in picked) return { text: picked.date };
				if ('slug' in picked) {
					const article = retainnote.articleList.articles().find((entry) => entry.slug === picked.slug);
					return article ? { title: article.title, href: articleAddress(article.kind, article.slug) } : null;
				}
				const path = 'file' in picked ? picked.file : slug ? await parts.drive.copyFromDrive(picked.drive).catch((error: unknown) => (showToast(error instanceof Error ? error.message : String(error), true), null)) : null;
				if (!path) return null;
				void retainnote.filePanel.refresh();
				return { title: path.split('/').pop() ?? path, href: linkPath(path) };
			},
			pickCitation: () => parts.library.pick(),
			articleTitle: (slug) => retainnote.articleList.articles().find((entry) => entry.slug === slug)?.title ?? null,
			// A link to a page, right-clicked: opened as a click opens it, or beside the article open.
			openInNewTab: (slug, heading) => parts.openInNewTab(slug, heading),
			linkMenu: (slug, heading, at) =>
				showContextMenu(
					[
						{ label: t('打开'), icon: FileText, action: () => own.openArticle(slug, heading || undefined) },
						{ label: t('在新标签页打开'), icon: SquareArrowOutUpRight, action: () => parts.openInNewTab(slug, heading || undefined) },
						{ label: t('在旁边打开'), icon: Columns2, action: () => parts.openBeside(slug, heading || undefined) },
					],
					at,
				),
			...own,
		};
	};
}
