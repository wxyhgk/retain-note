import assert from 'node:assert/strict';
import test from 'node:test';

import { canChooseEncoding, previewText } from '../preview-text.mjs';
import { textAt } from '../sheet-layout.ts';
import { parseWorkbook } from '../sheet-parse.ts';

const chinese = [0xd6, 0xd0, 0xce, 0xc4]; // 中文 in GBK

test('an unmarked preview prefers UTF-8 (including an incomplete character at the cut), then strict GB18030', () => {
	assert.deepEqual(previewText(Buffer.from('中文')), { text: '中文', encoding: 'utf-8', marked: false });
	assert.equal(previewText(Buffer.from([65, 0xe4, 0xb8]), { partial: true })?.text, 'A');
	assert.deepEqual(previewText(Buffer.from(chinese)), { text: '中文', encoding: 'gb18030', marked: false });
	assert.equal(previewText(Buffer.from([...chinese, 0xd6]), { partial: true })?.text, '中文');
	assert.equal(previewText(Buffer.from([0xe9]))?.encoding, 'utf-8');
	assert.equal(previewText(Buffer.from([0xe9]), { encoding: 'windows-1252' })?.text, 'é');
	assert.equal(previewText(Buffer.from([0xa4, 0xa4]), { encoding: 'big5' })?.text, '中');
	assert.equal(canChooseEncoding('utf-16be'), false);
	assert.equal(previewText(Buffer.from(chinese), { encoding: 'unknown' })?.text, '中文');
});

test('a BOM takes precedence over a manual retry, a NUL in the sample stays binary', () => {
	const text = '\ufeffabc中文';
	const little = Buffer.from(text, 'utf16le');
	for (const [bytes, encoding] of [[Buffer.from(text), 'utf-8'], [little, 'utf-16le'], [Buffer.from(little).swap16(), 'utf-16be']] as const) {
		assert.deepEqual(previewText(bytes, { encoding: 'big5' }), { text: 'abc中文', encoding, marked: true });
	}
	assert.equal(previewText(Buffer.from([1, 0, 2]), { encoding: 'gb18030' }), null);
	assert.equal(previewText(Buffer.from('\ufeff\0', 'utf16le')), null);
});

test('CSV and TSV in the worker use the same decoder, honoring a manual override', () => {
	for (const delimiter of [',', '\t'] as const) {
		const input = Buffer.from([...chinese, delimiter.charCodeAt(0), 65, 10]);
		const values: unknown[] = [];
		assert.equal(parseWorkbook(input, (sheet) => values.push(sheet.encoding, textAt(sheet, 0, 0), textAt(sheet, 0, 1)), { delimiter }), null);
		assert.equal(parseWorkbook(input, (sheet) => values.push(sheet.encoding, textAt(sheet, 0, 0)), { delimiter, encoding: 'windows-1252' }), null);
		assert.deepEqual(values, ['gb18030', '中文', 'A', 'windows-1252', 'ÖÐÎÄ']);
		assert.deepEqual(parseWorkbook(Buffer.from([0, 1]), () => assert.fail(), { delimiter, encoding: 'big5' }), { failed: 'invalid' });
	}
});
