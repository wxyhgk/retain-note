import { useEffect, type RefObject } from 'react';

/**
 * A box of a height of its own (a thought, a run of steps), faded at the edge it can be scrolled on to: at its top when
 * there is more above, at its bottom when there is more below (`data-more-above`, `data-more-below`; the fades are in
 * ai-panel.css). Watched as it is scrolled, as it changes size and as what is in it grows.
 *
 * After DeepSeek Harness (MIT, Copyright (c) 2026 DeepSeek): the edges of
 * packages/client/ui-chat/src/client/chat/use-process-scroll.ts and the fades of ChatGroupSeat.module.css.
 * See THIRD_PARTY_NOTICES.md.
 */
export function useScrollEdges(box: RefObject<HTMLElement | null>): void {
	useEffect(() => {
		const node = box.current;
		if (!node) return;
		let frame = 0;
		const sync = () => {
			frame = 0;
			const above = node.scrollTop > 1;
			const below = node.scrollTop < node.scrollHeight - node.clientHeight - 1;
			node.toggleAttribute('data-more-above', above);
			node.toggleAttribute('data-more-below', below);
		};
		const later = () => {
			frame ||= requestAnimationFrame(sync);
		};
		sync();
		node.addEventListener('scroll', later, { passive: true });
		const resized = new ResizeObserver(later);
		resized.observe(node);
		const grown = new MutationObserver(later);
		grown.observe(node, { childList: true, subtree: true, characterData: true });
		return () => {
			node.removeEventListener('scroll', later);
			resized.disconnect();
			grown.disconnect();
			cancelAnimationFrame(frame);
		};
	}, []);
}
