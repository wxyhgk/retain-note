import assert from 'node:assert/strict';
import test from 'node:test';

import { toolResult, toolTextResult } from './tool-result-policy.mjs';

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64');

test('keeps ordinary text and valid image results unchanged', () => {
	assert.deepEqual(toolTextResult('ok'), { content: [{ type: 'text', text: 'ok' }], details: undefined });
	assert.deepEqual(toolResult({ title: 'Screenshot', image: { mediaType: 'image/png', data: PNG } }), {
		content: [
			{ type: 'text', text: '{\n  "title": "Screenshot"\n}' },
			{ type: 'image', mimeType: 'image/png', data: PNG },
		],
		details: undefined,
	});
});

test('returns valid JSON metadata when a text result exceeds the inline limit', () => {
	const output = toolTextResult('x'.repeat(60_001)).content[0].text;
	const result = JSON.parse(output);
	assert.equal(result.truncated, true);
	assert.equal(result.originalCharacters, 60_001);
	assert.equal(result.preview.length, 58_000);
	assert.match(result.message, /incomplete/u);
	assert.ok(output.length <= 60_000);
	assert.ok(toolTextResult('"'.repeat(60_001)).content[0].text.length <= 60_000);
});

test('omits unsupported, malformed, oversized, and mismatched images without echoing image bytes', () => {
	const cases = [
		[{ mediaType: 'image/svg+xml', data: PNG }, 'unsupported_media_type'],
		[{ mediaType: 'image/png', data: 'not-base64!' }, 'invalid_base64'],
		[{ mediaType: 'image/png', data: 'A'.repeat(6_000_000) }, 'image_too_large'],
		[{ mediaType: 'image/jpeg', data: PNG }, 'media_type_mismatch'],
	];

	for (const [image, reason] of cases) {
		const output = toolResult({ image, description: 'page' });
		assert.equal(output.content.length, 1);
		const metadata = JSON.parse(output.content[0].text);
		assert.equal(metadata.resultPolicy.imageOmitted, true);
		assert.equal(metadata.resultPolicy.reason, reason);
		assert.equal('image' in metadata, false);
	}
});

test('does not split a UTF-16 surrogate pair when previewing a truncated result', () => {
	const text = `${'a'.repeat(57_999)}😀${'b'.repeat(5_000)}`;
	const result = JSON.parse(toolTextResult(text).content[0].text);
	assert.equal(result.truncated, true);
	assert.doesNotMatch(result.preview, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
	assert.doesNotMatch(result.preview, /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
});
