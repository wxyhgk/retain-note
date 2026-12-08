import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BlogWatcher } from './blog-watcher.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { withWriteOrigin } from '../files/write-origin.mjs';

/** A stand-in for fs.watch that reports whatever the test says changed. */
function fakeWatch() {
	const watcher = Object.assign(new EventEmitter(), { closed: false, close() { this.closed = true; } });
	let report = null;
	const watchImpl = (_root, options, callback) => {
		assert.deepEqual(options, { recursive: true });
		report = callback;
		return watcher;
	};
	return { watcher, watchImpl, change: (filename) => report('change', filename) };
}

/** Waits for a change to this file; macOS may first report making the test's own folders. */
const changeTo = (watcher, slug, path) => new Promise((resolve) => {
	const stop = watcher.subscribe((changes) => {
		if (!changes.some((entry) => entry.slug === slug && entry.paths.includes(path))) return;
		stop();
		resolve();
	});
});

test('changes come together, per article, without hidden and temporary files', async () => {
	const fake = fakeWatch();
	const watcher = new BlogWatcher('/blog', { delay: 10, watchImpl: fake.watchImpl });
	const changes = [];
	const stop = watcher.subscribe((batch) => changes.push(batch));
	for (const filename of ['note/index.md', 'note/index.md.8f2c.tmp', 'note/img/a.png', 'note/img/.upload-1', 'other', '.DS_Store', 'note/index.md']) {
		fake.change(filename);
	}
	await new Promise((resolve) => setTimeout(resolve, 40));
	assert.deepEqual(changes, [[{ slug: 'note', paths: ['img/a.png', 'index.md'] }, { slug: 'other', paths: [''] }]]);
	stop();
	assert.equal(fake.watcher.closed, true, 'nobody listening, nothing watched');
});

test('a recent cursor catches up once, and a forgotten cursor needs a refresh', { timeout: 5_000 }, async (t) => {
	const fake = fakeWatch();
	const watcher = new BlogWatcher('/blog', { delay: 0, historyLimit: 2, watchImpl: fake.watchImpl });
	const stop = watcher.subscribe(() => {});
	t.after(stop);
	async function change(...paths) {
		for (const path of paths) fake.change(path);
		await new Promise((done) => setTimeout(done, 10));
	}

	const start = watcher.cursor;
	assert.deepEqual(watcher.changesSince(start), []);
	await change('note/index.md', 'gone');
	const afterFirst = watcher.cursor;
	await change('note/index.md', 'note/img/photo.png');
	assert.deepEqual(watcher.changesSince(start), [
		{ slug: 'note', paths: ['img/photo.png', 'index.md'] },
		{ slug: 'gone', paths: [''] },
	]);
	await change('new/index.md');
	assert.deepEqual(watcher.changesSince(afterFirst), [
		{ slug: 'note', paths: ['img/photo.png', 'index.md'] },
		{ slug: 'new', paths: ['index.md'] },
	]);
	assert.equal(watcher.changesSince(start), null);
	assert.equal(watcher.changesSince(`${watcher.cursor}:extra`), null);
	const beforeClose = watcher.cursor;
	stop();
	assert.equal(watcher.changesSince(beforeClose), null);
});

test('a real folder reports what was written in it', { timeout: 5000 }, async (t) => {
	const blog = await mkdtemp(join(tmpdir(), 'retainnote-watch-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(blog, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	await mkdir(join(blog, 'note', 'assets'), { recursive: true });
	const watcher = new BlogWatcher(blog, { delay: 50 });
	t.after(() => watcher.close());
	const changed = changeTo(watcher, 'note', 'assets/water.xyz');
	await new Promise((resolve) => setTimeout(resolve, 100));
	await writeFile(join(blog, 'note', 'assets', 'water.xyz'), '3\n');
	await changed;
});

test('a coalesced disk event only attributes text whose browser-written revision is still on disk', { timeout: 5000 }, async (t) => {
	const blog = await mkdtemp(join(tmpdir(), 'retainnote-writers-'));
	const fake = fakeWatch();
	const watcher = new BlogWatcher(blog, { delay: 10, watchImpl: fake.watchImpl });
	t.after(() => watcher.close());
	t.after(() => rm(blog, { recursive: true, force: true }));
	await mkdir(join(blog, 'note'));
	await mkdir(join(blog, 'other'));
	await mkdir(join(blog, 'overwritten'));
	await mkdir(join(blog, 'server'));
	const next = new Promise((resolve) => watcher.subscribe(resolve));
	const first = 'a'.repeat(32);
	const second = 'b'.repeat(32);
	await Promise.all([
		withWriteOrigin(first, () => atomicWriteText(join(blog, 'note', 'index.md'), 'browser text')),
		withWriteOrigin(second, () => atomicWriteText(join(blog, 'other', 'index.md'), 'another window')),
		withWriteOrigin(first, () => atomicWriteText(join(blog, 'overwritten', 'index.md'), 'browser text')),
		withWriteOrigin(first, () => atomicWriteText(join(blog, 'server', 'index.md'), 'browser text')),
	]);
	await writeFile(join(blog, 'note', 'article.views.json'), '{}');
	await writeFile(join(blog, 'overwritten', 'index.md'), 'outside text');
	await atomicWriteText(join(blog, 'server', 'index.md'), 'server text');
	for (const path of ['note/index.md', 'note/article.views.json', 'other/index.md', 'overwritten/index.md', 'server/index.md']) fake.change(path);
	// Coalesced writes arrive in whatever order they finish; each article is reported once, its paths sorted.
	const bySlug = (batch) => [...batch].sort((left, right) => left.slug.localeCompare(right.slug));
	assert.deepEqual(bySlug(await next), bySlug([
		{ slug: 'note', paths: ['article.views.json', 'index.md'], writers: { 'index.md': first } },
		{ slug: 'other', paths: ['index.md'], writers: { 'index.md': second } },
		{ slug: 'overwritten', paths: ['index.md'] },
		{ slug: 'server', paths: ['index.md'] },
	]));
});
