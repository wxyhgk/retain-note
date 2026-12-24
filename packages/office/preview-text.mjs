/**
 * Decode a read-only preview in Node or in a spreadsheet worker. Inspired by Kettu
 * src/agent-host/text-encoding/{decode,detect}.ts. Never used to choose an encoding for writes.
 */

/** @typedef {'utf-8' | 'gb18030' | 'big5' | 'windows-1252'} PreviewChoice */
/** @typedef {PreviewChoice | 'utf-16le' | 'utf-16be'} PreviewEncoding */

export const previewEncodings = /** @type {const} */ ({
	'utf-8': 'UTF-8',
	gb18030: 'GB18030 / GBK',
	big5: 'Big5',
	'windows-1252': 'Windows-1252',
	'utf-16le': 'UTF-16 LE',
	'utf-16be': 'UTF-16 BE',
});

/** @param {unknown} name @returns {name is PreviewChoice} */
export function canChooseEncoding(name) {
	return name === 'utf-8' || name === 'gb18030' || name === 'big5' || name === 'windows-1252';
}

/**
 * A byte order mark precedes the binary check. In particular, every ASCII character in
 * UTF-16 contains a zero byte. An unmarked file with NULs stays binary even on manual retry.
 * When only the first bytes were read, leave any partial final code point in the decoder.
 * @param {Uint8Array} bytes
 * @param {{encoding?: unknown, partial?: boolean}} [options]
 * @returns {{text: string, encoding: PreviewEncoding, marked: boolean} | null}
 */
export function previewText(bytes, { encoding, partial = false } = {}) {
	const [a, b, c] = bytes;
	const mark = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : a === 0xef && b === 0xbb && c === 0xbf ? 'utf-8' : null;
	/** @param {PreviewEncoding} name */
	function decode(name, fatal = false) {
		return new TextDecoder(name, { fatal }).decode(bytes, { stream: partial });
	}
	if (mark) {
		const text = decode(mark);
		return text.slice(0, 8000).includes('\0') ? null : { text, encoding: mark, marked: true };
	}
	if (bytes.subarray(0, 8000).includes(0)) return null;
	if (canChooseEncoding(encoding)) return { text: decode(encoding), encoding, marked: false };
	try {
		return { text: decode('utf-8', true), encoding: 'utf-8', marked: false };
	} catch {
		// Require a valid legacy sequence and some Chinese text rather than guessing from a bad byte.
		try {
			const text = decode('gb18030', true);
			if (/\p{Script=Han}/u.test(text)) return { text, encoding: 'gb18030', marked: false };
		} catch {
			// The legacy decoder also rejected these bytes.
		}
		return { text: decode('utf-8'), encoding: 'utf-8', marked: false };
	}
}
