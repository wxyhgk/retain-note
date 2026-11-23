import type { ReactNode } from 'react';

/**
 * 今天: what the card shows from the 「今天」 tile of the left column (`view: 'today'`), and when no page is open (an empty
 * workspace). Drawn by mount.tsx in its own React root, in `#today-view` (a `<section class="today-page" data-ui>` filling
 * the card, that scrolls), inside the shell's ActionsContext: `useShell()` and `useActions()` (openPage, newPage,
 * openChat, showView…) are there. Its content is made elsewhere; for now nothing.
 */
export function TodayView(): ReactNode {
	return null;
}
