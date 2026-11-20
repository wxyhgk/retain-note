import assert from 'node:assert/strict';
import test from 'node:test';

import { fileSize } from '../file-size.mjs';

test('sizes read like a file manager’s: one decimal below 10, whole numbers above', () => {
	assert.equal(fileSize(0), '0 B');
	assert.equal(fileSize(512), '512 B');
	assert.equal(fileSize(1536), '1.5 KB');
	assert.equal(fileSize(5734), '5.6 KB');
	assert.equal(fileSize(200 * 1024), '200 KB');
	assert.equal(fileSize(1399422), '1.3 MB');
	assert.equal(fileSize(3.25 * 1024 * 1024), '3.3 MB');
	assert.equal(fileSize(12.3 * 1024 * 1024), '12 MB');
	assert.equal(fileSize(1.5 * 1024 ** 3), '1.5 GB');
	assert.equal(fileSize(3 * 1024 ** 5), '3072 TB');
});

test('no size, no words', () => {
	assert.equal(fileSize(Number.NaN), '');
	assert.equal(fileSize(-1), '');
	assert.equal(fileSize(Number.POSITIVE_INFINITY), '');
});
