// Cases after ArcMD's internal/search/search_test.go (MIT, Copyright (c) 2026 ArcMD contributors; see
// THIRD_PARTY_NOTICES.md).
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { atomicWriteText } from '../files/atomic-write.mjs';
import { ArticleTextIndex } from './text-index.mjs';

async function temporaryBlog(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-text-index-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	await mkdir(blog);
	return { root, blog };
}

/** Written a while ago (a whole second, which the file's time can be put back to). */
const AGO = new Date('2026-01-01T00:00:00Z');

async function page(blog, slug, title, body) {
	await mkdir(join(blog, slug), { recursive: true });
	await writeFile(join(blog, slug, 'index.md'), `---\ntitle: '${title}'\n---\n\n${body}\n`);
	await utimes(join(blog, slug, 'index.md'), AGO, AGO);
}

/** The same number of bytes, its time put back: a change only a reader of the text would see. */
async function changeUnseen(file, from, to) {
	assert.equal(Buffer.byteLength(from), Buffer.byteLength(to));
	await writeFile(file, (await readFile(file, 'utf8')).replace(from, to));
	await utimes(file, AGO, AGO);
}

const slugs = (found) => found.map((result) => result.slug);

test('every word is needed; a Chinese character alone is a word, a single letter only finds titles', async (t) => {
	const { blog } = await temporaryBlog(t);
	await page(blog, 'scf', '自洽场', '收敛很慢的时候，试试 DIIS。\n\n能量的收敛判据。');
	await page(blog, 'dft', 'DFT 入门', '泛函的选择。');
	await page(blog, 'misc', '杂记', 'a b c\n\n能');
	const index = new ArticleTextIndex(blog);
	assert.deepEqual(slugs(await index.search('收敛 diis')), ['scf']);
	assert.deepEqual(slugs(await index.search('收敛 泛函')), []);
	assert.deepEqual(slugs(await index.search('能')).sort(), ['misc', 'scf']);
	assert.deepEqual(slugs(await index.search('d')), ['dft']);
	assert.deepEqual(await index.search('  '), []);
});

test('ranked: the title holding every word, then words in headings, then words on one line, then how often', async (t) => {
	const { blog } = await temporaryBlog(t);
	await page(blog, 'apart', '其一', '基组\n\n很多很多段之后才说到收敛。收敛。收敛。');
	await page(blog, 'together', '其二', '基组的收敛要看。');
	await page(blog, 'heading', '其三', '## 基组\n\n收敛。');
	await page(blog, 'titled', '基组收敛', '别的。');
	await page(blog, 'code', '其四', '```sh\n# 基组\n```\n\n收敛。');
	const found = await index(blog).search('基组 收敛');
	assert.deepEqual(slugs(found), ['titled', 'heading', 'together', 'apart', 'code']);
	assert.equal(found[0].inTitle, true);
	assert.equal(found[1].inTitle, false);
});

const index = (blog, options) => new ArticleTextIndex(blog, options);

test('the line shown: the one with most of the words together, cut round them when long, with where they are', async (t) => {
	const { blog } = await temporaryBlog(t);
	const long = `${'前文'.repeat(100)}这里有过渡态和虚频${'后文'.repeat(100)}`;
	await page(blog, 'ts', '过渡态', `过渡态一个。\n\n**虚频**只有一个的才是过渡态。\n\n${long}`);
	const [found] = await index(blog).search('虚频 过渡态');
	assert.deepEqual(found.matches[0], { line: 7, text: '虚频只有一个的才是过渡态。', ranges: [[0, 2], [9, 12]] });
	const cut = found.matches.find((match) => match.line === 9);
	assert.ok(cut.text.startsWith('…') && cut.text.length <= 241, cut.text);
	assert.deepEqual(cut.ranges.map(([start, end]) => cut.text.slice(start, end)), ['过渡态', '虚频']);
	assert.deepEqual(found.matches.map((match) => match.line), [7, 9, 5]);
});

