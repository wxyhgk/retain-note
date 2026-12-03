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
	const top = () => scroller.getBoundingClientRect().top;
	const bar = row.closest('.activity-reply')?.querySelector(':scope > .activity-capsule-bar');
	const under = bar ? bar.getBoundingClientRect().bottom - top() + 4 : -Infinity;
	const was = Math.max(from.getBoundingClientRect().top - top(), under);
	const until = performance.now() + HOLD_MS;
	let held = true;
	const release = () => {
		held = false;
		for (const kind of AUTHOR_SCROLLS) scroller.removeEventListener(kind, release);
	};
	for (const kind of AUTHOR_SCROLLS) scroller.addEventListener(kind, release, { passive: true, once: true });
	const hold = () => {
		if (!held || !row.isConnected) return release();
		const off = row.getBoundingClientRect().top - top() - was;
		if (Math.abs(off) >= 1) scroller.scrollTop += off;
		if (performance.now() < until) requestAnimationFrame(hold);
		else release();
	};
	requestAnimationFrame(hold);
}

/** How long a folded row is held (the list has measured and moved by then). */
const HOLD_MS = 700;
/** What the author scrolls by: then the row is theirs to move. */
const AUTHOR_SCROLLS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
