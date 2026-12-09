/** The space a fade takes at an edge of something that scrolls (Claude's 28px, ScrollFadeContainer.tsx). */
export const FADE_SIZE = 28;

/** How far a jump into a scroller may glide: two viewports. Farther than that a smooth scroll takes as long as the
 * distance (a long conversation scrolled through), so it lands straight there instead. */
export const GLIDE_VIEWPORTS = 2;

/**
 * Whether a jump to somewhere `distance` away in a scroller a viewport tall should glide or land: glide only when
 * the target is near (already drawn nearby, or the end close by); land at once when it is far, not drawn at all
 * (`distance` null: a virtual list has not mounted it, so it is far by definition), or motion is to be kept down.
 */
export function glideBehavior(distance: number | null, viewportHeight: number): 'auto' | 'smooth' {
	if (distance === null || distance > viewportHeight * GLIDE_VIEWPORTS) return 'auto';
	if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return 'auto';
	return 'smooth';
}

/**
 * Which edges of a scroller have more beyond them: the top when it is not at its start, the bottom when it is not at its
 * end. A tolerance of 2px forgives fractional scroll positions.
 */
export function fadeEdges(scrollTop: number, scrollHeight: number, clientHeight: number, tolerance = 2): { top: boolean; bottom: boolean } {
	return {
		top: scrollTop > tolerance,
		bottom: scrollHeight - scrollTop - clientHeight > tolerance,
	};
}
