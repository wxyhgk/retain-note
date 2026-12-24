import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';

import { initialPageVersion, pageVersion, pageVersions } from './page-version.mjs';

test('the mark changes with the open article’s files and with any article’s index.md, and only then', async (t) => {
	const blog = mkdtempSync(join(tmpdir(), 'page-version-'));
	t.after(() => rmSync(blog, { recursive: true, force: true }));
	const write = (path, text) => {
		mkdirSync(join(blog, path, '..'), { recursive: true });
		writeFileSync(join(blog, path), text);
	};
	write('water/index.md', '---\ntitle: 水\n---\n正文');
	write('water/img/a.png', 'png');
	write('other/index.md', '---\ntitle: 别的\n---\n');
	write('other/assets/run.log', 'log');

	const first = await pageVersion(blog, 'water');
	assert.match(first, /^[\w-]{22}$/u);
	assert.equal(await pageVersion(blog, 'water'), first, 'the same files, the same mark');

	// Another article's files are not on the page; its title is, in the sidebar.
	write('other/assets/run.log', 'longer log');
	assert.equal(await pageVersion(blog, 'water'), first);
	write('other/index.md', '---\ntitle: 改了\n---\n');
	const retitled = await pageVersion(blog, 'water');
	assert.notEqual(retitled, first);

	// The open article: its text, a file in a folder, a new file, a file's time alone.
	write('water/index.md', '---\ntitle: 水\n---\n正文改了');
	const edited = await pageVersion(blog, 'water');
	assert.notEqual(edited, retitled);
	write('water/img/b.png', 'png');
	const added = await pageVersion(blog, 'water');
	assert.notEqual(added, edited);
	utimesSync(join(blog, 'water/img/a.png'), new Date(2020, 0, 1), new Date(2020, 0, 1));
	assert.notEqual(await pageVersion(blog, 'water'), added);

	// A new article, and an article that is not there.
	write('third/index.md', '---\ntitle: 新\n---\n');
	assert.notEqual(await pageVersion(blog, 'other'), await pageVersion(blog, 'third'));
	assert.match(await pageVersion(blog, 'missing'), /^[\w-]{22}$/u);
});

test('batch marks share one index listing and one mark per article index', async (t) => {
	const blog = mkdtempSync(join(tmpdir(), 'page-version-batch-'));
	t.after(() => rmSync(blog, { recursive: true, force: true }));
	for (let index = 0; index < 40; index += 1) {
		const folder = join(blog, `article-${index}`);
		mkdirSync(folder);
		writeFileSync(join(folder, 'index.md'), `# Article ${index}`);
		writeFileSync(join(folder, 'asset.txt'), `asset ${index}`);
	}

	let rootListings = 0;
	const rootIndexMarks = [];
	const versions = await pageVersions(blog, Array.from({ length: 40 }, (_, index) => `article-${index}`), {
		listNames: async (folder) => {
			if (folder === blog) rootListings += 1;
			return readdirSync(folder);
		},
		markFile: async (file) => {
			if (basename(file) === 'index.md' && dirname(dirname(file)) === blog) rootIndexMarks.push(file);
			const info = lstatSync(file);
			return `${info.isDirectory() ? 'd' : info.isSymbolicLink() ? 'l' : 'f'}${info.size}:${info.mtimeMs}`;
		},
	});

	assert.equal(Object.keys(versions).length, 40);
	assert.equal(rootListings, 1);
	assert.equal(rootIndexMarks.length, 80, 'one shared sidebar-index scan plus each article’s own snapshot scan');
	assert.equal(versions['article-0'], await pageVersion(blog, 'article-0'));
	assert.notEqual(versions['article-0'], versions['article-1']);

	writeFileSync(join(blog, 'article-17', 'index.md'), '# Changed title');
	const changed = await pageVersions(blog, Array.from({ length: 40 }, (_, index) => `article-${index}`));
	assert.notEqual(changed['article-0'], versions['article-0']);
});

test('the initial page mark scans only the first article folder', async (t) => {
	const blog = mkdtempSync(join(tmpdir(), 'page-version-initial-'));
	t.after(() => rmSync(blog, { recursive: true, force: true }));
	for (let index = 0; index < 30; index += 1) {
		const folder = join(blog, `article-${index}`);
		mkdirSync(join(folder, 'assets'), { recursive: true });
		writeFileSync(join(folder, 'index.md'), `# Article ${index}`);
		writeFileSync(join(folder, 'assets', 'large-output.log'), 'output');
	}
	const listedFolders = [];
	const markedFiles = [];
	const listNames = async (folder) => {
		listedFolders.push(folder);
		return readdirSync(folder);
	};
	const markFile = async (file) => {
		markedFiles.push(file);
		const info = lstatSync(file);
		return `${info.isDirectory() ? 'd' : info.isSymbolicLink() ? 'l' : 'f'}${info.size}:${info.mtimeMs}`;
	};

	const initial = await initialPageVersion(blog, ['article-0', ...Array.from({ length: 29 }, (_, index) => `article-${index + 1}`)], { listNames, markFile });

	assert.equal(initial.first, 'article-0');
	assert.deepEqual(Object.keys(initial.versions), ['article-0']);
	assert.equal(listedFolders.filter((folder) => folder === blog).length, 1, 'the sidebar index is read once');
	assert.ok(listedFolders.includes(join(blog, 'article-0')));
	assert.ok(!listedFolders.includes(join(blog, 'article-1')));
	assert.ok(markedFiles.includes(join(blog, 'article-1', 'index.md')), 'other page titles still contribute to the sidebar mark');
	assert.ok(!markedFiles.includes(join(blog, 'article-1', 'assets', 'large-output.log')));
	assert.ok(markedFiles.includes(join(blog, 'article-0', 'assets', 'large-output.log')));

	const empty = await initialPageVersion(blog, [], { listNames, markFile });
	assert.deepEqual(empty, { first: null, versions: {} });
});

test('concurrent snapshot checks remain ordered when stat finishes out of order', async () => {
	const blog = join(tmpdir(), 'synthetic-blog');
	const names = Array.from({ length: 150 }, (_, i) => 'article-' + i);
	const listNames = async (dir) => dir === blog ? names : [];
	const markFile = (file) => basename(dirname(file));
	const serial = await pageVersions(blog, ['article-0'], { listNames, markFile });
	let pending = 0;
	let peak = 0;
	const concurrent = await pageVersions(blog, ['article-0'], { listNames, markFile: async (file) => {
		peak = Math.max(++pending, peak);
		if (markFile(file).endsWith('0')) await new Promise((done) => setImmediate(done));
		pending--;
		return markFile(file);
	} });
	assert.deepEqual(concurrent, serial);
	assert.ok(peak > 1 && peak < names.length);
});
