import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { atomicWriteText, toldWritten } from '../files/atomic-write.mjs';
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
		tell: (slug) => {
			for (const listener of listeners) listener([{ slug, paths: ['index.md'] }]);
		},
	};
}

test('outside RetainNote: a page changed or made is told; the Studio’s own writes, pages it makes and renames are not', async (t) => {
	const { blogRoot } = await folder(t);
	const watcher = fakeWatcher();
	const outside = [];
	const backups = new DiskBackups(blogRoot, new ArticleHistory(blogRoot), watcher, { outside: (slug, how) => outside.push([slug, how]), appearedWait: 50 });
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
	assert.deepEqual(outside, [['hf', 'changed'], ['made-outside', 'added']]);
});
