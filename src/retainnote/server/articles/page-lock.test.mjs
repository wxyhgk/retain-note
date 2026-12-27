import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ArticleRepository } from './article-repository.mjs';
import { pageLockPath, withPageLocks } from './page-lock.mjs';

async function blog(t, pages = {}) {
	const root = await mkdtemp(join(tmpdir(), 'page-lock-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const articles = new ArticleRepository(blogRoot);
	for (const [slug, { title = slug, parent = '', body = '正文。' } = {}] of Object.entries(pages)) await articles.create({ slug, title, parent, body });
	const file = (slug) => join(blogRoot, slug, 'index.md');
	return { blogRoot, articles, file, text: (slug) => readFile(file(slug), 'utf8') };
}

/** A program of its own running `body`, with a repository on the same pages. */
function program(blogRoot, body) {
	const code = `import { ArticleRepository } from ${JSON.stringify(new URL('./article-repository.mjs', import.meta.url).href)}; const articles = new ArticleRepository(${JSON.stringify(blogRoot)}); ${body}`;
	const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
	let out = '';
	child.stdout.on('data', (chunk) => { out += chunk; });
	return new Promise((done) => child.on('exit', (code) => done({ out, code })));
}

test('two programs write one page 200 times each: everything said to be saved is there', { timeout: 120_000 }, async (t) => {
	const { blogRoot, text } = await blog(t, { page: {} });
	const lines = (name) => `for (let i = 0; i < 200; i++) await articles.save('page', (source) => source + ${JSON.stringify(name)} + i + '\\n');`;
	const ended = await Promise.all(['甲', '乙'].map((name) => program(blogRoot, lines(name))));
	assert.deepEqual(ended, [{ out: '', code: 0 }, { out: '', code: 0 }]);
	const source = await text('page');
	for (const name of ['甲', '乙']) assert.equal(source.match(new RegExp(`^${name}\\d+$`, 'gmu'))?.length, 200, name);
});

test('one adds lines while another moves a page in and out from under it: both kept', { timeout: 120_000 }, async (t) => {
	const { blogRoot, text } = await blog(t, { page: {}, child: { title: '子页' } });
	const ended = await Promise.all([
		program(blogRoot, `for (let i = 0; i < 100; i++) await articles.save('page', (source) => source + '行' + i + '\\n');`),
		program(blogRoot, `for (let i = 0; i < 25; i++) for (const parent of ['page', '']) await articles.setParent('child', parent); await articles.setParent('child', 'page');`),
	]);
	assert.deepEqual(ended.map(({ code }) => code), [0, 0]);
	const source = await text('page');
	assert.equal(source.match(/^行\d+$/gmu)?.length, 100);
	assert.equal(source.match(/\]\(\/blog\/child\/\)/gu)?.length, 1);
});

test('pages asked for in either order by two programs: neither waits for the other forever', { timeout: 60_000 }, async (t) => {
	const { blogRoot } = await blog(t, { a: {}, b: {} });
	const one = (slugs) => `for (let i = 0; i < 100; i++) await articles.exclusiveAll(${JSON.stringify(slugs)}, () => {});`;
	const ended = await Promise.all([program(blogRoot, one(['a', 'b'])), program(blogRoot, one(['b', 'a']))]);
	assert.deepEqual(ended.map(({ code }) => code), [0, 0]);
});

test('every way of changing a page waits for the program holding it', async (t) => {
	const { blogRoot, articles } = await blog(t, { page: {}, other: {}, child: { parent: 'page' } });
	const waiting = {
		save: () => articles.save('page', (source) => `${source}字\n`),
		setParent: () => articles.setParent('page', 'other'),
		view: () => articles.saveMoleculeView('page', 'x', {}),
		duplicate: () => articles.duplicate('page', 'copy'),
		merge: () => articles.merge('child'),
		create: () => articles.create({ slug: 'new', title: '新' }),
		rename: () => articles.rename('other', 'taken'),
	};
	for (const [name, act] of Object.entries(waiting)) {
		let held = true;
		let early = false;
		let acted;
		await withPageLocks(blogRoot, ['new', 'page', 'taken'], async () => {
			acted = act().catch(() => {}).then(() => { early = held; });
			await new Promise((done) => setTimeout(done, 40));
			held = false;
		});
		await acted;
		assert.equal(early, false, name);
	}
	await assert.rejects(access(pageLockPath(blogRoot, 'page')), { code: 'ENOENT' });
});

test('an editor that knows no lock writes the page right before it is replaced: its words stay', async (t) => {
	const { articles, file, text } = await blog(t, { page: {}, child: { title: '子页' } });
	/** Writes `line` at the end of the page, `times` times, each as its text is being worked out. */
	const meanwhile = (line, times = 1) => async (source) => {
		if (times-- > 0) await writeFile(file('page'), `${source}${line}\n`);
	};
	// A change worked out from the text is worked out again.
	await articles.save('page', (source) => `${source}加的。\n`, { before: meanwhile('vim 写的。') });
	assert.match(await text('page'), /vim 写的。\n加的。\n$/u);

	// A text worked out beforehand cannot be: refused, the page as the editor left it.
	const { source, revision } = await articles.read('page');
	await assert.rejects(articles.save('page', { source: `${source}旧的。\n`, expectedRevision: revision }, { before: meanwhile('又写的。') }), { statusCode: 409 });
	assert.match(await text('page'), /加的。\n又写的。\n$/u);

	// Links that follow a title, in another page: kept as a version first, which is when it is written here.
	await articles.setParent('child', 'page');
	const once = meanwhile('标题改的时候写的。');
	articles.keep = (_slug, current) => once(current);
	const child = await articles.read('child');
	await articles.save('child', { source: child.source.replace('子页', '新名'), expectedRevision: child.revision });
	assert.match(await text('page'), /\[新名\]\(\/blog\/child\/\)[\s\S]*标题改的时候写的。\n$/u);

	// One that never stops writing: said, not fought.
	await assert.rejects(articles.save('page', (current) => `${current}加的。\n`, { before: meanwhile('一直写。', 99) }), { statusCode: 409 });
});

test('a page held too long by another program: refused as busy, nothing written', async (t) => {
	const { blogRoot, text } = await blog(t, { page: {} });
	const before = await text('page');
	// Another program's lock: the one that started this one, still running.
	const path = pageLockPath(blogRoot, 'page');
	await writeFile(path, JSON.stringify({ pid: process.ppid, thread: 0, host: (await import('node:os')).hostname(), process: 'x', token: 'x' }));
	await assert.rejects(withPageLocks(blogRoot, 'page', () => {}, { wait: 50 }), { name: 'PageBusyError', code: 'PAGE_BUSY', statusCode: 503 });
	assert.equal(await text('page'), before);
	await rm(path);
});
