import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ArticleFilesText } from './article-files-text.mjs';

const fixture = (name) => new URL(`../../../../tests/e2e/fixtures/office/${name}`, import.meta.url);

test('the files attached to the pages (img/, assets/) searched by their words; not the pages themselves, nor other folders; kept out of the notes', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'article-files-text-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const blog = join(root, 'blog');
	const cache = join(root, '.retainnote-cache', 'file-text');
	mkdirSync(join(blog, 'water', 'assets'), { recursive: true });
	mkdirSync(join(blog, 'water', 'img'), { recursive: true });
	mkdirSync(join(blog, 'water', 'other'), { recursive: true });
	mkdirSync(join(blog, 'Not A Slug', 'assets'), { recursive: true });
	writeFileSync(join(blog, 'water', 'index.md'), '---\ntitle: 水\n---\n\n水分子的几何优化\n');
	copyFileSync(fixture('report.docx'), join(blog, 'water', 'assets', '报告.docx'));
	writeFileSync(join(blog, 'water', 'img', 'opt.log'), 'Step 1\n SCF Done:  E(RB3LYP) =  -76.4089 A.U.\n');
	writeFileSync(join(blog, 'water', 'other', 'notes.txt'), '水分子的几何优化');
	writeFileSync(join(blog, 'Not A Slug', 'assets', 'a.txt'), '水分子的几何优化');
	writeFileSync(join(blog, 'water', 'img', 'mol.png'), 'png');
	const text = new ArticleFilesText(blog, cache, { pdftotext: null });

	const found = await text.search('水分子', { wait: 5000 });
	assert.equal(found.indexing, false);
	assert.deepEqual(found.results, [{ slug: 'water', path: 'assets/报告.docx', snippet: '水分子的几何优化报告' }]);
	assert.deepEqual((await text.search('rb3lyp')).results.map((result) => result.path), ['img/opt.log']);
	// A file's name alone is not a hit (the words are searched).
	assert.deepEqual((await text.search('mol.png')).results, []);
	// Kept in the cache, which git is told to leave alone; nothing written beside the pages.
	assert.ok(existsSync(join(cache, 'water', 'assets', '报告.docx.txt')));
	assert.equal(readFileSync(join(root, '.retainnote-cache', '.gitignore'), 'utf8'), '*\n');
	assert.ok(!existsSync(join(blog, '.retainnote-text')));

	// A file changed: read again on the next refresh.
	writeFileSync(join(blog, 'water', 'img', 'opt.log'), 'Normal termination of Gaussian\n');
	await text.refresh();
	assert.deepEqual((await text.search('rb3lyp')).results, []);
	assert.deepEqual((await text.search('gaussian')).results.map((result) => result.path), ['img/opt.log']);
});
