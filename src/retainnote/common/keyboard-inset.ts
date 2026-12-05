/**
 * The on-screen keyboard of an iPad or a phone: what it covers, as `--kb` on the page's root, which the page's height
 * leaves out (page/touch.css), so the caret, the AI's input at the bottom of its panel and the menus that open by the
 * text stay above the keyboard.
 *
 * - Safari on iOS and iPadOS (and the iPad app's web view): the keyboard does not make the page (its layout viewport)
 *   shorter, only what is seen of it (the visual viewport); what is under it is worked out here.
 * - Chrome on Android makes the page shorter itself (`100dvh` follows): the layout viewport's bottom is the visual
 *   one's, and `--kb` stays 0. The two never add up.
 * - Zoomed in with two fingers (or a trackpad's pinch on a Mac) is not a keyboard: 0.
 * Only on a touch screen at all: on a computer it is never set, and nothing moves.
 *
 * From Ramet: packages/web/src/viewport.ts (keyboardInset, trackKeyboardInset: the layout viewport's bottom less the
 * visual viewport's; the page scrolled back once the keyboard is gone). The zoom is not taken for a keyboard here.
 */

/** What of the visual viewport is needed (window.visualViewport). */
export type VisualViewportLike = { height: number; offsetTop: number; scale?: number };

/** How much of the bottom the keyboard (or other system bars over the page) covers: the layout viewport's bottom less the visual viewport's. */
export function keyboardInset(innerHeight: number, viewport: VisualViewportLike): number {
	// Zoomed in: the visual viewport is smaller because it is magnified, not covered.
	if ((viewport.scale ?? 1) > 1.01) return 0;
	return Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));
}

/** Whether this device has a touch screen (the keyboard on screen is possible): any pointer of it coarse. */
function hasTouchScreen(): boolean {
	return typeof window !== 'undefined' && window.matchMedia('(any-pointer: coarse)').matches;
}

/** `--kb` on the page's root followed (see above); what stops it. Nothing on a computer with no touch screen. */
export function trackKeyboardInset(root: HTMLElement = document.documentElement): () => void {
	const viewport = window.visualViewport;
	if (!viewport || !hasTouchScreen()) return () => undefined;
	let shown = -1;
	const update = () => {
		const inset = keyboardInset(window.innerHeight, viewport);
		if (inset !== shown) {
			shown = inset;
			if (inset) root.style.setProperty('--kb', `${inset}px`);
			else root.style.removeProperty('--kb');
			root.classList.toggle('has-keyboard', inset > 0);
		}
		// iOS may push the whole page up as a field is focused (the visual viewport scrolled down): back once the keyboard is gone.
		if (viewport.offsetTop === 0 && window.scrollY !== 0) window.scrollTo(0, 0);
	};
	viewport.addEventListener('resize', update);
	viewport.addEventListener('scroll', update);
	update();
	return () => {
		viewport.removeEventListener('resize', update);
		viewport.removeEventListener('scroll', update);
		root.style.removeProperty('--kb');
		root.classList.remove('has-keyboard');
	};
}
