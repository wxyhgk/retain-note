import type { ReactNode } from 'react';

import { TodayDashboard } from '../today/TodayDashboard';

/**
 * 今天: what the card shows from the 「今天」 tile of the left column (`view: 'today'`), and when no page is open (an empty
 * workspace). Drawn by mount.tsx in its own React root, in `#today-view` (a `<section class="today-page" data-ui>` filling
 * the card, that scrolls): the dashboard of today/ (what waits for the author, what runs, the brief…).
 */
export function TodayView(): ReactNode {
	return <TodayDashboard />;
}
