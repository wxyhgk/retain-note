import { useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

import { fitted, followPointer, resized, type Edge, type LoosePlace, type Place, type Size } from './floating-box';

export type FloatingBoxDrag = {
	/** Where it is once it was moved or sized (null: where it first went, left to its own style). */
	box: LoosePlace | null;
	/** The pointer pressed on its bar: it moves with it. */
	move(event: ReactPointerEvent<HTMLElement>): void;
	/** The pointer pressed on its grip at `edge`: it is sized from there. */
	size(event: ReactPointerEvent<HTMLElement>, edge: Edge): void;
};

/**
 * A box of React's (问问, ai/panel/Aside.tsx) moved by its bar and sized from its edges and corners, as floating-box.ts
 * does the others: kept inside the window, no smaller than `smallest`. `tall`: whether it has a height of its own before
 * it is moved (a size kept) rather than as tall as what is in it; `moving`, the class it has meanwhile; `sized`, told
 * the place it was sized to.
 */
export function useFloatingBox(node: RefObject<HTMLElement | null>, options: { smallest: Size; margin: number; tall: boolean; moving?: string; sized?(place: Place): void }): FloatingBoxDrag {
	const [box, setBox] = useState<LoosePlace | null>(null);
	const { smallest, margin } = options;

	function drag(from: ReactPointerEvent<HTMLElement>, edge: Edge | null): void {
		const element = node.current;
		if (from.button !== 0 || !element) return;
		const rect = element.getBoundingClientRect();
		const start: LoosePlace = { left: rect.left, top: rect.top, width: rect.width, height: edge ? rect.height : (box?.height ?? (options.tall ? rect.height : null)) };
		let last = start;
		if (options.moving) element.classList.add(options.moving);
		followPointer(
			from.nativeEvent,
			from.currentTarget,
			(dx, dy) => {
				const changed = edge ? resized({ ...start, height: start.height ?? smallest.height }, edge, dx, dy, { smallest }) : { ...start, left: start.left + dx, top: start.top + dy };
				last = fitted(changed, { smallest, margin });
				setBox(last);
			},
			() => {
				if (options.moving) element.classList.remove(options.moving);
				if (edge && last.height !== null) options.sized?.({ ...last, height: last.height });
			},
		);
	}

	return { box, move: (event) => drag(event, null), size: (event, edge) => drag(event, edge) };
}
