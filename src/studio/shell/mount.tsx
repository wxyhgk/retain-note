import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { SITE_TITLE } from '../../consts';
import { ContextMenu } from './ContextMenu';
import { Dialogs } from './dialogs/Dialogs';
import { ActionsContext, shell, type ShellActions } from './shell-state';
import { SideTabs } from './SideTabs';
import { Sidebar } from './Sidebar';
import { followSidebarFold } from './sidebar-fold';
import { StatusLine } from './StatusLine';
import { Toast } from './Toast';
import { TodayView } from './TodayView';
import { TopBar } from './TopBar';

/**
 * The shell drawn by React from here on (page/render.tsx has the server's drawing of it until then): the left column,
 * the bar above the card, the right column's tabs, 今天 in the card and the status line under it, each in its element of
 * the page; and what it opens over the page: dialogs, menus, the message at the bottom. Drawn at once, so that what
 * the rest of the Studio finds in them by id (the page tree's element, 小程序's button…) is there when it looks.
 *
 * Its keys: ⌘\ folds the left column away (sidebar-fold.ts), ⇧⌘J the right one (⌘J is the AI in the editor).
 */
export function mountShell(root: HTMLElement, given: Omit<ShellActions, 'toggleSidebar'>): void {
	const sidebar = root.querySelector<HTMLElement>('.article-sidebar')!;
	const fold = followSidebarFold(root, sidebar);
	const actions: ShellActions = { ...given, toggleSidebar: fold.toggle };
	const parts: Array<[string, ReactNode]> = [
		['.article-sidebar', <Sidebar siteTitle={SITE_TITLE} />],
		['.studio-bar', <TopBar siteTitle={SITE_TITLE} />],
		['.side-tabs', <SideTabs />],
		['#today-view', <TodayView />],
		['.studio-status', <StatusLine />],
		[
			'#ui-layer',
			<>
				<Dialogs />
				<ContextMenu />
				<Toast />
			</>,
		],
	];
	flushSync(() => {
		for (const [selector, part] of parts) createRoot(document.querySelector<HTMLElement>(selector)!).render(<ActionsContext value={actions}>{part}</ActionsContext>);
	});

	// 专注模式: the card alone (studio-page.css).
	shell.subscribe(() => root.classList.toggle('is-focus', shell.get().focus));

	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey) return;
		// ⌘\ (Ctrl+\ elsewhere), by its place: the left column.
		if (!event.shiftKey && event.code === 'Backslash') {
			event.preventDefault();
			fold.toggle();
		}
		// ⇧⌘J: the right column (the AI's, the files', the terminal's), as ArcMD's ⌘J its question panel.
		else if (event.shiftKey && event.code === 'KeyJ') {
			event.preventDefault();
			actions.togglePanel();
		}
	});
}
