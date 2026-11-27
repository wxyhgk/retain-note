import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { errorKey, LIMIT, PageErrors } from './page-errors.mjs';

const stack = (query) => `TypeError: x is undefined\n    at draw (http://127.0.0.1:4321/src/retainnote/main.ts?t=${query}:12:5)\n    at run (http://127.0.0.1:4321/src/retainnote/x.ts:1:1)`;

test('the same error, from another load of the page, is one key', () => {
	assert.equal(errorKey('x is undefined', stack('1')), errorKey('x is undefined', stack('2')));
	assert.notEqual(errorKey('x is undefined', stack('1')), errorKey('y is undefined', stack('1')));
	assert.equal(errorKey('x is undefined', stack('1')), 'x is undefined\nat draw (/src/retainnote/main.ts:12:5)');
});

test('errors are kept once each, counted, latest first, in a file that survives a restart', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'page-errors-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const file = join(root, '.retainnote-cache', 'page-errors.json');
	let clock = 0;
	const errors = new PageErrors(file, { now: () => new Date(Date.UTC(2026, 10, 24, 0, 0, clock++)) });
	assert.deepEqual(await errors.record({ message: '   ' }), { kept: false, count: 0 });
	await errors.record({ message: 'x is undefined', stack: stack('1'), kind: 'error', where: 'retainnote', page: '/retainnote' });
	await errors.record({ message: 'boom', kind: 'react', where: '.side-tabs' });
	// Told at once, as a page does: neither lost.
	const [again] = await Promise.all([errors.record({ message: 'x is undefined', stack: stack('2'), where: 'retainnote' }), errors.record({ message: 'other', kind: 'weird' })]);
	assert.equal(again.count, 2);

	const kept = await new PageErrors(file).list();
	assert.deepEqual(kept.map((entry) => [entry.message, entry.count, entry.kind]), [
		['other', 1, 'error'],
		['x is undefined', 2, 'error'],
		['boom', 1, 'react'],
	]);
	assert.equal(kept[1].first, '2026-11-24T00:00:00.000Z');
	assert.equal(kept[1].page, '/retainnote');
	assert.ok(JSON.parse(readFileSync(file, 'utf8')).errors.length === 3);

	await errors.clear();
	assert.deepEqual(await new PageErrors(file).list(), []);
});

test('only the latest different ones are kept, each cut short', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'page-errors-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const errors = new PageErrors(join(root, 'page-errors.json'));
	for (let index = 0; index < LIMIT + 5; index += 1) await errors.record({ message: `error ${index}`, stack: 'x'.repeat(10000) });
	const kept = await errors.list();
	assert.equal(kept.length, LIMIT);
	assert.equal(kept[0].message, `error ${LIMIT + 4}`);
	assert.equal(kept.at(-1).message, 'error 5');
	assert.ok(kept[0].stack.length <= 4001);
});
