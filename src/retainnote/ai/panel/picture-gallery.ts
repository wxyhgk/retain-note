/**
 * The pictures a picture clicked in the conversation is shown among (PictureViewer.tsx, a lightbox): those of its answer, of what
 * the author said, or of its stretch of work, in order, each once; after t3code's markdownImageGallery (MIT,
 * THIRD_PARTY_NOTICES.md).
 */

export type Picture = { src: string; alt: string };
export type Gallery = { pictures: Picture[]; index: number };

/** A picture in the conversation that opens large: in an answer, a step's, one the author sent. */
export const PICTURES = '.ai-message img, .ai-tool-picture, .ai-user-picture';
/** What a picture's fellows are looked for in. */
const SCOPES = '.ai-answer, .ai-user, .activity-reply, .ai-row';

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
