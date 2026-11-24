import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { checkNoteFiles } from './files-check.mjs';

function page(root, slug, source, files = {}) {
	const folder = join(root, slug);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, 'index.md'), source);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), { recursive: true });
		writeFileSync(join(folder, path), text);
	}
}

test('files nothing points at, and what is pointed at but not there, across all the pages', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'files-check-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	page(
		root,
		'first',
		[
			'---',
			'title: 第一篇',
			'heroImage: ./img/cover.png',
			'---',
			'',
			'![图](img/used.png) ![没有的图](img/gone.png) ![又一次](./img/gone.png)',
			'',
			'[报告](assets/report.pdf) [另一页](other-page) [没了的附件](assets/old.docx) [网址](https://example.com/a.png)',
			'',
			'```xyz',
			'@file ./assets/water.xyz',
			'```',
			'',
			'<img src="img/missing-html.png">',
			'',
			'```widget',
			'<script>fetch(note.file("plot.html"))</script>',
			'```',
		].join('\n'),
		{
			'img/cover.png': 'x',
			'img/used.png': 'x',
			'img/lonely.png': 'xxxx',
			'assets/report.pdf': 'x',
			'assets/water.xyz': 'x',
			'assets/plot.html': '<script>fetch("data.csv")</script>',
			'assets/data.csv': '1,2',
			'assets/refs.bib': '@article{a}',
			'assets/.DS_Store': 'x',
			'assets/deep/unused.txt': 'nobody',
			'notes.txt': 'not in img/ or assets/: the page\'s own',
		},
	);
	page(root, 'second', '---\ntitle: 第二篇\n---\n\n![](img/a.png)\n', { 'img/a.png': 'x', 'img/b.png': 'x' });
	// A folder pointed at: all in it are used.
	page(root, 'third', '---\ntitle: 第三篇\n---\n\n[数据](assets/run)\n', { 'assets/run/out.log': 'x', 'assets/run/in.inp': 'x' });
	mkdirSync(join(root, 'Not-A-Page'));

	const check = await checkNoteFiles(root);
	assert.equal(check.pages, 3);
	assert.deepEqual(
		check.unused.map(({ slug, title, path, size }) => [slug, title, path, size]),
		[
			['second', '第二篇', 'img/b.png', 1],
			['first', '第一篇', 'assets/deep/unused.txt', 6],
			['first', '第一篇', 'img/lonely.png', 4],
		],
	);
	assert.deepEqual(
		check.missing.map(({ slug, path, kind, count }) => [slug, path, kind, count]),
		[
			['first', 'assets/old.docx', 'link', 1],
			['first', 'img/gone.png', 'image', 2],
			['first', 'img/missing-html.png', 'html', 1],
		],
	);
});

test('no pages, or no folder: nothing found', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'files-check-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	assert.deepEqual(await checkNoteFiles(join(root, 'none')), { pages: 0, files: 0, unused: [], missing: [] });
});
