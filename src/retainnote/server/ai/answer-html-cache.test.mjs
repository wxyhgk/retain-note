import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { contentRevision } from '../files/atomic-write.mjs';
import { AnswerHtmlCache } from './answer-html-cache.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-answer-cache-'));
	t.after(() => rm(root, { force: true, recursive: true }));
	return root;
}

test('memory caches by versioned key and keeps recently used answers within its budgets', async () => {
	const cache = new AnswerHtmlCache(null, { memoryMaxBytes: 16, memoryMaxEntries: 2 });
	await cache.put('answer-v1', '1234');
	await cache.put('answer-v2', 'abcd');
	assert.equal(await cache.get('answer-v1'), '1234');
	await cache.put('other-answer', 'ABCD');
	assert.equal(await cache.get('answer-v2'), null);
	assert.equal(await cache.get('answer-v1'), '1234');
	await cache.put('large', '12345678');
	assert.equal(await cache.get('other-answer'), null);
	assert.equal(await cache.get('answer-v1'), null);
	assert.equal(await cache.get('large'), '12345678');
	await cache.put('large', '123456789');
	assert.equal(await cache.get('large'), null);
});

test('disk cache persists private entries and evicts by use, size and entry count', async (t) => {
	const directory = join(await fixture(t), 'answers');
	const options = { memoryMaxEntries: 3, entryMaxBytes: 7, diskMaxBytes: 12, diskMaxEntries: 2 };
	const cache = new AnswerHtmlCache(directory, options);
	await cache.put('../first-version', 'alpha');
	await cache.put('second-version', '12345');
	assert.equal(await cache.get('../first-version'), 'alpha');
	await cache.put('other', 'omega');
	const restarted = new AnswerHtmlCache(directory, options);
	assert.equal(await restarted.get('second-version'), null);
	assert.equal(await restarted.get('../first-version'), 'alpha');
	assert.equal(await restarted.get('other'), 'omega');
	await restarted.put('large', '1234567');
	assert.equal(await new AnswerHtmlCache(directory, options).get('../first-version'), null);
	assert.equal(await new AnswerHtmlCache(directory, options).get('large'), '1234567');
	await restarted.put('too large', '12345678');
	assert.equal(await restarted.get('too large'), null);
	assert.equal((await stat(directory)).mode & 0o777, 0o700);
	const stored = await readdir(directory);
	assert.equal(stored.length, 2);
	for (const name of stored) {
		assert.match(name, /^[a-f0-9]{64}\.html$/u);
		assert.equal((await stat(join(directory, name))).mode & 0o777, 0o600);
	}
});

test('simultaneous disk writes settle atomically and damaged entries are cache misses', async (t) => {
	const directory = await fixture(t);
	const options = { memoryMaxEntries: 0, diskMaxEntries: 2 };
	const cache = new AnswerHtmlCache(directory, options);
	await Promise.all([cache.put('one', 'old'), cache.put('one', 'new'), cache.put('two', 'next')]);
	assert.equal(await cache.get('one'), 'new');
	assert.equal(await cache.get('two'), 'next');
	const file = join(directory, `${contentRevision('one')}.html`);
	await writeFile(file, Buffer.from([255]));
	assert.equal(await cache.get('one'), null);
	await symlink(join(directory, `${contentRevision('two')}.html`), file);
	assert.equal(await new AnswerHtmlCache(directory, options).get('one'), null);
});

test('unavailable storage leaves a usable memory cache', async (t) => {
	const file = join(await fixture(t), 'file');
	await writeFile(file, 'address is not a directory');
	const cache = new AnswerHtmlCache(file);
	assert.equal(await cache.get('missing'), null);
	await cache.put('answer', '<p>answer</p>');
	assert.equal(await cache.get('answer'), '<p>answer</p>');
});
