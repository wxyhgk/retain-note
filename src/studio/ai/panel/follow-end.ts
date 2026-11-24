import { useEffect, useRef, type RefObject } from 'react';

/** Within this of its end, a box that scrolls is at its end. */
const AT_END = 8;

/**
 * A box of a height of its own (a thought being written, a run of steps going on) kept at its end as what is in it
 * grows: opened while `going`, at its end; not once scrolled up in or clicked in (read there), again once scrolled back
 * to its end. Opened when done, at its start. (Going is not watched once it is open: between two steps a turn going on
 * may be drawn a moment as not, and the box would be put at its end again, from where it was read.)
 */
export function useFollowEnd(box: RefObject<HTMLElement | null>, going: boolean): void {
	const goingAtFirst = useRef(going);
	useEffect(() => {
		const node = box.current;
		if (!node) return;
		let atEnd = goingAtFirst.current;
		if (atEnd) node.scrollTop = node.scrollHeight;
		const scrolled = () => {
			atEnd = node.scrollHeight - node.scrollTop - node.clientHeight <= AT_END;
		};
		const reading = () => {
			atEnd = false;
		};
		const grown = new MutationObserver(() => {
			if (atEnd) node.scrollTop = node.scrollHeight;
		});
		node.addEventListener('scroll', scrolled, { passive: true });
		node.addEventListener('pointerdown', reading);
		grown.observe(node, { childList: true, subtree: true, characterData: true });
		return () => {
			node.removeEventListener('scroll', scrolled);
			node.removeEventListener('pointerdown', reading);
			grown.disconnect();
		};
	}, []);
}
