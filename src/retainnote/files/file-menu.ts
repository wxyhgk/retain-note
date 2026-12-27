import { AppWindow, Copy, FolderSearch, History, PencilLine, Trash2 } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { menuGroups, type MenuItem } from '../common/context-menu.ts';

/** Where a file is, shown in the system's own window. */
export const revealLabel = (): string => (/Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示'));

type Items = ReadonlyArray<MenuItem | false | null | undefined>;

/**
 * A file's or a folder's menu, named, marked and ordered once for the page's files (文件), the drive's (资料库) and a
 * file's card in the text: opened, and where it is; `own`, what is made of it there; itself (its path, its name, the
 * trash). What is not given is not offered. A folder: `open` is what is put in it.
 */
export function fileMenu(file: { open: Items; inApp?(): void; reveal?(): void; own?: Items; history?(): void; copies?: Items; copyPath?(): void; rename?(): void; trash?(): void; keys?: { rename?: string; trash?: string } }): MenuItem[] {
	const { inApp, reveal, history, copyPath, rename, trash, keys } = file;
	return menuGroups(
		[...file.open, inApp && { label: t('用默认程序打开'), icon: AppWindow, action: inApp }, reveal && { label: revealLabel(), icon: FolderSearch, action: reveal }],
		[...(file.own ?? []), history && { label: t('历史版本…'), icon: History, action: history }],
		[
			...(file.copies ?? []),
			copyPath && { label: t('复制路径'), icon: Copy, action: copyPath },
			rename && { label: t('重命名'), icon: PencilLine, hint: keys?.rename, action: rename },
			trash && { label: t('移到回收站'), icon: Trash2, hint: keys?.trash, danger: true, action: trash },
		],
	);
}
