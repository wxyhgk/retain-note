import type { ReactNode } from 'react';

import { StatusBar } from '../today/StatusBar';

/**
 * The status line: a line of quiet words on the chrome under the page's card (`footer.studio-status`, the card's bottom
 * gutter: 26px high, 12px muted text; gone in 专注模式): what the AI and the calculations are doing (today/StatusBar).
 */
export function StatusLine(): ReactNode {
	return <StatusBar />;
}
