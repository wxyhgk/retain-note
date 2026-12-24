import { t } from '@blog/i18n/index.mjs';
import { keep, kept } from '../common/kept';
import { openArticleFileInApp, type ExternalEditor } from '../api/article-files';
import { previewKind } from './file-preview';

/**
 * How a file of the article opens from a link to it, for each way of clicking (设置 › 打开文件), as in SiYuan: in the
 * RetainNote (a text file's editor), with the system's program for it (VS Code, Preview…), or shown in Finder. Kept in this
 * browser: a choice of this computer's.
 */
export type FileOpenWay = 'retainnote' | 'app' | 'folder' | 'editor';
export type FileClick = 'click' | 'mod' | 'alt';

const KEY = 'retainnote.fileOpen';
const DEFAULTS: Record<FileClick, FileOpenWay> = { click: 'retainnote', mod: 'app', alt: 'folder' };
const WAYS: FileOpenWay[] = ['retainnote', 'app', 'folder', 'editor'];
const EDITOR = 'retainnote.externalEditor';

export function preferredEditor(editors: ExternalEditor[]): ExternalEditor | undefined {
	const id = kept(EDITOR, '');
	return editors.find((editor) => editor.id === id) ?? editors[0];
}

export function rememberEditor(id: string): void {
	keep(EDITOR, id);
}

export async function openExternalEditor(slug: string, path: string, id: string): Promise<void> {
	await openArticleFileInApp(slug, path, id);
	rememberEditor(id);
}

export function fileOpenWays(): Record<FileClick, FileOpenWay> {
	// Not kept, or not readable: as it comes.
	const chosen = kept<Partial<Record<FileClick, unknown>>>(KEY, {}, (value) => typeof value === 'object');
	const way = (click: FileClick) => (WAYS.includes(chosen[click] as FileOpenWay) ? (chosen[click] as FileOpenWay) : DEFAULTS[click]);
	return { click: way('click'), mod: way('mod'), alt: way('alt') };
}

export function setFileOpenWay(click: FileClick, way: FileOpenWay): void {
	keep(KEY, { ...fileOpenWays(), [click]: way });
}

export function fileOpenWayLabel(way: FileOpenWay): string {
	if (way === 'retainnote') return t('在 RetainNote 里打开');
	if (way === 'app') return t('用默认程序打开');
	if (way === 'editor') return t('用外部编辑器打开');
	return /Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示');
}

export function fileClickLabel(click: FileClick): string {
	const mac = /Mac/u.test(navigator.platform);
	if (click === 'click') return t('单击');
	if (click === 'mod') return mac ? t('⌘ 单击') : t('Ctrl 单击');
	return mac ? t('⌥ 单击') : t('Alt 单击');
}

/** What a click on a link to `path` does: the way chosen for it; a file the RetainNote cannot show (a zip) opens with its program. */
export function fileOpenWayFor(path: string, click: FileClick): FileOpenWay {
	const way = fileOpenWays()[click];
	if (way === 'editor' && previewKind(path) !== 'text') return previewKind(path) ? 'retainnote' : 'app';
	return way === 'retainnote' && !previewKind(path) ? 'app' : way;
}
