import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Readable } from 'node:stream';

import { atomicWriteText, toldMade, toldWritten } from '../files/atomic-write.mjs';
import { ArticleFileManager } from '../files/file-manager.mjs';
import { BlogWatcher } from './blog-watcher.mjs';
import { ArticleHistory } from './article-history.mjs';
import { DiskBackups } from './disk-backups.mjs';
import { filesByPage, ToReview } from './to-review.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'to-review-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	for (const slug of ['dns', 'hf']) {
		await mkdir(join(blogRoot, slug), { recursive: true });
		await writeFile(join(blogRoot, slug, 'index.md'), `---\ntitle: ${slug}\n---\n`);
	}
	return { root, blogRoot, file: join(root, 'chats', 'to-review.json') };
}

test('a turn’s files, by page: those of a page’s private ai/ and of no page left out', () => {
	const pages = filesByPage([
		{ path: 'dns/index.md', status: 'changed' },
		{ path: 'dns/assets/dns.html', status: 'added' },
		{ path: 'dns/ai/shots/widget-1.png', status: 'added' },
		{ path: 'AGENTS.md', status: 'changed' },
		{ path: '.trash/x/index.md', status: 'added' },
		{ path: 'hf/img/a.png', status: 'deleted' },
	]);
	assert.deepEqual([...pages], [
		['dns', [{ path: 'index.md', status: 'changed' }, { path: 'assets/dns.html', status: 'added' }]],
		['hf', [{ path: 'img/a.png', status: 'deleted' }]],
	]);
});

