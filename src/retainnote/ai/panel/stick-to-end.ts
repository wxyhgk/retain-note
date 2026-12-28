/**
 * The conversation kept at its end while it is read there: as an answer comes and grows, as its rows are drawn and
 * measured once it is opened. react-virtuoso's own following (followOutput) goes by whether it thinks the list is at its
 * end when something comes: the first words that make the list longer than its window may already put it past that
 * (WebKit: the answer then came in below, the list left at its start). And as a long conversation is opened, its rows
 * drawn anew at once, the browser moves the list up under it (WebKit: 500 px, then 1500, short of its end, ↓ showing).
 * Here, it is at its end once scrolled to within `near` of it, by anything; it is read elsewhere once moved up away from
 * it (the wheel, a finger, keys, the scroll bar; a mark of the rail, ⌘F: `leave`) or clicked in, except while its rows are first drawn
 * (SETTLING, a conversation of before opened) with nothing done by the reader: moved then, it is put back. The list growing, it is taken to the end.
 */

/** Sent to the list's scroller by what changes in place where it is read (an answer folded): kept there, not at the end. */
export const LEAVE_END = 'ai-leave-end';

/** How long after its list is made a move up by nothing the reader did is the list's own, put back (ms). */
const SETTLING = 3000;
/** How long after the reader's wheel, finger or key a move is theirs (ms). */
const READING = 500;
/** Ignore subpixel differences between the measured rows and the scroll range. */
export const END_TOLERANCE = 3;
/** How long after the reader pulled the list to its end the following stays on (ms): rows there are
 * still being measured, growing the total, and idle following would leave the last rows short of
 * reach; once measured quiet for this long it turns off again (no trembling loop at rest). */
const REACHED_END_FOR = 2000;

/**
 * Where the list is after a scroll (how far from its end; how far down, and before), and whether the move was the
 * list's own: its rows being drawn, nothing done by the reader.
 */
export type Scrolled = { left: number; top: number; before: number; own: boolean };

/** Whether the list is kept at its end after a scroll, from whether it was. */
export function stuckAfter(stuck: boolean, { left, top, before, own }: Scrolled, near: number): boolean {
	if (left <= near) return true;
	// Moved up (by the reader, or something they asked for): read there. The list's own move, or down: as it was.
	return top < before - 1 && !own ? false : stuck;
}

/** Whether it is to be put back at its end: kept there, and moved short of it by the list itself.
 * Short of it by more than a few pixels: within that, fractional row heights being re-measured move
 * the end a pixel at a time, and putting it right every frame reads as trembling at the bottom. */
export function putBack(stuck: boolean, { left, own }: Scrolled): boolean {
	return stuck && own && left > END_TOLERANCE;
}

/**
 * `scroller` (the list's scroller; `content`, what grows in it; `over`, what is over its rows) kept at its end while it is read there; `atEnd`, whether
 * it begins so (opened at its end, not where it was read); `settle`, whether its rows are many when it is made (a
 * conversation of before opened, not a new one begun: only then does the list move itself as they are drawn). `toEnd` puts it there (react-virtuoso's scrollToIndex: the
 * rows there drawn). Returns what stops it, what says the reader is taken elsewhere (`leave`; `away`: to a place found, kept there
 * until they move the list themselves, however near its end, or till `back`), and what takes them to its
 * end and keeps them there (`toEndAgain`).
 */
