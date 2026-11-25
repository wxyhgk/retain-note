/**
 * The pictures a picture clicked in the conversation is shown among (PictureViewer.tsx): those of its answer, of what
 * the author said, or of its stretch of work, in order, each once; after t3code's markdownImageGallery (MIT,
 * THIRD_PARTY_NOTICES.md).
 */

export type Picture = { src: string; alt: string };
export type Gallery = { pictures: Picture[]; index: number };

/** A picture in the conversation that opens large: in an answer, a step's, one the author sent. */
export const PICTURES = '.ai-message img, .ai-tool-picture, .ai-user-picture';
/** What a picture's fellows are looked for in. */
const SCOPES = '.ai-answer, .ai-user, .ai-work-row, .ai-row';

/** `clicked`'s gallery: its fellows in what holds it (the same picture twice, once), where it is among them. */
export function galleryOf(clicked: HTMLImageElement): Gallery {
	const self: Picture = { src: clicked.currentSrc || clicked.src, alt: clicked.alt };
	const scope = clicked.closest(SCOPES);
	const pictures: Picture[] = [];
	let index = -1;
	const seen = new Set<string>();
	for (const image of scope?.querySelectorAll<HTMLImageElement>(PICTURES) ?? []) {
		const src = image.currentSrc || image.src;
		if (!src) continue;
		if (image === clicked) {
			// Itself where it is, even if the same picture came before.
			if (seen.has(src)) {
				index = pictures.findIndex((picture) => picture.src === src);
				continue;
			}
			index = pictures.length;
		} else if (seen.has(src)) continue;
		seen.add(src);
		pictures.push({ src, alt: image.alt });
	}
	return index < 0 ? { pictures: [self], index: 0 } : { pictures, index };
}

/** The next picture's place, by `by` (wrapping round). */
export const stepIn = (gallery: Gallery, by: number): number => (gallery.index + by + gallery.pictures.length) % gallery.pictures.length;

/** How much it is enlarged at most, and the steps of + and −. */
export const MAX_ZOOM = 8;
export const ZOOM_STEP = 1.5;

/** A zoom kept from 1 (fitted) to MAX_ZOOM. */
export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(1, zoom));

/** A wheel's turn (a trackpad's pinch, ⌘ and the wheel) as how much the zoom changes: more turned, more changed. */
export function wheelZoom(zoom: number, deltaY: number, deltaMode: number, height: number): number {
	const delta = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? height : 1);
	return clampZoom(zoom * Math.exp(-delta * 0.01));
}

/**
 * Where to scroll to keep the point under the pointer where it is as the zoom goes from `from` to `to`: `scroll` the
 * scroll there was, `offset` the pointer's place in the box.
 */
export const anchoredScroll = (scroll: number, offset: number, from: number, to: number): number => ((scroll + offset) / from) * to - offset;
