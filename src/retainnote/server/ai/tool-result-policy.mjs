const MAX_RESULT_CHARS = 60_000;
const MAX_PREVIEW_CHARS = 58_000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const IMAGE_SIGNATURES = {
	'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
	'image/jpeg': (bytes) => bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
	'image/gif': (bytes) => ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)),
	'image/webp': (bytes) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
};

function boundedText(text) {
	if (text.length <= MAX_RESULT_CHARS) return text;
	const prefix = (length) => {
		let preview = text.slice(0, length);
		const last = preview.charCodeAt(preview.length - 1);
		if (last >= 0xd800 && last <= 0xdbff) preview = preview.slice(0, -1);
		return JSON.stringify({
			truncated: true,
			originalCharacters: text.length,
			preview,
			message: 'Tool result exceeded the inline limit. The preview is incomplete.',
		});
	};
	let low = 0;
	let high = Math.min(text.length, MAX_PREVIEW_CHARS);
	let output = prefix(0);
	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const candidate = prefix(middle);
		if (candidate.length <= MAX_RESULT_CHARS) {
			output = candidate;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	return output;
}

function imageIssue(image) {
	if (typeof image?.mediaType !== 'string' || !IMAGE_SIGNATURES[image.mediaType]) return 'unsupported_media_type';
	if (typeof image.data !== 'string' || image.data.length === 0 || image.data.length % 4 !== 0) {
		return 'invalid_base64';
	}
	if (image.data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) return 'image_too_large';
	if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(image.data)) return 'invalid_base64';
	const bytes = Buffer.from(image.data, 'base64');
	if (bytes.length > MAX_IMAGE_BYTES) return 'image_too_large';
	if (bytes.toString('base64') !== image.data) return 'invalid_base64';
	if (!IMAGE_SIGNATURES[image.mediaType](bytes)) return 'media_type_mismatch';
	return null;
}

const serialized = (value) => JSON.stringify(value ?? null, null, 2);

/** Format a tool result with bounded text and validated, size-limited image content. */
export function toolResult(value) {
	const image = value?.image;
	if (image === undefined) return { content: [{ type: 'text', text: boundedText(serialized(value)) }], details: undefined };

	const { image: _image, ...metadata } = value;
	const issue = imageIssue(image);
	if (issue) {
		return {
			content: [{ type: 'text', text: boundedText(serialized({
				...metadata,
				resultPolicy: { imageOmitted: true, reason: issue },
			})) }],
			details: undefined,
		};
	}
	return {
		content: [
			{ type: 'text', text: boundedText(serialized(metadata)) },
			{ type: 'image', mimeType: image.mediaType, data: image.data },
		],
		details: undefined,
	};
}

/** Format the text returned by RetainNote's regular Pi tools using the same bounded policy. */
export function toolTextResult(text) {
	return { content: [{ type: 'text', text: boundedText(text) }], details: undefined };
}