test('待看: a page an AI changed, its files and who, till 看过了; kept apart from the notes, read back', async (t) => {
	const { blogRoot, file } = await folder(t);
	let clock = 1000;
	const review = new ToReview({ file, blogRoot, now: () => clock });
	const told = [];
	review.subscribe((event) => told.push([event.slug, event.page ? event.page.files.map((each) => each.path) : null]));
	await review.touched('dns', { files: [{ path: 'index.md', status: 'changed' }, { path: 'assets/dns.html', status: 'added' }], by: { conversation: 'c1', title: '画 DNS 图', agent: 'Claude Code' } });
	clock = 2000;
	await review.touched('hf', { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	clock = 3000;
	// Changed again, by the same conversation: its files gathered, the one it made still made by it.
	await review.touched('dns', { files: [{ path: 'assets/dns.html', status: 'changed' }], by: { conversation: 'c1', title: '画 DNS 图', agent: 'Claude Code' } });
	const { pages } = await review.list();
	assert.deepEqual(pages.map((page) => page.slug), ['dns', 'hf']);
	assert.deepEqual(pages[0].files.map(({ path, status }) => [path, status]), [['index.md', 'changed'], ['assets/dns.html', 'added']]);
	assert.deepEqual(pages[0].by, [{ conversation: 'c1', title: '画 DNS 图', agent: 'Claude Code', at: 3000 }]);
	assert.deepEqual([pages[0].first, pages[0].last], [1000, 3000]);
	assert.deepEqual(pages[1].by, [{ outside: true, at: 2000 }]);
	// Nothing written into the notes: kept in its own file, read back by another.
	assert.equal(await readFile(join(blogRoot, 'dns', 'index.md'), 'utf8'), '---\ntitle: dns\n---\n');
	assert.deepEqual((await new ToReview({ file, blogRoot }).list()).pages.map((page) => page.slug), ['dns', 'hf']);
	// 看过了.
	assert.deepEqual(await review.seen('dns'), { seen: true });
	assert.deepEqual(await review.seen('dns'), { seen: false });
	assert.deepEqual((await review.list()).pages.map((page) => page.slug), ['hf']);
	assert.deepEqual(told.at(-1), ['dns', null]);
});

test('what was seen changed outside during a conversation’s turn is named by the conversation; undone, deleted, renamed, gone', async (t) => {
	const { blogRoot, file } = await folder(t);
	let clock = 1000;
	const review = new ToReview({ file, blogRoot, now: () => clock });
	await review.touched('dns', { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	clock = 6000;
	await review.touched('dns', { files: [{ path: 'index.md', status: 'changed' }, { path: 'assets/a.html', status: 'added' }], by: { conversation: 'c1', title: '对话', agent: 'pi' }, since: 4000 });
	let [page] = (await review.list()).pages;
	const who = () => page.by.map((each) => ('outside' in each ? `outside@${each.at}` : each.conversation));
	// Changed outside before the turn began: another AI's, kept.
	assert.deepEqual(who(), ['outside@1000', 'c1']);
	// Seen changed outside while a turn of c2 went on: c2's own writes, named by it.
	clock = 7000;
	await review.touched('dns', { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	clock = 8000;
	await review.touched('dns', { files: [{ path: 'index.md', status: 'changed' }], by: { conversation: 'c2', title: '另一个', agent: 'Codex' }, since: 6500 });
	[page] = (await review.list()).pages;
	assert.deepEqual(who(), ['c1', 'c2']);
	// The turn undone: its file no longer to look at.
	await review.undone('dns', ['assets/a.html']);
	[page] = (await review.list()).pages;
	assert.deepEqual(page.files.map((each) => each.path), ['index.md']);
	// Its only file deleted: let go.
	await review.touched('dns', { files: [{ path: 'index.md', status: 'deleted' }], by: { outside: true } });
	assert.deepEqual((await review.list()).pages, []);
	// Renamed: followed; the page gone from disk: not listed.
	await review.touched('hf', { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	await review.renamed('hf', 'hartree-fock');
	assert.deepEqual((await review.list()).pages, []);
	await mkdir(join(blogRoot, 'hartree-fock'));
	await writeFile(join(blogRoot, 'hartree-fock', 'index.md'), '---\ntitle: hf\n---\n');
	assert.deepEqual((await review.list()).pages.map((each) => each.slug), ['hartree-fock']);
});

/** A stand-in for the blog's watcher: the test says what changed. */
function fakeWatcher() {
	const listeners = new Set();
	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		tell: (slug, paths = ['index.md']) => {
			for (const listener of listeners) listener([{ slug, paths }]);
		},
	};
}

test('outside RetainNote: a page changed or made is told; the Studio’s own writes, pages it makes and renames are not', async (t) => {
	const { blogRoot } = await folder(t);
	const watcher = fakeWatcher();
	const outside = [];
	const backups = new DiskBackups(blogRoot, new ArticleHistory(blogRoot), watcher, { outside: (slug, files) => outside.push([slug, files.map((file) => `${file.status} ${file.path}`).join(', ')]), appearedWait: 50 });
	t.after(() => backups.stop());
	await backups.start();
	// The Studio's own save: not.
	await atomicWriteText(join(blogRoot, 'dns', 'index.md'), '---\ntitle: dns\n---\n\n作者写的。\n');
	await backups.check('dns');
	// Another's (an AI in the terminal): told.
	await writeFile(join(blogRoot, 'hf', 'index.md'), '---\ntitle: hf\n---\n\nAI 写的。\n');
	await backups.check('hf');
	// A page made outside: told once it is not the Studio's.
	await mkdir(join(blogRoot, 'made-outside'));
	await writeFile(join(blogRoot, 'made-outside', 'index.md'), '---\ntitle: 新\n---\n');
	await backups.check('made-outside');
	// One the Studio made (told a moment after the disk has it), and one it renamed: not.
	await mkdir(join(blogRoot, 'made-here'));
	await writeFile(join(blogRoot, 'made-here', 'index.md'), '---\ntitle: 新\n---\n');
	await backups.check('made-here');
	toldWritten(join(blogRoot, 'made-here', 'index.md'), '---\ntitle: 新\n---\n');
	await mkdir(join(blogRoot, 'renamed-here'));
	await writeFile(join(blogRoot, 'renamed-here', 'index.md'), '---\ntitle: dns\n---\n\n作者写的。\n');
	await backups.check('renamed-here');
	backups.renamed('dns', 'renamed-here');
	await new Promise((done) => setTimeout(done, 120));
	assert.deepEqual(outside, [['hf', 'changed index.md'], ['made-outside', 'added index.md']]);
});

test('outside RetainNote: a widget’s code or a picture changed or put in a page is told too; the Studio’s own uploads, copies and moves, and a job’s runs, are not', async (t) => {
	const { blogRoot } = await folder(t);
	await mkdir(join(blogRoot, 'hf', 'assets'), { recursive: true });
	await mkdir(join(blogRoot, 'hf', 'img'), { recursive: true });
	await writeFile(join(blogRoot, 'hf', 'assets', 'scf.html'), '<p>原来的</p>');
	await writeFile(join(blogRoot, 'hf', 'img', 'orbital.png'), 'png');
	const watcher = fakeWatcher();
	const outside = [];
	const backups = new DiskBackups(blogRoot, new ArticleHistory(blogRoot), watcher, { outside: (slug, files) => outside.push([slug, files.map((file) => `${file.status} ${file.path}`).join(', ')]), appearedWait: 50 });
	t.after(() => backups.stop());
	await backups.start();
	const seen = async (slug, paths) => {
		for (const listener of [watcher]) listener.tell(slug, paths);
		await backups.check(slug);
	};
	// An AI in the terminal changes a widget's code and adds one (the text of the page as it was).
	await new Promise((done) => setTimeout(done, 20));
	await writeFile(join(blogRoot, 'hf', 'assets', 'scf.html'), '<p>AI 改过的</p>');
	await writeFile(join(blogRoot, 'hf', 'assets', 'new.html'), '<p>AI 写的</p>');
	await seen('hf', ['assets/scf.html', 'assets/new.html']);
	// Looked at again with nothing changed: not told twice.
	await seen('hf', ['assets/scf.html']);
	// The Studio's own: an upload (the author's picture), a folder it moved in; a job's run; one deleted.
	await writeFile(join(blogRoot, 'hf', 'img', 'pasted.png'), 'png');
	toldMade(join(blogRoot, 'hf', 'img', 'pasted.png'));
	await mkdir(join(blogRoot, 'hf', 'assets', 'data'), { recursive: true });
	await writeFile(join(blogRoot, 'hf', 'assets', 'data', 'a.csv'), '1,2');
	toldMade(join(blogRoot, 'hf', 'assets', 'data'));
	await mkdir(join(blogRoot, 'hf', 'assets', 'jobs', 'opt', 'run-1'), { recursive: true });
	await writeFile(join(blogRoot, 'hf', 'assets', 'jobs', 'opt', 'run-1', 'out.log'), 'SCF Done');
	await rm(join(blogRoot, 'hf', 'img', 'orbital.png'));
	await seen('hf', ['img/pasted.png', 'assets/data', 'assets/jobs/opt/run-1/out.log', 'img/orbital.png']);
	// A page made outside with its widget: the files with it.
	await mkdir(join(blogRoot, 'made-outside', 'assets'), { recursive: true });
	await writeFile(join(blogRoot, 'made-outside', 'assets', 'w.html'), '<p>模块</p>');
	await writeFile(join(blogRoot, 'made-outside', 'index.md'), '---\ntitle: 新\n---\n');
	await seen('made-outside', ['', 'index.md', 'assets/w.html']);
	// One the Studio made, its pictures copied along: none of it.
	await mkdir(join(blogRoot, 'made-here', 'img'), { recursive: true });
	await writeFile(join(blogRoot, 'made-here', 'img', 'copied.png'), 'png');
	await writeFile(join(blogRoot, 'made-here', 'index.md'), '---\ntitle: 新\n---\n');
	await seen('made-here', ['', 'index.md', 'img/copied.png']);
	toldWritten(join(blogRoot, 'made-here', 'index.md'), '---\ntitle: 新\n---\n');
	await new Promise((done) => setTimeout(done, 120));
	// Changed again outside after it: told.
	await new Promise((done) => setTimeout(done, 20));
	await writeFile(join(blogRoot, 'made-outside', 'assets', 'w.html'), '<p>又改了</p>');
	await seen('made-outside', ['assets/w.html']);
	assert.deepEqual(outside, [
		['hf', 'changed assets/scf.html, added assets/new.html'],
		['made-outside', 'added index.md, added assets/w.html'],
		['made-outside', 'changed assets/w.html'],
	]);
});

test('with the blog’s own watcher: a widget’s code an AI writes in assets/ is told; one the author uploads there is not', async (t) => {
	const { root, blogRoot } = await folder(t);
	const outside = [];
	const backups = new DiskBackups(blogRoot, new ArticleHistory(blogRoot), new BlogWatcher(blogRoot, { delay: 20 }), { outside: (slug, files) => outside.push([slug, files.map((file) => file.path).join(', ')]), appearedWait: 50 });
	t.after(() => backups.stop());
	await backups.start();
	const manager = new ArticleFileManager(blogRoot, { trashRoot: join(root, 'trash') });
	await manager.upload('hf', 'assets', 'mine.html', Readable.from([Buffer.from('<p>作者的</p>')]));
	await new Promise((done) => setTimeout(done, 300));
	await writeFile(join(blogRoot, 'hf', 'assets', 'fig.html'), '<p>AI 画的图</p>');
	for (let tries = 0; tries < 100 && !outside.length; tries += 1) await new Promise((done) => setTimeout(done, 20));
	await new Promise((done) => setTimeout(done, 200));
	assert.deepEqual(outside, [['hf', 'assets/fig.html']]);
});
