import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LastWriters, writerOf } from './last-writers.mjs';

test('who wrote a page’s version: said for that version only; a page’s id and, from another device, its name', () => {
	const writers = new LastWriters();
	writers.mark('note', 'r2', writerOf({ 'x-retainnote-client': 'page-aaaaaaaa', 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent('我的 iPad') }));
	assert.deepEqual(writers.of('note', 'r2'), { client: 'page-aaaaaaaa', device: '我的 iPad' });
	// Another version (written from outside since): no one's.
	assert.equal(writers.of('note', 'r3'), null);
	assert.equal(writers.of('other', 'r2'), null);
	// This machine's page: no device. A device's name without the door's mark: not taken.
	assert.deepEqual(writerOf({ 'x-retainnote-client': 'page-bbbbbbbb', 'x-retainnote-device': 'fake' }), { client: 'page-bbbbbbbb', device: null });
	// An id not of the shape: none; written by no one known: forgotten.
	assert.deepEqual(writerOf({ 'x-retainnote-client': 'a b' }), { client: null, device: null });
	writers.mark('note', 'r4', { client: null, device: null });
	assert.equal(writers.of('note', 'r2'), null);
});

test('a version written by the scribe of a page of 实时协同 is said so (what the pages on it wrote together)', () => {
	const writers = new LastWriters();
	const scribe = writerOf({ 'x-retainnote-client': 'page-cccccccc', 'x-retainnote-collab': '1' });
	assert.deepEqual(scribe, { client: 'page-cccccccc', device: null, collab: true });
	writers.mark('note', 'r5', scribe);
	assert.deepEqual(writers.of('note', 'r5'), { client: 'page-cccccccc', device: null, collab: true });
	// Any other value of the header is not one.
	assert.deepEqual(writerOf({ 'x-retainnote-client': 'page-cccccccc', 'x-retainnote-collab': 'yes' }), { client: 'page-cccccccc', device: null });
});
