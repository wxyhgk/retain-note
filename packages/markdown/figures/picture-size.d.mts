/** Width and height in the first bytes of a PNG, GIF, JPEG, WebP or SVG; null for what is not one, or not read far enough. */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null;
