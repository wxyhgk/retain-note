import { open, stat } from 'node:fs/promises';

import { pictureSize } from '@blog/markdown/figures/picture-size.mjs';

import { resolveInside } from '../../../articles/bundle-paths.mjs';

/**
 * How large an article's pictures are, read from the start of their files (not the pictures themselves): the editor
 * keeps their room before it loads them, as they come near the screen (figure-block.ts), so nothing moves when one
 * comes in (a page left where it was read, a jump to a heading).
 */

/** How much of a file is read for its size: a JPEG's may come after its metadata (a camera's, a thumbnail). */
const HEAD = 64 * 1024;
const MORE = 512 * 1024;

/** By file: its size, as read when it was as it is (its length and time). */
const known = new Map();

/** Width and height in the bytes of a PNG, GIF, JPEG, WebP or SVG (@blog/markdown/figures/picture-size.mjs, which the editor uses too). */
export const sizeOf = pictureSize;

/** A picture file's size, read once while it stays as it is; null for none, or one not known. */
export async function pictureFileSize(path) {
	let info;
	try {
		info = await stat(path);
	} catch {
		return null;
	}
	if (!info.isFile()) return null;
	const mark = `${info.size}-${info.mtimeMs}`;
	const kept = known.get(path);
	if (kept?.mark === mark) return kept.size;
	let size = null;
	const file = await open(path, 'r');
	try {
		for (const length of [HEAD, MORE]) {
			const bytes = Buffer.alloc(Math.min(length, info.size));
			const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
			size = sizeOf(bytes.subarray(0, bytesRead));
			if (size || bytesRead < length) break;
		}
	} finally {
		await file.close();
	}
	if (known.size > 4000) known.clear();
	known.set(path, { mark, size });
	return size;
}

/** The pictures an article's text shows, as written: Markdown's `![…](src …)` and HTML's `<img src="…">`. */
export function picturesIn(source) {
	const found = new Set();
	for (const match of source.matchAll(/!\[(?:[^\]\\]|\\.)*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'(][^)]*)?\s*\)/gu)) found.add(match[1] ?? match[2]);
	for (const match of source.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/giu)) found.add(match[1] ?? match[2]);
	return [...found];
}

/**
 * The sizes of the pictures an article shows from its own folder: `{ [src as written]: [width, height] }`. A picture
 * from elsewhere (a web address), or one whose size cannot be read, is not in it.
 */
export async function pictureSizes(folder, source) {
	const sizes = {};
	await Promise.all(
		picturesIn(source).map(async (src) => {
			if (/^[a-z][\w+.-]*:|^\/\//iu.test(src)) return;
			let path;
			try {
				path = resolveInside(folder, decodeURI(src.split(/[?#]/u, 1)[0]));
			} catch {
				return;
			}
			const size = await pictureFileSize(path);
			if (size?.width > 0 && size.height > 0) sizes[src] = [size.width, size.height];
		}),
	);
	return sizes;
}
