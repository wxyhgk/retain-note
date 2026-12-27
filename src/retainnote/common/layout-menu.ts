import { AppWindow, Maximize2, PanelRight, PictureInPicture2 } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { showContextMenu, type MenuAction } from './context-menu.ts';

/**
 * 显示方式, as Notion's: in the right column (侧栏), floating over the RetainNote (悬浮), the whole middle (全屏), or a window
 * of the computer's own (新窗口).
 */
export type Layout = 'side' | 'float' | 'full' | 'window';

/**
 * The 显示方式 menu under `anchor`, the way shown `now` ticked (null: none), `go` told the one chosen: the AI panel's,
 * a 小程序's, and theirs in a window of their own (where 新窗口 is `now`).
 */
export function layoutMenu(anchor: HTMLElement, now: Layout | null, go: (layout: Layout) => void): void {
	showContextMenu(layoutItems(now, go), anchor);
}

/** The items of the 显示方式 menu (layoutMenu). */
export function layoutItems(now: Layout | null, go: (layout: Layout) => void): Array<MenuAction | 'separator'> {
	const mark = (layout: Layout) => (layout === now ? '✓' : undefined);
	return [
		{ label: t('侧栏'), icon: PanelRight, hint: mark('side'), action: () => go('side') },
		{ label: t('悬浮'), icon: PictureInPicture2, hint: mark('float'), action: () => go('float') },
		{ label: t('全屏'), icon: Maximize2, hint: mark('full'), action: () => go('full') },
		'separator',
		{ label: t('新窗口'), icon: AppWindow, hint: mark('window'), action: () => go('window') },
	];
}
