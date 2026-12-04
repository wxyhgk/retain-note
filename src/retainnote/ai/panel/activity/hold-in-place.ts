/**
 * A row folded where it is: it stays where it was on the screen. The conversation is a virtual list (Transcript.tsx),
 * a turn's timeline one item of it; a step folded in it, the item shorter, its top above the screen: the list keeps
 * what was under the screen's top by the height lost, the conversation going back up, a long thought folded, to the
 * turns before (2026-12-03). Held: where it was from the scroller's top (`from`: where something else was, a group's
 * foot it was folded from), never under its turn's capsule held at the top; put back each frame the list moves it (the
 * list measures what changed a few frames on, more than once), for a while, or until the author scrolls.
 */
export function holdInPlace(row: HTMLElement, from: HTMLElement = row): void {
	const scroller = row.closest<HTMLElement>('.ai-transcript');
	if (!scroller) return;
	const top = scroller.getBoundingClientRect().top;
	const bar = row.closest('.activity-reply')?.querySelector(':scope > .activity-capsule-bar');
	const under = bar ? bar.getBoundingClientRect().bottom - top + 4 : -Infinity;
	holdAt(row, Math.max(from.getBoundingClientRect().top - top, under));
}

/**
 * `row` held `was` from the top of the conversation's scroller (as holdInPlace: each frame the list moves it, a while).
 * `find`: where it is now — a turn folded is drawn anew by the list (another element), found again by its turn.
 */
export function holdAt(row: HTMLElement, was: number, find: () => HTMLElement | null = () => (row.isConnected ? row : null)): void {
	const scroller = row.closest<HTMLElement>('.ai-transcript');
	if (!scroller) return;
	const top = () => scroller.getBoundingClientRect().top;
	const until = performance.now() + HOLD_MS;
	let held = true;
	const release = () => {
		held = false;
		for (const kind of AUTHOR_SCROLLS) scroller.removeEventListener(kind, release);
	};
	for (const kind of AUTHOR_SCROLLS) scroller.addEventListener(kind, release, { passive: true, once: true });
	// Where the conversation is scrolled to with it there: nothing above it changes as it folds, so this holds while it
	// is not drawn (the list, moving the screen away, let it go: put back there, it is drawn again, and held by itself).
	let at = scroller.scrollTop + (row.getBoundingClientRect().top - top() - was);
	const hold = () => {
		const now = held ? find() : null;
		if (now) {
			const off = now.getBoundingClientRect().top - top() - was;
			if (Math.abs(off) >= 1) scroller.scrollTop += off;
			at = scroller.scrollTop;
		} else if (held && Math.abs(scroller.scrollTop - at) >= 1) scroller.scrollTop = at;
		if (held && performance.now() < until) requestAnimationFrame(hold);
		else release();
	};
	requestAnimationFrame(hold);
}

/** How long a folded row is held (the list has measured and moved by then). */
const HOLD_MS = 700;
/** What the author scrolls by: then the row is theirs to move. */
const AUTHOR_SCROLLS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