export function stickToEnd(scroller: HTMLElement, content: HTMLElement, { atEnd, settle, lastIndex, over = null, follow }: { atEnd: boolean; settle: boolean; lastIndex: () => number; over?: HTMLElement | null; follow?: () => boolean }, toEnd: () => void, near: number): { stop(): void; leave(): void; away(): void; back(): void; toEndAgain(): void } {
	let stuck = atEnd;
	// Taken to a place found (`away`), nothing done by the reader since: a scroll near the end is that going-to's, or the
	// following's last, told of after it.
	let gone = false;
	// A reader at the actual bottom stays there across late layout changes.
	// Merely being near it is enough to follow a stream, not to move an idle reader.
	let pinned = atEnd;
	const made = performance.now();
	let before = scroller.scrollTop;
	let inputAt = -Infinity;
	let endTouchedAt = -Infinity;
	let held = false;
	let frame = 0;
	const left = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
	let width = scroller.clientWidth;
	// While wheeling down through the last screen, keep the last row from moving
	// back down the screen when earlier rows are measured. Its top is independent
	// of new text appended to the answer. Never add a wheel delta ourselves.
	let downward = false;
	let anchor: { row: Element; top: number } | null = null;
	const holdProgress = () => {
		if (!downward || performance.now() - inputAt >= READING) return;
		const row = content.lastElementChild;
		if (!row || row.getAttribute('data-index') !== String(lastIndex())) return;
		const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
		if (anchor?.row === row && top > anchor.top + END_TOLERANCE) {
			scroller.scrollTop += top - anchor.top;
		} else if (left() <= scroller.clientHeight) {
			anchor = { row, top };
		}
	};
	// Only retry estimated jumps while opening, streaming or just after reaching the end.
	const following = () => follow?.() || (settle && performance.now() - made < SETTLING) || performance.now() - endTouchedAt < REACHED_END_FOR;
	const later = () => {
		frame ||= requestAnimationFrame(() => {
			frame = 0;
			holdProgress();
			if (stuck && following() && left() > END_TOLERANCE) toEnd();
		});
	};
	/** How tall what is over the rows was at the last scroll: changed since, the move is the list's own (the browser keeping what is read in place). */
	let overHeight = over?.offsetHeight ?? 0;
	/**
	 * How tall the whole list was at the last scroll: changed since (an answer coming in below while a turn's steps fold
	 * above it), a move up with it is the browser's (its scroll anchoring keeping a row in place), not the reader's: the
	 * list was left a few pixels up and then not followed, the answer coming in below it out of sight.
	 */
	let listHeight = scroller.scrollHeight;
	/**
	 * The rows changed height and react-virtuoso has yet to measure them (its next animation frame; the scroll events of
	 * that frame come before): a scroll it hears of meanwhile it reads by the old heights. The list at its new end was
	 * then past every row to it: all taken off the page and put back, a tall widget in one begun anew, growing again,
	 * round and round. Kept from it till it has measured (it reads where the list is as it does), then told.
	 */
	let measuring = 0;
	let withheld = false;
	let telling = false;
	const measuredSoon = () => {
		// Asked for after react-virtuoso's own (its observer is there before this one): run after it, in the same frame.
		measuring ||= requestAnimationFrame(() => {
			measuring = 0;
			if (!withheld) return;
			withheld = false;
			telling = true;
			scroller.dispatchEvent(new Event('scroll'));
			telling = false;
		});
	};
	const scrolled = (event: Event) => {
		if (event.target !== scroller || telling) return;
		if (measuring) {
			event.stopImmediatePropagation();
			withheld = true;
		}
		const at = performance.now();
		if (downward && at - inputAt < READING) {
			holdProgress();
			if (anchor) later();
		}
		const height = over?.offsetHeight ?? 0;
		const shifted = height !== overHeight || scroller.scrollHeight !== listHeight;
		overHeight = height;
		listHeight = scroller.scrollHeight;
		const resized = width !== scroller.clientWidth;
		const own = !held && (resized || ((shifted || (settle && at - made < SETTLING)) && at - inputAt >= READING));
		const now: Scrolled = { left: left(), top: scroller.scrollTop, before, own };
		if (now.left <= near) endTouchedAt = at;
		// Virtuoso synchronously replaces rows in its scroll handler. The browser can clamp
		// scrollTop during that swap even when the final scrollHeight is unchanged, so no
		// ResizeObserver fires. Check once before paint if this scroll actually hit the end.
		if (now.left <= END_TOLERANCE || putBack(stuck, now)) later();
		stuck = !gone && stuckAfter(stuck, now, near);
		if (now.left <= END_TOLERANCE) pinned = true;
		else if (!own) pinned = false;
		before = scroller.scrollTop;
	};
	const input = () => {
		gone = false;
		inputAt = performance.now();
		downward = false;
		anchor = null;
	};
	const wheel = (event: WheelEvent) => {
		if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaY <= 0) return input();
		gone = false;
		const at = performance.now();
		if (at - inputAt >= READING) anchor = null;
		inputAt = at;
		downward = true;
	};
	// Clicked in (a step opened, words selected): read there, as a box scrolled in is; what it opens grows down
	// from where it was clicked, not taken up to the end. Not what changes nothing where it is (`data-keeps-end`: the
	// 要点's 现在整理, 更新, 复制 at the conversation's start).
	const down = (event: PointerEvent) => {
		if (event.target instanceof Element && event.target.closest('[data-keeps-end]')) return;
		held = true;
		stuck = false;
		input();
	};
	const up = () => {
		if (!held) return;
		held = false;
		input();
	};
	const space = content.parentElement?.classList.contains('ai-items-space') ? content.parentElement : null;
	let reserved = 0;
	const grown = new ResizeObserver((entries) => {
		// A synchronous layout while an answer is temporarily empty can clamp scrollTop
		// to the previous turn. The final size can be unchanged, so there is no resize
		// to repair it afterwards. Reserve the last measured height through that layout.
		// On a real shrink release the space in this same frame.
		const size = entries.find((entry) => entry.target === content)?.borderBoxSize[0];
		const previous = reserved;
		if (size) measuredSoon();
		if (space && size) {
			// At fractional display scales scrollTop snaps to device pixels while the
			// rows measure in CSS fractions. Leave a pixel of room for rounding in
			// either direction so a one-pixel remeasurement doesn't move the text.
			const height = size.blockSize;
			if (height > reserved || reserved - height > END_TOLERANCE) {
				const scale = window.devicePixelRatio;
				reserved = height > scroller.clientHeight ? Math.ceil((height + 1) * scale) / scale : height;
				space.style.minHeight = `${reserved}px`;
			}
		}
		// The same scroller is moved between the sidebar and the full chat.
		// Chromium can reset scrollTop during the move, even after settling.
		if (width !== scroller.clientWidth) {
			width = scroller.clientWidth;
			anchor = null;
			if (stuck && width > 0) {
				endTouchedAt = performance.now();
				if (left() > END_TOLERANCE) scroller.scrollTop = scroller.scrollHeight;
			}
		}
		holdProgress();
		if (!stuck || !width) return;
		// ResizeObserver runs before paint. Waiting for the next animation frame here
		// exposes the previous answer for a frame (or indefinitely after settling).
		// When the reserved height changes, align to the new device pixel even if
		// the previous scroll position was only a fraction away from the bottom.
		const short = left() > END_TOLERANCE;
		if (pinned && (short || previous !== reserved) && content.lastElementChild?.getAttribute('data-index') === String(lastIndex())) {
			scroller.scrollTop = scroller.scrollHeight;
		} else if (short) later();
	});
	// Something of what is read folded or opened where it is (回答折叠, AnswerFold.tsx): read there, not taken to the end.
	const leave = () => {
		gone = false;
		stuck = false;
		downward = false;
		anchor = null;
	};
	const away = () => {
		leave();
		gone = true;
	};
	const toEndAgain = () => {
		gone = false;
		stuck = true;
		pinned = true;
		downward = false;
		anchor = null;
		// The rows on the way are only guessed at till drawn: put right for a while (REACHED_END_FOR), a turn going on or not.
		endTouchedAt = performance.now();
		later();
	};
	scroller.addEventListener(LEAVE_END, leave);
	// Read the user's position before Virtuoso's non-capturing handler redraws the list.
	scroller.addEventListener('scroll', scrolled, { capture: true, passive: true });
	scroller.addEventListener('wheel', wheel, { passive: true });
	for (const name of ['touchmove', 'keydown'] as const) scroller.addEventListener(name, input, { passive: true });
	scroller.addEventListener('pointerdown', down, { passive: true });
	window.addEventListener('pointerup', up, { passive: true });
	// Its border box: react-virtuoso stands for the rows not drawn by the list's padding.
	grown.observe(content, { box: 'border-box' });
	grown.observe(scroller);
	// What is over the rows (`over`: the 要点 at the conversation's start, come or grown after them): the rows at the end
	// drawn already, only moved down; the list taken down with them, to its very end (as react-virtuoso's following does;
	// its last row aligned to the bottom would leave out what is under it).
	const above = new ResizeObserver(() => {
		if (!stuck || (!pinned && !following()) || left() <= END_TOLERANCE) return;
		scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
	});
	if (over) above.observe(over, { box: 'border-box' });
	if (stuck && left() > END_TOLERANCE) later();
	return {
		stop() {
			cancelAnimationFrame(frame);
			cancelAnimationFrame(measuring);
			scroller.removeEventListener(LEAVE_END, leave);
			scroller.removeEventListener('scroll', scrolled, true);
			scroller.removeEventListener('wheel', wheel);
			for (const name of ['touchmove', 'keydown'] as const) scroller.removeEventListener(name, input);
			scroller.removeEventListener('pointerdown', down);
			window.removeEventListener('pointerup', up);
			grown.disconnect();
			if (space) space.style.minHeight = '';
			above.disconnect();
		},
		leave,
		away,
		back: () => { gone = false; },
		toEndAgain,
	};
}
