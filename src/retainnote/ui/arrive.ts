import { animate } from 'motion';

import { SPRING } from './motion-tokens';

/**
 * Rows of a list that came since it was last drawn (a conversation, a page, a folder unfolded) rising into place
 * (motion's `animate`, as the RetainNote's other comings: motion-tokens.ts), each found by its key among `selector`'s; those
 * there when it was first drawn, and every one drawn again, where they are at once. For lists whose rows are not motion's
 * own (they are dragged by the browser's drag and drop, which motion's elements would take for theirs).
 */
export function arriveNew(root: Element | null | undefined, selector: string, keyOf: (row: HTMLElement) => string | undefined, seen: { current: Set<string> | null }): void {
	if (!root) return;
	const rows = [...root.querySelectorAll<HTMLElement>(selector)];
	const known = seen.current;
	const keys = new Set<string>();
	for (const row of rows) {
		const key = keyOf(row);
		if (!key) continue;
		keys.add(key);
		if (known && !known.has(key)) animate(row, { opacity: [0, 1], y: [-4, 0] }, SPRING);
	}
	seen.current = keys;
}
