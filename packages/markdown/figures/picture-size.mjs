/**
 * Width and height in the first bytes of a PNG, GIF, JPEG, WebP or SVG (a `Uint8Array`, a Node `Buffer` too); null
 * for what is not one, or not read far enough. The server reads an article's pictures so
 * (src/retainnote/server/articles/picture-sizes.mjs); the editor a picture dropped in, before it is uploaded, so that its
 * room is kept from the start.
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number } | null}
 */
export function pictureSize(bytes) {
	const at = (offset) => bytes[offset];
	const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
	const u16be = (offset) => (at(offset) << 8) | at(offset + 1);
	const u16le = (offset) => at(offset) | (at(offset + 1) << 8);
	const u24le = (offset) => at(offset) | (at(offset + 1) << 8) | (at(offset + 2) << 16);
	const u32be = (offset) => ((at(offset) << 24) >>> 0) + ((at(offset + 1) << 16) | (at(offset + 2) << 8) | at(offset + 3));
	const u32le = (offset) => ((at(offset + 3) << 24) >>> 0) + ((at(offset + 2) << 16) | (at(offset + 1) << 8) | at(offset));
	if (bytes.length >= 24 && ascii(1, 4) === 'PNG') return { width: u32be(16), height: u32be(20) };
	if (bytes.length >= 10 && ascii(0, 3) === 'GIF') return { width: u16le(6), height: u16le(8) };
	if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
		const kind = ascii(12, 16);
		if (kind === 'VP8X') return { width: u24le(24) + 1, height: u24le(27) + 1 };
		if (kind === 'VP8L') {
			const bits = u32le(21);
			return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
		}
		if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
		return null;
	}
	if (bytes.length >= 4 && at(0) === 0xff && at(1) === 0xd8) {
		// Segment after segment to the frame's header (SOF0–SOF15, not DHT, JPG, DAC).
		let offset = 2;
		while (offset + 9 < bytes.length) {
			if (at(offset) !== 0xff) return null;
			const marker = at(offset + 1);
			if (marker === 0xff) {
				offset += 1;
				continue;
			}
			if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: u16be(offset + 7), height: u16be(offset + 5) };
			offset += 2 + u16be(offset + 2);
		}
		return null;
	}
	const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
	const svg = /<svg\b[^>]*>/iu.exec(text)?.[0];
	if (svg) {
		const length = (name) => {
			const value = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)\\s*(?:px)?\\s*["']`, 'iu').exec(svg)?.[1];
			return value ? Number(value) : null;
		};
		const box = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/iu.exec(svg);
		const [width, height] = [length('width') ?? (box ? Number(box[1]) : null), length('height') ?? (box ? Number(box[2]) : null)];
		return width && height ? { width: Math.round(width), height: Math.round(height) } : null;
	}
	return null;
}
