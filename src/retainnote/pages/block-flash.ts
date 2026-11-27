/**
 * Blocks of the article gone to (an AI's citation of their lines): in view, and marked for a moment, as a search marks
 * what it found (`.search-flash`, wiring/pages.ts showFound): one mark laid over all of them, since the editor redraws
 * its own elements and would drop a class added to them.
 */

/** How long the mark stays (its fading is in the CSS). */
const MARKED_FOR = 2600;

/** The area `elements` cover, within `scroller`'s content. */
function areaOf(scroller: HTMLElement, elements: HTMLElement[]): { top: number; left: number; width: number; height: number } {
	const frame = scroller.getBoundingClientRect();
	const boxes = elements.map((element) => element.getBoundingClientRect());
	const top = Math.min(...boxes.map((box) => box.top));
	const bottom = Math.max(...boxes.map((box) => box.bottom));
	const left = Math.min(...boxes.map((box) => box.left));
	const right = Math.max(...boxes.map((box) => box.right));
	return { top: top - frame.top + scroller.scrollTop, left: left - frame.left + scroller.scrollLeft, width: right - left, height: bottom - top };
}

/**
 * `elements` (blocks of the article, first to last) brought into `scroller`'s view (their middle, or their start when
 * taller than it) and marked. Formulas drawn as they come near the screen change the heights round them: scrolled
 * again while what is drawn moves them (as the outline goes to a heading).
 */
export function flashBlocks(scroller: HTMLElement, elements: HTMLElement[], className = 'cite-flash'): Promise<void> {
	if (!elements.length) return Promise.resolve();
	const first = elements[0]!;
	const go = () => {
		const { top, height } = areaOf(scroller, elements);
		const view = scroller.clientHeight;
		scroller.scrollTop = height < view * 0.8 ? top - (view - height) / 2 : top - 24;
	};
	return new Promise((done) => {
		let tries = 0;
		const settle = () => {
			go();
			const top = first.getBoundingClientRect().top;
			requestAnimationFrame(() => {
				if (Math.abs(first.getBoundingClientRect().top - top) > 1 && ++tries < 10) settle();
				else {
					scroller.querySelector(`.search-flash.${className}`)?.remove();
					const area = areaOf(scroller, elements);
					const mark = document.createElement('div');
					mark.className = `search-flash ${className}`;
					mark.style.top = `${area.top - 2}px`;
					mark.style.left = `${area.left - 6}px`;
					mark.style.width = `${area.width + 12}px`;
					mark.style.height = `${area.height + 4}px`;
					scroller.append(mark);
					window.setTimeout(() => mark.remove(), MARKED_FOR);
					done();
				}
			});
		};
		settle();
	});
}
