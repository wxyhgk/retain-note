import { useCallback, useEffect, useState, type CSSProperties } from 'react';

/**
 * A thought being written, in a window a few lines high under its row: its latest lines, the window easing down to
 * them as they come, faded at the top and bottom once there is more than fits. Over, its row says how long it thought,
 * the whole of it opened from there.
 *
 * After Open Vetta's LiveThinkingView (packages/theme-ui/src/chat/LiveThinkingView.tsx, Apache-2.0; THIRD_PARTY_NOTICES.md):
 * its window's height, fade, easing and snapping as there; our classes for its Tailwind ones, and only the end of a
 * long thought put in it (what is far above the window is never seen in it).
 */

/** The window's height (px): three lines of 12px text at 1.6. */
const VIEWPORT_HEIGHT = 64;
/** How far the fade at its edges reaches (px). */
const FADE_SIZE = 16;
/** How much of the way to its end the window moves each frame: the smaller, the longer it trails. */
const SCROLL_EASING = 0.14;
/**
 * Within this of its end (px) the window is put there at once, not eased: a thought comes a line or two at a time, and
 * easing each of them was a frame drawn 60 times a second for as long as it thought. Only a long way (a conversation
 * switched to, much come at once) is eased.
 */
const SNAP_DISTANCE_PX = 48;
/** How much of the end of a long thought is put in the window (characters). */
const SHOWN_END = 1200;

function prefersReducedMotion(): boolean {
	return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The window kept at its end as text comes: eased there after each change, stopped once there. */
function useTrailingScrollToBottom(element: HTMLDivElement | null, text: string): boolean {
	const [overflowing, setOverflowing] = useState(false);
	useEffect(() => {
		if (!element) {
			setOverflowing(false);
			return;
		}
		const reduced = prefersReducedMotion();
		let cancelled = false;
		let frame = 0;
		let easing = false;
		const step = (): void => {
			if (cancelled) return;
			const target = element.scrollHeight - element.clientHeight;
			setOverflowing((before) => (before === target > 1 ? before : target > 1));
			const delta = target - element.scrollTop;
			// Decided in the first frame: a short way put at once; once easing, eased to the end (no jump near it).
			if (reduced || (!easing && Math.abs(delta) <= SNAP_DISTANCE_PX) || Math.abs(delta) < 0.5) {
				element.scrollTop = target;
				return;
			}
			easing = true;
			element.scrollTop += delta * SCROLL_EASING;
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelled = true;
			cancelAnimationFrame(frame);
		};
	}, [element, text]);
	return overflowing;
}

/** A thought as plain lines: its emphasis and code marks left out (the window is too small for Markdown). */
const plain = (text: string) => text.replace(/\*\*|__|`+/gu, '').replace(/^\s{0,3}#{1,6}\s+/gmu, '');

export function ThinkingWindow({ text }: { text: string }) {
	const [element, setElement] = useState<HTMLDivElement | null>(null);
	const [shown, setShown] = useState(false);
	const ref = useCallback((node: HTMLDivElement | null) => setElement(node), []);
	const end = text.length > SHOWN_END ? `…${text.slice(-SHOWN_END)}` : text;
	const overflowing = useTrailingScrollToBottom(element, end);
	// Opened as it is first drawn (its rows growing to it, not there at once).
	useEffect(() => {
		const frame = requestAnimationFrame(() => setShown(true));
		return () => cancelAnimationFrame(frame);
	}, []);
	const mask = overflowing ? `linear-gradient(to bottom, transparent 0, currentColor ${FADE_SIZE}px, currentColor calc(100% - ${FADE_SIZE}px), transparent 100%)` : undefined;
	const style: CSSProperties = { maxHeight: VIEWPORT_HEIGHT, ...(mask ? { WebkitMaskImage: mask, maskImage: mask } : {}) };
	return (
		<div className="ai-thinking" data-shown={shown || undefined} aria-hidden="true">
			<div className="ai-thinking-clip">
				<div ref={ref} className="ai-thinking-window" style={style}>
					<div className="ai-thinking-text">{plain(end).trim()}</div>
				</div>
			</div>
		</div>
	);
}