test('kept up to date: a page changed, added or removed is seen; one unchanged is not read again', async (t) => {
	const { blog } = await temporaryBlog(t);
	await page(blog, 'one', '一', '氢原子的波函数。');
	await page(blog, 'two', '二', '氦原子。');
	const text = index(blog);
	assert.deepEqual(slugs(await text.search('原子')).sort(), ['one', 'two']);

	// Not read again while its size and time are what they were.
	await changeUnseen(join(blog, 'two', 'index.md'), '氦原子', '氦离子');
	assert.deepEqual(slugs(await text.search('离子')), []);

	await writeFile(join(blog, 'one', 'index.md'), "---\ntitle: '一'\n---\n\n锂离子电池。\n");
	await page(blog, 'three', '三', '铍原子。');
	await rm(join(blog, 'two'), { recursive: true });
	assert.deepEqual(slugs(await text.search('原子')), ['three']);
	assert.deepEqual(slugs(await text.search('离子')), ['one']);
	assert.equal(text.size, 2);
});

test('kept on disk: a new run starts from it, reading only what changed; a broken file is read as none', async (t) => {
	const { root, blog } = await temporaryBlog(t);
	const cacheFile = join(root, '.retainnote-cache', 'text-index.json');
	await page(blog, 'one', '一', '苯环。');
	await page(blog, 'two', '二', '萘环。');
	await index(blog, { cacheFile, saveAfter: 0 }).search('环');
	assert.equal((await stat(cacheFile)).mode & 0o777, 0o600);
	// Out of the notes' git, whatever their own .gitignore says.
	assert.equal(await readFile(join(root, '.retainnote-cache', '.gitignore'), 'utf8'), '*\n');

	// What it kept is used: a change not seen by size and time is not read.
	await changeUnseen(join(blog, 'two', 'index.md'), '萘环', '蒽环');
	assert.deepEqual(slugs(await index(blog, { cacheFile }).search('萘环')), ['two']);
	// What changed is read again.
	await writeFile(join(blog, 'one', 'index.md'), "---\ntitle: '一'\n---\n\n吡啶。\n");
	assert.deepEqual(slugs(await index(blog, { cacheFile }).search('吡啶')), ['one']);

	await writeFile(cacheFile, '{ not json');
	assert.deepEqual(slugs(await index(blog, { cacheFile }).search('蒽环')), ['two']);
});

test('with a watcher, only the pages it tells of (and the RetainNote’s own writes) are looked at again', async (t) => {
	const { blog } = await temporaryBlog(t);
	await page(blog, 'one', '一', '第一版。');
	let tell = () => {};
	const watcher = { subscribe: (listener) => ((tell = listener), () => {}) };
	const text = index(blog, { sweepEvery: 60_000 });
	const stop = text.watch(watcher);
	t.after(stop);
	assert.deepEqual(slugs(await text.search('第一版')), ['one']);

	await writeFile(join(blog, 'one', 'index.md'), "---\ntitle: '一'\n---\n\n第二版。\n");
	await page(blog, 'two', '二', '第二版。');
	// Not told yet: as it was.
	assert.deepEqual(slugs(await text.search('第二版')), []);
	tell([{ slug: 'one', paths: ['index.md'] }, { slug: 'two', paths: [''] }]);
	assert.deepEqual(slugs(await text.search('第二版')).sort(), ['one', 'two']);

	// Written by the RetainNote: seen at once, before the watcher tells.
	await atomicWriteText(join(blog, 'one', 'index.md'), "---\ntitle: '一'\n---\n\n第三版。\n");
	assert.deepEqual(slugs(await text.search('第三版')), ['one']);

	// As many bytes again, at the very same time: told of, it is read all the same.
	const file = join(blog, 'one', 'index.md');
	const when = new Date('2026-12-27T00:00:00.000Z');
	await utimes(file, when, when);
	tell([{ slug: 'one', paths: ['index.md'] }]);
	await text.search('第三版');
	await writeFile(file, "---\ntitle: '一'\n---\n\n第四版。\n");
	await utimes(file, when, when);
	tell([{ slug: 'one', paths: ['index.md'] }]);
	assert.deepEqual(slugs(await text.search('第四版')), ['one']);
});
