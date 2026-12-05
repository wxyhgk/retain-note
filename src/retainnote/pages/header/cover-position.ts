// Partly from Ramet: packages/web/src/PageCover.tsx and covers.ts (AGPL-3.0; see THIRD_PARTY_NOTICES.md).

/** What the page header does with a cover, apart from drawing it: here, so the unit tests reach it. */

/** What a cover of the gallery is named in the page's img/. */
export function presetFileName(name: string): string {
	return `cover-${name}.webp`;
}

/** Whether `text` is an address of a picture on the web to take as the cover: http(s) only. */
export function isWebAddress(text: string): boolean {
	try {
		const url = new URL(text.trim());
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
}

/** A position (0 the cover's top, 100 its bottom) kept within its bounds. */
export function clampY(value: number): number {
	return Math.min(100, Math.max(0, value));
}

/**
 * Where the cover shows from after a drag of `moved` pixels down from `start`, the picture `natural` big in a `box`
 * (shown as `object-fit: cover`). Down shows more of its top: the position goes down. A picture no taller than the box
 * has nothing to move: `start`. From Ramet: packages/web/src/PageCover.tsx (onPointerMove).
 */
export function draggedY(start: number, moved: number, natural: { width: number; height: number }, box: { width: number; height: number }): number {
	if (!natural.width || !natural.height) return start;
	const scale = Math.max(box.width / natural.width, box.height / natural.height);
	const overflow = natural.height * scale - box.height;
	if (overflow <= 0) return start;
	return clampY(start - (moved / overflow) * 100);
}
