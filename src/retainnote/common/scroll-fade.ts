/** The space a fade takes at an edge of something that scrolls (Claude's 28px, ScrollFadeContainer.tsx). */
export const FADE_SIZE = 28;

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
