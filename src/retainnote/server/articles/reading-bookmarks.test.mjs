import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ArticleRepository } from './article-repository.mjs';
import { ReadingBookmarks } from './reading-bookmarks.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-bookmarks-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

const mark = (fields) => ({ slug: 'a', block: 0, excerpt: '第一段。', label: '', created: '2026-11-22T10:00:00.000Z', ...fields });

test('an article’s bookmarks are kept in the settings beside the others’, never in the article; what is not one is left out', async (t) => {
	const root = await folder(t);
	const file = join(root, '.retainnote-settings.json');
	await writeFile(file, JSON.stringify({ locale: 'zh-CN' }));
	const bookmarks = new ReadingBookmarks(file);
	assert.deepEqual(await bookmarks.list(), []);
	await bookmarks.setFor('a', [mark(), mark({ block: -1, created: 'x' }), mark({ created: '' }), mark({ block: 3, excerpt: '第四段。', label: '  要看  ', created: '2026-11-22T10:00:01.000Z', slug: 'ignored' })]);
	await bookmarks.setFor('b', [mark({ slug: 'b' })]);
	assert.deepEqual(
		(await bookmarks.list()).map(({ slug, block, label }) => [slug, block, label]),
		[
			['a', 0, ''],
			['a', 3, '要看'],
			['b', 0, ''],
		],
	);
	const settings = JSON.parse(await readFile(file, 'utf8'));
	assert.equal(settings.locale, 'zh-CN');
	// One article's put in place of what was kept for it, the others' left.
	await bookmarks.setFor('a', []);
	assert.deepEqual((await bookmarks.list()).map(({ slug }) => slug), ['b']);
	await bookmarks.setFor('b', []);
	assert.equal('readingBookmarks' in JSON.parse(await readFile(file, 'utf8')), false);
	await assert.rejects(bookmarks.setFor('../x', []), { statusCode: 400 });
	await assert.rejects(bookmarks.setFor('a', 'no'), { statusCode: 400 });
});

test('an article renamed takes its bookmarks along', async (t) => {
	const root = await folder(t);
	const bookmarks = new ReadingBookmarks(join(root, '.retainnote-settings.json'));
	await mkdir(join(root, 'blog'));
	const articles = new ArticleRepository(join(root, 'blog'), { renamed: (from, to) => bookmarks.renamed(from, to) });
	await articles.create({ slug: 'first-note', title: '第一篇' });
	await bookmarks.setFor('first-note', [mark({ slug: 'first-note' })]);
	await bookmarks.setFor('other', [mark({ slug: 'other' })]);
	await articles.rename('first-note', 'renamed-note');
	assert.deepEqual((await bookmarks.list()).map(({ slug }) => slug).sort(), ['other', 'renamed-note']);
});
