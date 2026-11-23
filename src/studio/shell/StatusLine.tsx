import type { ReactNode } from 'react';

/**
 * The status line: a line of quiet words on the chrome under the page's card (`footer.studio-status`, the card's bottom
 * gutter: 26px high, 12px muted text; gone in 专注模式). Drawn by mount.tsx in its own React root, inside the shell's
 * ActionsContext: `useShell()` and `useActions()` are there. Its content is made elsewhere; for now nothing.
 */
export function StatusLine(): ReactNode {
	return null;
}
