import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fsPromises, { access, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';
import { ArticleGit } from './article-git.mjs';
import { ArticleRepository } from './article-repository.mjs';
import { BlogWatcher } from './blog-watcher.mjs';

/**
 * A change to several pages cut off anywhere, and what is found once a program looks again. Cut off two ways: in this
 * process, every write to the disk refused from the Nth on (as after a power cut: nothing more happens, nothing is
 * cleaned up), for every N there is; and in a program of its own, killed there.
 */

/** What changes the disk. (A file written through its handle was opened first: that is counted.) */
const WRITES = ['writeFile', 'rename', 'rm', 'mkdir', 'cp', 'open', 'utimes'];
const real = Object.fromEntries(WRITES.map((name) => [name, fsPromises[name]]));

/** Runs `task`; from the `at`th write on, none reaches the disk. How many there were. */
async function cutOff(at, task) {
	let count = 0;
	for (const name of WRITES) {
		fsPromises[name] = (...args) => {
			if (name === 'open' && args[1] === 'r') return real.open(...args);
			count += 1;
			if (count > at) return Promise.reject(Object.assign(new Error('cut off'), { code: 'ECUT' }));
			return real[name](...args);
		};
	}
	syncBuiltinESMExports();
	try {
		await task();
	} catch (error) {
		if (count <= at) throw error;
	} finally {
		Object.assign(fsPromises, real);
		syncBuiltinESMExports();
	}
	return count;
}

const PAGES = {
	home: { title: '总目录', body: '开头。\n\n[项目](/blog/project/)\n\n[方法](/blog/method/)' },
	project: { title: '项目', body: '前言。\n\n[方法](/blog/method/)\n\n## 结果\n\n能量 -76.4，见 ![图](./img/e.png)。\n\n## 尾声\n\n完。' },
	method: { title: '方法', parent: 'project', body: '先算一遍。\n\n![图](./img/plot.png)' },
	detail: { title: '细节', parent: 'method', body: '细节的话，回 [方法](/blog/method/)。' },
	other: { title: '别处', parent: 'project', body: '见 [方法](/blog/method/)。' },
};

/** Every operation that writes several pages, on PAGES. */
const OPERATIONS = {
	'split_page': (ops) => ops.splitPage({ slug: 'project', heading: '结果' }),
	'move_blocks': (ops) => ops.moveBlocks({ slug: 'project', to: 'home', heading: '结果' }),
	'move_blocks, a page under it among them': async (ops) => ops.moveBlocks({ slug: 'project', to: 'home', id: (await ops.readPage({ slug: 'project', blocks: true })).blocks[1].id }),
	'merge_page': (ops) => ops.mergePage({ slug: 'method' }),
	'rename_page': (ops) => ops.renamePage({ slug: 'method', to: 'methods' }),
	'move_page': (ops) => ops.movePage({ slug: 'method', parent: 'home' }),
	'move_page among its siblings': (ops) => ops.movePage({ slug: 'detail', parent: 'project', after: 'method' }),
	'a title changed': (ops) => ops.updatePage({ slug: 'method', title: '计算方法' }),
	'delete_page': (ops) => ops.deletePage({ slug: 'project' }),
	'delete_page, those under it lifted': (ops) => ops.deletePage({ slug: 'project', children: 'lift' }),
};

async function notes(t) {
	const root = await mkdtemp(join(tmpdir(), 'page-operations-'));
	const blog = join(root, 'blog');
	const was = { RETAINNOTE_BLOG_DIR: process.env.RETAINNOTE_BLOG_DIR, RETAINNOTE_NOTES_DIR: process.env.RETAINNOTE_NOTES_DIR };
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = root;
	const warn = console.warn;
	console.warn = () => {};
	t.after(async () => {
		console.warn = warn;
		for (const [name, value] of Object.entries(was)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
		await rm(root, { recursive: true, force: true });
	});
	await mkdir(blog);
	const articles = new ArticleRepository(blog);
	for (const [slug, page] of Object.entries(PAGES)) await articles.create({ slug, ...page });
	await writeFile(join(blog, 'project', 'img', 'e.png'), 'energy');
	await writeFile(join(blog, 'method', 'img', 'plot.png'), 'plot');
	await cp(blog, join(root, 'as-made'), { recursive: true });
	const text = (slug) => readFile(join(blog, slug, 'index.md'), 'utf8');
	return {
		root, blog, text,
		ops: () => createRetainNoteOps({ root }),
		papers: join(root, '.retainnote-ops', 'blog'),
		again: async () => {
			for (const name of await readdir(root)) if (name !== 'as-made') await rm(join(root, name), { recursive: true });
			await cp(join(root, 'as-made'), blog, { recursive: true });
		},
	};
}

/** Every page there is, in the trash too, by its text; names made up from the time, said alike. */
async function state({ root, blog }) {
	const alike = (value) => value.replaceAll(/note-\d{8}-\d{6}(?:-\d+)?/gu, 'note-NEW');
	const found = {};
	const look = async (folder, named) => {
		for (const name of await readdir(folder).catch(() => [])) {
			const source = await readFile(join(folder, name, 'index.md'), 'utf8').catch(() => null);
			if (source === null) continue;
			const files = (await readdir(join(folder, name, 'img')).catch(() => [])).sort();
			found[alike(named(name))] = { source: alike(source), files };
		}
	};
	await look(blog, (name) => name);
	await look(join(root, '.retainnote-trash', 'articles'), (name) => `trash/${name.replace(/^[\dTZ-]+-(?=[a-z])/u, '')}`);
	await look(join(blog, '.retainnote-trash', 'articles'), (name) => `trash/${name.replace(/^[\dTZ-]+-(?=[a-z])/u, '')}`);
	return found;
}

/** Nothing is left to be done: no paper, no lock, nothing half written. */
async function nothingLeft({ root, papers, blog }) {
	assert.deepEqual((await readdir(papers).catch(() => [])).filter((name) => name !== '.gitignore'), []);
	assert.deepEqual((await readdir(join(root, '.retainnote-cache', 'locks', 'blog')).catch(() => [])).filter((name) => name !== '.gitignore'), []);
	for (const name of await readdir(blog)) {
		if (!name.startsWith('.')) await access(join(blog, name, 'index.md'));
	}
}

/** What the author wrote, every sentence of it. */
const WORDS = ['开头。', '前言。', '能量 -76.4', '完。', '先算一遍。', '细节的话'];
const sentences = (pages) => {
	const all = Object.values(pages).map(({ source }) => source).join('\n');
	return WORDS.filter((words) => !all.includes(words));
};

for (const [name, run] of Object.entries(OPERATIONS)) {
	test(`${name}, cut off before each of its writes: nothing is lost, and the next program finishes it`, { timeout: 120_000 }, async (t) => {
		const at = await notes(t);
		const before = await state(at);
		await run(at.ops());
		const after = await state(at);
		assert.notDeepEqual(after, before);
		await nothingLeft(at);
		let finished = 0;
		for (let writes = 0; ; writes += 1) {
			await at.again();
			const count = await cutOff(writes, () => run(at.ops()));
			assert.deepEqual(sentences(await state(at)), [], `cut off after ${writes} writes: lost`);
			// The program started again: whatever it is asked for.
			await at.ops().listPages();
			const now = await state(at);
			const all = isSame(now, after);
			assert.ok(all || isAsBefore(now, before), `cut off after ${writes} writes: neither as before nor as asked\n${JSON.stringify(now, null, '\t')}`);
			if (all) finished += 1;
			await at.ops().listPages();
			await assertNoPapers(at);
			if (count <= writes) break;
		}
		assert.ok(finished > 1, 'cut off in the middle, it was finished');
	});
}

const isSame = (one, other) => JSON.stringify(Object.entries(one).sort()) === JSON.stringify(Object.entries(other).sort());
/** Nothing was begun: a file copied into the page above before that, or half of one, may be there; every page and file that was is. */
const isAsBefore = (now, before) => isSame(textsOf(now), textsOf(before)) && Object.entries(before).every(([slug, { files }]) => files.every((file) => now[slug].files.includes(file)));
const textsOf = (pages) => Object.fromEntries(Object.entries(pages).map(([slug, { source }]) => [slug, source]));
const assertNoPapers = async ({ papers }) => assert.deepEqual((await readdir(papers).catch(() => [])).filter((name) => /\.(?:jsonl|tmp|lock|broken)/u.test(name)), []);

/** A program of its own doing `body` (`ops`, `articles`), killed right before its `at`th write (0: never); its output. */
function program({ root, blog }, body, at = 0) {
	const here = (path) => JSON.stringify(new URL(path, import.meta.url).href);
	const code = `
		import fs from 'node:fs/promises';
		import { syncBuiltinESMExports } from 'node:module';
		const { createRetainNoteOps } = await import(${here('../../ops/retainnote-ops.mjs')});
		const { ArticleRepository } = await import(${here('./article-repository.mjs')});
		const ops = createRetainNoteOps({ root: ${JSON.stringify(root)} });
		const articles = new ArticleRepository(${JSON.stringify(blog)});
		let count = 0;
		if (${at}) for (const name of ${JSON.stringify(WRITES)}) {
			const real = fs[name];
			fs[name] = (...args) => {
				if (!(name === 'open' && args[1] === 'r') && ++count === ${at}) process.kill(process.pid, 'SIGKILL');
				return real(...args);
			};
		}
		syncBuiltinESMExports();
		${body}`;
	const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
	let out = '';
	child.stdout.on('data', (chunk) => { out += chunk; });
	return { child, ended: new Promise((done) => child.on('exit', (exit, signal) => done({ out, exit, signal }))) };
}

test('a program killed in the middle of merging: another finishes it', { timeout: 120_000 }, async (t) => {
	const at = await notes(t);
	const before = await state(at);
	await at.ops().mergePage({ slug: 'method' });
	const after = await state(at);
	let finished = 0;
	for (const writes of [16, 20, 24, 28, 32]) {
		await at.again();
		assert.equal((await program(at, `await ops.mergePage({ slug: 'method' });`, writes).ended).signal, 'SIGKILL');
		assert.deepEqual(sentences(await state(at)), []);
		await at.ops().listPages();
		const now = await state(at);
		if (isSame(now, after)) finished += 1;
		else assert.ok(isAsBefore(now, before), JSON.stringify(now, null, '\t'));
		await assertNoPapers(at);
	}
	assert.ok(finished >= 2, `${finished} finished`);
});

/** The operation cut off once its paper is written and `done` of its steps are; false when it has not so many. */
async function cutAfter(at, run, done) {
	for (let writes = 0; ; writes += 1) {
		await at.again();
		if ((await cutOff(writes, () => run(at.ops()))) <= writes) return false;
		const [paper] = (await readdir(at.papers).catch(() => [])).filter((name) => name.endsWith('.jsonl'));
		if (paper && (await readFile(join(at.papers, paper), 'utf8')).split('\n').length - 2 >= done) return true;
	}
}

test('a page changed after the program ended keeps what it has: what it was to have goes to its history, the author is told, the other pages go on', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	const rename = (ops) => ops.renamePage({ slug: 'method', to: 'methods' });
	assert.ok(await cutAfter(at, rename, 1));
	await writeFile(join(at.blog, 'other', 'index.md'), `${await at.text('other')}\n后来写的。\n`);
	const ops = at.ops();
	await ops.listPages();
	assert.match(await at.text('other'), /\/blog\/method\/[\s\S]*后来写的。/u);
	assert.match(await at.text('home'), /\/blog\/methods\//u);
	assert.equal(articleSummary(await at.text('detail'), '').parent, 'methods');
	const [version] = await ops.listHistory({ slug: 'other' });
	assert.equal(version.reason, 'unsaved');
	assert.match(await readFile(join(at.blog, 'other', 'ai', 'history', version.name), 'utf8'), /\/blog\/methods\//u);
	await assertNoPapers(at);

	const told = [];
	const articles = new ArticleRepository(at.blog);
	await articles.tellInterrupted((notice) => told.push(notice));
	await articles.tellInterrupted((notice) => told.push(notice));
	assert.equal(told.length, 1);
	assert.equal(told[0].page, 'other');
	assert.match(told[0].body, /「别处」.*历史版本/u);
});

test('what was to be added could not be: what it was to be taken from stays', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	assert.ok(await cutAfter(at, (ops) => ops.mergePage({ slug: 'method' }), 0));
	await writeFile(join(at.blog, 'project', 'index.md'), `${await at.text('project')}\n后来写的。\n`);
	await at.ops().listPages();
	assert.doesNotMatch(await at.text('project'), /先算一遍/u);
	assert.match(await at.text('method'), /先算一遍/u);
	assert.match(await at.text('other'), /\/blog\/method\//u);
	await nothingLeft({ ...at, papers: join(at.root, 'none') });

	// Written into the page about to go to the trash: it does not go.
	assert.ok(await cutAfter(at, (ops) => ops.mergePage({ slug: 'method' }), 1));
	await writeFile(join(at.blog, 'method', 'index.md'), `${await at.text('method')}\n后来写的。\n`);
	await at.ops().listPages();
	assert.match(await at.text('project'), /先算一遍/u);
	assert.match(await at.text('method'), /后来写的。/u);
});

test('a page done already and changed since: it is done, and the rest follows', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	const split = (ops) => ops.splitPage({ slug: 'project', heading: '结果' });
	assert.ok(await cutAfter(at, split, 1));
	const made = (await readdir(at.blog)).find((name) => name.startsWith('note-'));
	await writeFile(join(at.blog, made, 'index.md'), `${await at.text(made)}\n后来写的。\n`);
	await at.ops().listPages();
	assert.match(await at.text(made), /能量 -76\.4[\s\S]*后来写的。/u);
	assert.doesNotMatch(await at.text('project'), /能量/u);
	await nothingLeft(at);
});

test('two programs find the same unfinished change: it is done once', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	assert.ok(await cutAfter(at, (ops) => ops.renamePage({ slug: 'method', to: 'methods' }), 1));
	// Cut off in this process, which goes on: to the others, its locks are a running program's.
	for (const folder of [at.papers, join(at.root, '.retainnote-cache', 'locks', 'blog')]) for (const name of await readdir(folder)) if (name.endsWith('.lock')) await rm(join(folder, name));
	const ended = await Promise.all([1, 2, 3].map(() => program(at, 'await ops.listPages(); await ops.listPages();').ended));
	assert.deepEqual(ended.map(({ exit }) => exit), [0, 0, 0]);
	// One that found it being done left it to the one doing it, which has ended too by now.
	assert.match(await at.text('home'), /\/blog\/methods\//u);
	assert.match(await at.text('other'), /\/blog\/methods\//u);
	await nothingLeft(at);
	for (const slug of ['home', 'other']) assert.equal((await readdir(join(at.blog, slug, 'ai', 'history'))).length, 1, 'kept once');
});

test('a change being made by a program still running is let be, however slow it is', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	const slow = program(at, `
		articles.renamed = () => new Promise((done) => { console.log('half'); setTimeout(done, 1500); });
		await articles.rename('method', 'methods');`);
	await new Promise((done) => slow.child.stdout.once('data', done));
	const other = new ArticleRepository(at.blog);
	await other.finishInterrupted();
	assert.match(await at.text('home'), /\/blog\/method\//u);
	assert.equal((await readdir(at.papers)).filter((name) => name.endsWith('.jsonl')).length, 1);
	assert.equal((await slow.ended).exit, 0);
	assert.match(await at.text('home'), /\/blog\/methods\//u);
	await nothingLeft(at);
});

test('a paper half written, spoiled, or of a newer RetainNote', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	const rename = (ops) => ops.renamePage({ slug: 'method', to: 'methods' });
	const paperOf = async () => join(at.papers, (await readdir(at.papers)).find((name) => name.endsWith('.jsonl')));

	await t.test('its last note cut off: the notes before it count, and what is noted after', async () => {
		assert.ok(await cutAfter(at, rename, 1));
		const paper = await paperOf();
		await writeFile(paper, `${await readFile(paper, 'utf8')}{"at":2,"ne`);
		await at.ops().listPages();
		assert.match(await at.text('other'), /\/blog\/methods\//u);
		await nothingLeft(at);
	});
	for (const [what, spoil] of [
		['half of it', (text) => text.slice(0, text.length / 2)],
		['nothing in it', () => ''],
		['a letter of it another', (text) => text.replace('先算', '后算').replace('回 ', '去 ')],
	]) {
		await t.test(`${what}: no page touched, put aside, the author told`, async () => {
			assert.ok(await cutAfter(at, rename, 0));
			const paper = await paperOf();
			const text = await readFile(paper, 'utf8');
			assert.notEqual(spoil(text), text);
			await writeFile(paper, spoil(text));
			// Another one, whole, is still done.
			const before = await state(at);
			await at.ops().listPages();
			assert.deepEqual(await state(at), before);
			assert.ok((await readdir(at.papers)).some((name) => name.endsWith('.broken')));
			const told = [];
			await new ArticleRepository(at.blog).tellInterrupted((notice) => told.push(notice));
			assert.match(told[0].body, /\.broken/u);
			// And the pages can be changed as ever.
			await rename(at.ops());
			assert.match(await at.text('home'), /\/blog\/methods\//u);
		});
	}
	await t.test('a newer one’s is left to it', async () => {
		assert.ok(await cutAfter(at, rename, 0));
		const paper = await paperOf();
		await writeFile(paper, (await readFile(paper, 'utf8')).replace('"version":1', '"version":2'));
		const before = await state(at);
		await at.ops().listPages();
		assert.deepEqual(await state(at), before);
		await access(paper);
	});
});

test('several pages changed as one (changeTogether): all, or none; asked again of a page an editor writes meanwhile', async (t) => {
	const at = await notes(t);
	const articles = new ArticleRepository(at.blog);
	const block = '先算一遍。';
	const move = (extra = {}) => articles.changeTogether(['method', 'other'], (pages) => {
		if (!pages.source('method').includes(block)) throw new Error('no such block');
		pages.change('other', (source) => `${source}\n${block}\n`, { keep: true });
		pages.change('method', (source) => source.replace(`${block}\n\n`, ''), { keep: true, needs: ['other'], ...extra });
		return 'moved';
	});
	// An editor writes the page right before it is replaced.
	articles.keep = async (slug, source) => {
		if (slug === 'method' && !source.includes('编辑器')) await writeFile(join(at.blog, slug, 'index.md'), `${source}\n编辑器写的。\n`);
	};
	assert.equal(await move(), 'moved');
	assert.match(await at.text('other'), /先算一遍。/u);
	assert.doesNotMatch(await at.text('method'), /先算一遍。/u);
	assert.match(await at.text('method'), /编辑器写的。/u);
	const before = await state(at);
	await assert.rejects(move(), /no such block/u);
	assert.deepEqual(await state(at), before);
	await nothingLeft(at);
	await assert.rejects(articles.changeTogether(['other', 'missing'], (pages) => pages.change('missing', (source) => source)), { name: 'ArticleNotFoundError' });
});

test('links follow a title that was being typed when the program ended', { timeout: 60_000 }, async (t) => {
	const at = await notes(t);
	const typed = program(at, `
		articles.retitleAfter = 60_000;
		for (const title of ['计', '计算', '计算方法']) await articles.save('method', (source) => source.replace(/^title: .*$/mu, 'title: ' + title));
		console.log('typed'); setInterval(() => {}, 1000);`);
	await new Promise((done) => typed.child.stdout.once('data', done));
	// Still being typed: left to that program.
	await at.ops().listPages();
	assert.match(await at.text('other'), /\[方法\]/u);
	typed.child.kill('SIGKILL');
	await typed.ended;
	await at.ops().listPages();
	assert.match(await at.text('other'), /\[计算方法\]\(\/blog\/method\/\)/u);
	await nothingLeft(at);
});

test('the papers are never a page, nor in git, nor something the watcher tells of', async (t) => {
	const at = await notes(t);
	const seen = new Set();
	const watcher = new BlogWatcher(at.blog, { delay: 10 });
	assert.ok(await cutAfter(at, (ops) => ops.renamePage({ slug: 'method', to: 'methods' }), 0));
	t.after(watcher.subscribe((changes) => { for (const { slug } of changes) seen.add(slug); }));
	assert.deepEqual((await new ArticleRepository(at.blog).list()).map(({ slug }) => slug).sort(), Object.keys(PAGES).sort());
	const git = (...args) => promisify(execFile)('git', args, { cwd: at.root }).then(({ stdout }) => stdout);
	await git('init', '--quiet');
	assert.doesNotMatch(await git('status', '--porcelain', '--untracked-files=all'), /retainnote-ops/u);
	assert.deepEqual(Object.keys((await new ArticleGit(at.blog).status()).changed).sort(), Object.keys(PAGES).sort());
	await at.ops().listPages();
	await new Promise((done) => setTimeout(done, 200));
	assert.deepEqual([...seen].filter((slug) => !(slug in PAGES) && slug !== 'methods'), []);
	assert.ok(seen.has('home'));
});
