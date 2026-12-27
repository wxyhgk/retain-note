import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { SITE_TITLE } from '../../consts';
import { retainnoteRoot } from '../common/page-errors';
import { ChatManager } from './ChatManager';
import { ContextMenu } from './ContextMenu';
import { Dialogs } from './dialogs/Dialogs';
import { ActionsContext, shell, type ShellActions } from './shell-state';
import { Sidebar } from './Sidebar';
import { Tips } from './Tips';
import { Toast } from './Toast';
import { TopBar } from './TopBar';
import { barDrag } from './bar-drag';
import { columnsMotion } from '../panels/columns-motion';
import { narrowDrawer } from './narrow-drawer';
import { sidebarEdge } from './sidebar-edge';
import { hotView } from '../updates/views';
import { SideTabs as BuiltInSideTabs } from './SideTabs';
import * as SideTabsHost from './SideTabs.host';

const SideTabs = hotView('side-tabs', 'SideTabs', BuiltInSideTabs, SideTabsHost);

/**
 * The shell drawn by React from here on (page/render.tsx has the server's drawing of it until then): the left column,
 * the bar above the middle and the right column's tabs, each in its element of the page; and what it opens over the page: dialogs, menus, the message at the bottom. Drawn at once, so that what
 * the rest of the RetainNote finds in them by id (the page tree's element, 小程序's button…) is there when it looks.
 */
export function mountShell(root: HTMLElement, actions: ShellActions): void {
	const parts: Array<[string, ReactNode]> = [
		['.article-sidebar', <Sidebar siteTitle={SITE_TITLE} />],
		['.retainnote-bar', <TopBar />],
		['.side-tabs', <SideTabs />],
		['#chat-manager', <ChatManager />],
		[
			'#ui-layer',
			<>
				<Dialogs />
				<ContextMenu />
				<Toast />
				<Tips />
			</>,
		],
	];
	flushSync(() => {
		for (const [selector, part] of parts) retainnoteRoot(document.querySelector<HTMLElement>(selector)!, selector).render(<ActionsContext value={actions}>{part}</ActionsContext>);
	});

	// The column folded, as the grid has it (page/retainnote-page.css); folded at first on a narrow window.
	// Folded or unfolded: the column springs to it (columns-motion.ts).
	shell.subscribe(() => {
		const collapsed = shell.get().sidebarCollapsed;
		if (root.classList.contains('sidebar-collapsed') === collapsed) return;
		const sidebar = root.querySelector<HTMLElement>('.article-sidebar');
		// Unfolded while it is slid out over the page: there already, it stays put.
		if (!collapsed && root.classList.contains('sidebar-peek')) return void root.classList.remove('sidebar-collapsed');
		columnsMotion(root).change(() => root.classList.toggle('sidebar-collapsed', collapsed), sidebar ? { element: sidebar, shown: !collapsed } : undefined);
	});
	if (window.matchMedia('(max-width: 720px)').matches) shell.set({ sidebarCollapsed: true });
	// Its edge: dragged wider; folded, slid out from the window's left edge (sidebar-edge.ts).
	sidebarEdge(root);
	// A drawer on a narrow window: away by a tap beside it, a swipe, a page opened (narrow-drawer.ts).
	narrowDrawer(root);
	// The bar drags the window (in the app): a press on it away from its controls (bar-drag.ts).
	barDrag(document.querySelector<HTMLElement>('.retainnote-bar'));
}
