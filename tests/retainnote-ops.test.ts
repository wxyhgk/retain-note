import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { markdownSection } from '../src/retainnote/ops/markdown-section.mjs';
import { withLinkAt } from '@blog/document/page-links.ts';
import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';
import { RetainNoteApi } from '../src/retainnote/server/api.mjs';
import { ArticleRepository } from '../src/retainnote/server/articles/article-repository.mjs';
import { CapabilityRegistry } from '../src/retainnote/server/capabilities/registry.mjs';
import { createPagesCapability } from '../src/retainnote/server/capabilities/pages.mjs';
import { controlTreeRoutes } from '../src/retainnote/server/routes/control-tree.mjs';
import { ToReview } from '../src/retainnote/server/articles/to-review.mjs';
import { chatsRootOf } from '../src/articles/bundle-paths.mjs';

// The pages' operations for an AI: the core (retainnote-ops.mjs), the command line (bin/retainnote.mjs) and the
// MCP server (bin/retainnote-mcp.mjs), on a blog of their own.

const root = fileURLToPath(new URL('..', import.meta.url));

type Ops = ReturnType<typeof createRetainNoteOps>;
/** What read_page gives, whichever way it is asked (whole, a part, the outline, a section). */
type PageRead = { source: string; length: number; from: number; next?: number; nextHeading?: string | null; outline: Array<{ depth: number; title: string }> };
const readPage = (ops: Ops, args: Parameters<Ops['readPage']>[0]) => ops.readPage(args) as Promise<unknown> as Promise<PageRead>;

function temporaryBlog(t: { after: (fn: () => void) => void }): string {
	const blog = mkdtempSync(join(tmpdir(), 'retainnote-ops-'));
	// Notes of their own too (apps/, settings…): never the author's, which this folder's .retainnote-local.json may name.
	const notes = mkdtempSync(join(tmpdir(), 'retainnote-ops-notes-'));
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = notes;
	t.after(() => {
		rmSync(blog, { recursive: true, force: true });
		rmSync(notes, { recursive: true, force: true });
		delete process.env.RETAINNOTE_BLOG_DIR;
		delete process.env.RETAINNOTE_NOTES_DIR;
	});
	return blog;
}

test('a heading’s section in Markdown runs to the next heading as high or higher, at the top level', () => {
	const body = '前言。\n\n## 方法\n\n甲。\n\n### 细节\n\n乙。\n\n- ## 列表里的\n\n## 结果\n\n丙。\n';
	const section = markdownSection(body, '方法')!;
	assert.equal(body.slice(section.from, section.to), '## 方法\n\n甲。\n\n### 细节\n\n乙。\n\n- ## 列表里的\n\n');
	assert.equal(section.text, '甲。\n\n### 细节\n\n乙。\n\n- ## 列表里的');
	assert.equal(markdownSection(body, '列表里的'), null);
	// A line in a formula is no heading.
	const formula = '## 推导\n\n$$\n# 不是标题\n$$\n\n## 下一节\n';
	assert.equal(markdownSection(formula, '推导')!.text, '$$\n# 不是标题\n$$');
	assert.equal(markdownSection(formula, '不是标题'), null);
});

test('pages made, moved, split, merged, published, deleted and brought back through the operations', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const project = await ops.createPage({ title: '项目', body: '前言。\n\n## 计算方法\n\n先算一遍。\n\n## 结果\n\n结果。' });
	assert.match(project.slug, /^note-\d{8}-\d{6}$/u);
	const notes = await ops.createPage({ title: '杂记', parent: project.slug });
	assert.deepEqual((await ops.pageTree()).map((page) => [page.title, page.children?.map((child) => child.title)]), [['项目', ['杂记']]]);

	const split = await ops.splitPage({ slug: project.slug, heading: '计算方法' });
	const projectSource = (await readPage(ops, { slug: project.slug })).source;
	assert.match(projectSource, new RegExp(`\\[计算方法\\]\\(/blog/${split.slug}/\\)\\n\\n## 结果`, 'u'));
	assert.match((await readPage(ops, { slug: split.slug })).source, /先算一遍。\n$/u);
	// Kept before each change: the link to 杂记 put in it, then the section split off.
	assert.equal((await ops.listHistory({ slug: project.slug })).length, 2, 'the text before kept');

	await ops.movePage({ slug: split.slug, parent: project.slug, before: notes.slug });
	assert.deepEqual((await ops.pageTree())[0].children?.map((child) => child.title), ['计算方法', '杂记']);

	await ops.updatePage({ slug: split.slug, title: 'Computational Methods', description: '怎么算的' });
	const published = await ops.publishPage({ slug: split.slug });
	assert.equal(published.slug, 'computational-methods');
	// The link to it in the page above follows it: its new address, and its new title (its words were its title).
	assert.match((await readPage(ops, { slug: project.slug })).source, /\[Computational Methods\]\(\/blog\/computational-methods\/\)/u);

	await ops.mergePage({ slug: 'computational-methods' });
	assert.match((await readPage(ops, { slug: project.slug })).source, /## Computational Methods\n\n先算一遍。/u);

	const { trashed } = await ops.deletePage({ slug: project.slug });
	assert.equal(trashed.length, 2, 'with the page under it');
	assert.equal((await ops.listPages()).length, 0);
	for (const entry of [...trashed].reverse()) await ops.restorePage({ trashed: entry });
	assert.equal((await ops.listPages()).length, 2);
	assert.ok(readFileSync(join(blog, project.slug, 'index.md'), 'utf8'));
});

test('notes API returns a stable URI across rename, supports query-bound cursors, and updates by URI', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const made = await ops.createNote({ title: 'Stable note', body: 'mcp cursor needle alpha' });
	assert.match(made.uri, /^note:\/\/[0-9a-f-]{36}$/u);
	const originalUri = made.uri;
	await ops.renamePage({ slug: made.slug, to: 'stable-renamed-note' });
	const afterRename = await ops.getNote({ uri: originalUri });
	assert.equal(afterRename.uri, originalUri);
	assert.equal(afterRename.body.trim(), 'mcp cursor needle alpha');
	const updated = await ops.updateNote({ uri: originalUri, body: 'mcp cursor needle beta' });
	assert.equal(updated.uri, originalUri);
	assert.equal((await ops.getNote({ uri: originalUri })).body.trim(), 'mcp cursor needle beta');

	await Promise.all(['first', 'second', 'third'].map((word) => ops.createNote({ title: `Page ${word}`, body: `mcp page cursor token ${word}` })));
	const first = await ops.searchNotes({ query: 'mcp page cursor token', limit: 1 });
	assert.equal(first.results.length, 1);
	assert.ok(first.nextCursor);
	const second = await ops.searchNotes({ query: 'mcp page cursor token', limit: 1, cursor: first.nextCursor! });
	assert.equal(second.results.length, 1);
	assert.notEqual(second.results[0].uri, first.results[0].uri);
	await assert.rejects(ops.searchNotes({ query: 'different query', limit: 1, cursor: first.nextCursor! }), /游标无效/u);
});

test('page_tree distinguishes draft titles, sorts siblings and can return a compact selection', async (t) => {
	const { mkdirSync, utimesSync, writeFileSync } = await import('node:fs');
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root, site: 'https://blog.example' });
	const fixture = (slug: string, attributes: string, modified: number, body = '') => {
		const directory = join(blog, slug);
		mkdirSync(directory);
		const path = join(directory, 'index.md');
		const source = `---\ndraft: true\npubDate: 2026-10-31\n${attributes}\n---\n\n${body}\n`;
		writeFileSync(path, source);
		utimesSync(path, modified, modified);
		return source;
	};
	fixture('physics', 'title: Physics\norder: 1', 100, '[Chemistry](/blog/chemistry/) and [again](/blog/chemistry/#more)');
	fixture('chemistry', 'title: Chemistry\norder: 2', 200, '[Self](/blog/chemistry/)');
	fixture('physics-guide', 'title: Guide\nparent: physics', 150, '[Chemistry](https://blog.example/blog/chemistry/)');
	fixture('chemistry-guide', 'title: Guide\nparent: chemistry', 180);
	const untitled = fixture('lab-db', "title: ''\ntype: database\nparent: chemistry", 190);
	fixture('legacy-db', 'title: 无标题\ntype: database\nparent: chemistry', 170);

	const [physics, chemistry] = await ops.pageTree();
	assert.deepEqual([physics.slug, chemistry.slug], ['physics', 'chemistry']);
	assert.equal(physics.modified, 100_000);
	assert.equal(physics.childCount, 1);
	assert.equal(chemistry.childCount, 3);
	assert.equal(physics.referenceCount, undefined);
	assert.ok(physics.children && chemistry.children);
	const guide = physics.children[0];
	assert.equal(guide.title, 'Guide');
	assert.equal(guide.displayTitle, 'Guide（Physics / physics-guide）');
	assert.equal(guide.parent, 'physics');
	assert.equal(guide.parentTitle, 'Physics');
	assert.deepEqual(guide.children, []);
	assert.equal(guide.address, '/blog/physics-guide/');
	const db = chemistry.children.find((child) => child.slug === 'lab-db');
	assert.ok(db);
	assert.equal(db.displayTitle, '数据库 2026-10-31（Chemistry / lab-db）');
	assert.equal(chemistry.children.find((child) => child.slug === 'legacy-db')?.displayTitle, '数据库 2026-10-31（Chemistry / legacy-db）');
	assert.equal(readFileSync(join(blog, 'lab-db', 'index.md'), 'utf8'), untitled);

	const recent = await ops.pageTree({ sort: 'modified', references: true, depth: 2 });
	assert.deepEqual(recent.map((page) => page.slug), ['chemistry', 'physics']);
	assert.deepEqual(recent[0].children?.map((page) => page.slug), ['lab-db', 'chemistry-guide', 'legacy-db']);
	assert.deepEqual(recent.map((page) => page.referenceCount), [2, 0]);

	const mostReferenced = await ops.pageTree({ sort: 'references', depth: 1, compact: true });
	assert.deepEqual(mostReferenced.map((page) => [page.slug, page.referenceCount]), [['chemistry', 2], ['physics', 0]]);
	assert.equal(mostReferenced[0].childCount, 3);
	assert.ok(!Object.hasOwn(mostReferenced[0], 'children'));
	assert.ok(!Object.hasOwn(mostReferenced[0], 'address'));
	await assert.rejects(ops.pageTree({ depth: 0 }), { code: 'INVALID_ARGUMENTS' });
	await assert.rejects(ops.pageTree({ sort: 'alphabetical' }), { code: 'INVALID_ARGUMENTS' });

	const stdout = execFileSync(process.execPath, [join(root, 'bin/retainnote.mjs'), 'page-tree', '--sort', 'modified', '--depth', '1', '--compact', 'true'], { env: process.env, encoding: 'utf8' });
	const cli: typeof mostReferenced = JSON.parse(stdout);
	assert.deepEqual(cli.map((page) => page.slug), ['chemistry', 'physics']);
	assert.ok(!Object.hasOwn(cli[0], 'children'));
});

test('a long page read in parts, by its outline, or a section; pages listed by what they are; a check that says it passed', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const paragraph = `${'很长的一段。'.repeat(500)}\n\n`;
	const body = ['## 一、引言', paragraph.repeat(8), '## 二、方法', paragraph.repeat(8), '### 细节', '一小节。', '## 三、结果', '完。'].join('\n\n');
	const long = await ops.createPage({ title: '长文', body });
	const short = await ops.createPage({ title: '短文', body: '短。', parent: long.slug });

	// A short one, whole, as before.
	const whole = await readPage(ops, { slug: short.slug });
	assert.match(whole.source, /短。/u);
	assert.equal(whole.next, undefined);
	// A long one: a part, where the next begins, the heading after it.
	const first = await readPage(ops, { slug: long.slug });
	assert.ok(first.source.length <= 40_000 && first.length > 40_000);
	assert.ok(first.source.endsWith('\n'), 'cut at a line’s end');
	assert.equal(typeof first.next, 'number');
	assert.equal(first.nextHeading, '细节');
	const second = await readPage(ops, { slug: long.slug, offset: first.next });
	assert.equal(second.from, first.next);
	// Its outline; a section.
	const { outline } = await readPage(ops, { slug: long.slug, outline: true });
	assert.deepEqual(outline.map((entry: { depth: number; title: string }) => `${entry.depth} ${entry.title}`), ['2 一、引言', '2 二、方法', '3 细节', '2 三、结果']);
	const section = await readPage(ops, { slug: long.slug, heading: '三、结果' });
	assert.match(section.source, /^## 三、结果\n\n完。/u);
	assert.equal(section.nextHeading, null);
	await assert.rejects(readPage(ops, { slug: long.slug, heading: '没有这节' }), /没有标题「没有这节」/u);

	// Listed by where they are, and whether drafts.
	assert.deepEqual((await ops.listPages({ parent: long.slug })).map((page) => page.slug), [short.slug]);
	assert.deepEqual((await ops.listPages({ parent: '' })).map((page) => page.slug), [long.slug]);
	assert.equal((await ops.listPages({ draft: false })).length, 0);

	// A check that found nothing says it passed.
	const checked = await ops.checkPage({ slug: short.slug });
	assert.equal(checked.ok, true);
	assert.deepEqual(checked.issues, []);
	// One page's git state (the blog here is in no repository).
	assert.deepEqual(Object.keys(await ops.gitStatus({ slug: short.slug })).sort(), ['available', 'slug', 'state']);
});

test('the command line: one operation per command, JSON out, its mistakes said on stderr', async (t) => {
	temporaryBlog(t);
	// Each command a node of its own (most of a second each): those that wait for nothing run side by side.
	const retainnote = (...args: string[]) =>
		new Promise<string>((resolve, reject) => {
			const child = execFile(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { env: process.env, encoding: 'utf8' }, (error, stdout, stderr) =>
				error ? reject(Object.assign(error, { stderr })) : resolve(stdout),
			);
			// Nothing given in (`--body -` reads an empty body), as execFileSync gave.
			child.stdin?.end();
		});
	// On Windows the CLI escapes non-ASCII in its JSON, so match the parsed words too.
	const said = (pattern: RegExp) => (error: { stderr: string }) => {
		let text = error.stderr;
		try {
			const parsed = JSON.parse(text.trim());
			text += `${parsed.error ?? ''} ${parsed.code ?? ''} ${parsed.hint ?? ''}`;
		} catch {}
		return pattern.test(text);
	};
	const [help, moveHelp, made] = await Promise.all([
		retainnote('help'),
		retainnote('help', 'move-page'),
		retainnote('create-page', '--title', '新页', '--body', '-').then(JSON.parse),
		assert.rejects(retainnote('read-page'), said(/需要 --slug/u)),
	]);
	assert.match(help, /create-page/u);
	assert.match(moveHelp, /--before/u);
	assert.match(made.slug, /^note-/u);
	const createWithKey = () => retainnote('create-page', '--title', '可重试页面', '--body', '相同请求', '--idempotency-key', 'retry-create-page').then(JSON.parse);
	const [firstRetry, secondRetry] = await Promise.all([createWithKey(), createWithKey()]);
	assert.equal(firstRetry.slug, secondRetry.slug);
	// The executable provided on the terminal PATH (the .cmd shim on Windows, which
	// execFile may only launch through cmd.exe).
	const named = (...args: string[]) =>
		new Promise<string>((resolve, reject) => {
			const windows = process.platform === 'win32';
			execFile(windows ? 'cmd.exe' : join(root, 'bin', 'retainnote'), windows ? ['/c', join(root, 'bin', 'retainnote.cmd'), ...args] : args, { env: process.env, encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
		});
	await Promise.all([
		named('help').then((said) => assert.match(said, /^retainnote <命令>/u)),
		named('list-pages').then((listed) => assert.ok(JSON.parse(listed).some((page: { title: string }) => page.title === '新页'))),
		named('list-pages', '--limit', '1', '--fields', 'slug,title').then((listed) => {
			const pages = JSON.parse(listed);
			assert.equal(pages.length, 1);
			assert.deepEqual(Object.keys(pages[0]), ['slug', 'title']);
		}),
		named('page-tree', '--help').then((said) => assert.match(said, /页面树/u)),
		named('--version').then((said) => assert.match(said.trim(), /^\d+\.\d+\.\d+/u)),
		named('commands', '--json').then((said) => assert.ok(JSON.parse(said).some((entry: { name: string }) => entry.name === 'create-page'))),
		retainnote('list-pages').then((listed) => assert.ok(JSON.parse(listed).some((page: { title: string }) => page.title === '新页'))),
		retainnote('list-pages').then((listed) => assert.equal(JSON.parse(listed).filter((page: { title: string }) => page.title === '可重试页面').length, 1)),
		assert.rejects(retainnote('list-pages', '--limit', '0'), said(/INVALID_ARGUMENTS/u)),
		assert.rejects(retainnote('list-pages', '--fields', 'unknown'), said(/INVALID_ARGUMENTS/u)),
		assert.rejects(retainnote('create-page', '--title', '拒绝布尔值', '--link', 'maybe'), said(/INVALID_BOOLEAN/u)),
		assert.rejects(retainnote('page-tree', '--unknown'), said(/UNKNOWN_FLAG/u)),
		retainnote('tell-author', '不会真的发送').then((output) => {
			const result = JSON.parse(output);
			assert.equal(result.dryRun, true);
			assert.match(result.message, /没有发送/u);
		}),
		assert.rejects(retainnote('move-page', '--slug', made.slug, '--parent', 'nowhere'), said(/上级页面不存在/u)),
	]);
	// A symlinked bin/retainnote (POSIX install): Windows has no equivalent to run, its
	// entry points are the .cmd/.ps1 shims exercised above.
	if (process.platform !== 'win32') {
		const linked = mkdtempSync(join(tmpdir(), 'retainnote-bin-link-'));
		t.after(() => rmSync(linked, { recursive: true, force: true }));
		const link = join(linked, 'retainnote');
		symlinkSync(join(root, 'bin/retainnote'), link);
		await new Promise<void>((resolve, reject) => execFile(link, ['--version'], { env: process.env, encoding: 'utf8' }, (error, stdout) => error ? reject(error) : (assert.match(stdout.trim(), /^\d+\.\d+\.\d+/u), resolve())));
	}
});

test('the command line: a list (tags) by commas, the flag again, or JSON; how, in its help; notes not found, said so', async (t) => {
	temporaryBlog(t);
	const run = (args: string[], env: NodeJS.ProcessEnv = process.env) =>
		new Promise<string>((resolve, reject) => {
			const child = execFile(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { env, encoding: 'utf8' }, (error, stdout, stderr) =>
				error ? reject(Object.assign(error, { stderr })) : resolve(stdout),
			);
			child.stdin?.end();
		});
	const tagsOf = async (...flags: string[]) => {
		const made = JSON.parse(await run(['create-page', '--title', `标签 ${flags.join(' ')}`, ...flags]));
		const listed = JSON.parse(await run(['list-pages', '--fields', 'slug,tags']));
		return listed.find((page: { slug: string }) => page.slug === made.slug).tags;
	};
	// One after another: pages made in the same instant would be given the same folder.
	const commas = await tagsOf('--tags', '量子化学,基组，计算');
	const again = await tagsOf('--tags', '量子化学', '--tags', '基组');
	const json = await tagsOf('--tags', '["量子化学", "基组"]');
	const spaced = await tagsOf('--tags', 'machine learning');
	assert.deepEqual(commas, ['量子化学', '基组', '计算']);
	assert.deepEqual(again, ['量子化学', '基组']);
	assert.deepEqual(json, ['量子化学', '基组']);
	assert.deepEqual(spaced, ['machine learning']);
	const wrong = (error: { stderr: string }) => JSON.parse(error.stderr).code === 'INVALID_LIST';
	await assert.rejects(run(['create-page', '--title', 'x', '--tags', '["量子化学",']), wrong);
	await assert.rejects(run(['create-page', '--title', 'x', '--tags', '[1, 2]']), wrong);
	assert.match(await run(['help', 'create-page']), /--tags 量子化学,基组.*--tags 量子化学 --tags 基组.*--tags '\["量子化学","基组"\]'/u);

	// A copy of the code whose notes are not there (no .retainnote-local.json): said so, and how to set it.
	const empty = mkdtempSync(join(tmpdir(), 'retainnote-no-notes-'));
	t.after(() => rmSync(empty, { recursive: true, force: true }));
	const { RETAINNOTE_BLOG_DIR: _blog, ...env } = process.env;
	await assert.rejects(run(['create-page', '--title', 'x'], { ...env, RETAINNOTE_NOTES_DIR: empty }), (error: { stderr: string }) => {
		const said = JSON.parse(error.stderr);
		assert.equal(said.code, 'NOTES_NOT_FOUND');
		assert.match(said.error, /找不到笔记：.*blog 不存在.*RETAINNOTE_NOTES_DIR/u);
		assert.match(said.hint, /\.retainnote-local\.json/u);
		return true;
	});
});

test('[CLIENT-01] MCP uses the live registry for discovery, reads and write denials', async (t) => {
	const blog = temporaryBlog(t);
	const registry = new CapabilityRegistry();
	const api = new RetainNoteApi();
	controlTreeRoutes(api, registry);
	const host = createServer((request, response) => void api.handle(request, response));
	await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve));
	t.after(() => host.close());
	let value = 'light';
	registry.register({
		id: 'fixture', version: 1,
		nodes: { '/fixture/theme': { read: 'read', write: 'write', schema: { type: 'string' }, select: (value: string) => value, input: (value: string) => ({ value }) } },
		operations: {
			read: { access: 'read', description: 'Read theme', inputSchema: { type: 'object' }, execute: () => value },
			write: { access: 'write', permission: 'allow', description: 'Write theme', inputSchema: { type: 'object' }, execute: (args: { value: string }) => { value = args.value; } },
		},
	});
	const server = spawn(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], { env: {
		...process.env, RETAINNOTE_URL: 'http://127.0.0.1:' + (host.address() as AddressInfo).port,
	} });
	t.after(() => server.kill());
	let stderr = '';
	server.stderr.on('data', (chunk) => { stderr += chunk; });
	const answers: Array<{ id: number; result?: any; error?: any }> = [];
	let buffer = '';
	server.stdout.on('data', (chunk) => {
		buffer += chunk;
		for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
			answers.push(JSON.parse(buffer.slice(0, at)));
			buffer = buffer.slice(at + 1);
		}
	});
	const ask = async (id: number, method: string, params?: unknown) => {
		server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
		const deadline = Date.now() + 20_000;
		while (Date.now() < deadline) {
			const answer = answers.find((entry) => entry.id === id);
			if (answer) return answer;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		throw new Error(`no answer to ${method}`);
	};
	const init = await ask(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
	assert.equal(init.result.protocolVersion, '2025-06-18');
	assert.equal(init.result.serverInfo.name, 'retainnote');
	assert.equal(typeof init.result.serverInfo.version, 'string');
	assert.ok(init.result.capabilities.resources);
	server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
	const tools = (await ask(2, 'tools/list')).result.tools;
	const create = tools.find((tool: { name: string }) => tool.name === 'create_page');
	assert.ok(create.inputSchema.oneOf.some((entry: { required?: string[] }) => entry.required?.includes('title')));
	assert.ok(create.inputSchema.oneOf.some((entry: { required?: string[] }) => entry.required?.includes('template')));
	assert.ok(create.inputSchema.properties.template);
	assert.ok(create.inputSchema.properties.order);
	assert.ok(create.inputSchema.properties.heroImage);
	assert.ok(tools.some((tool: { name: string }) => tool.name === 'list_templates'));
	const notesCreate = tools.find((tool: { name: string }) => tool.name === 'notes.create');
	assert.deepEqual(notesCreate.inputSchema.required, ['title', 'idempotencyKey']);
	assert.deepEqual(notesCreate.outputSchema.required, ['uri', 'id', 'slug', 'title', 'body', 'properties', 'problems']);
	assert.equal(tools.find((tool: { name: string }) => tool.name === 'notes.update').inputSchema.properties.idempotencyKey.type, 'string');
	const made = (await ask(3, 'tools/call', { name: 'create_page', arguments: { title: '从 MCP 建的', body: '甲：旧\n乙：旧' } })).result;
	assert.equal(made.isError, false);
	assert.match(made.structuredContent.slug, /^note-/u);
	const edited = (await ask(40, 'tools/call', { name: 'edit_page', arguments: {
		slug: made.structuredContent.slug, edits: [{ old: '甲：旧', new: '甲：新' }, { old: '乙：旧', new: '乙：新' }],
	} })).result;
	assert.equal(edited.isError, false);
	assert.equal(edited.structuredContent.changed, 2);
	const wrong = (await ask(4, 'tools/call', { name: 'read_page', arguments: {} })).result;
	assert.equal(wrong.isError, true);
	assert.equal((await ask(5, 'no/such')).error.code, -32601);
	const control = (id: number, name: string, args: object) => ask(id, 'tools/call', { name: 'control_' + name, arguments: args });
	const listed = await control(6, 'list', { path: '/fixture' });
	assert.deepEqual(listed.result.structuredContent.items, registry.listControls('/fixture', { readOnly: true }));
	for (const [id, method, input] of [[61, 'read', { path: '/fixture' }], [62, 'invoke', { id: '/fixture', args: {} }]] as const) {
		const directory = (await control(id, method, input)).result;
		assert.equal(directory.isError, true);
		assert.equal(directory.structuredContent.error.code, 'control-directory');
		assert.match(directory.structuredContent.error.message, /control_list/u);
	}
	const read = await control(7, 'read', { path: '/fixture/theme' });
	assert.equal(JSON.parse(read.result.content[0].text), await registry.readControl('/fixture/theme'));
	const write = await control(8, 'write', { path: '/fixture/theme', value: 'dark', desktop: true });
	assert.equal(write.result.isError, true);
	assert.equal(value, 'light');
	assert.equal(registry.auditLog().at(-1)?.outcome, 'denied');
	registry.setEnabled('fixture', false);
	assert.deepEqual((await control(9, 'list', { path: '/' })).result.structuredContent.items, []);
	assert.equal((await control(10, 'invoke', { id: 'fixture.read', args: {} })).result.isError, true);
	const noteArgs = { title: 'MCP Notes API', body: 'mcp smoke search token BODY_SECRET_MARKER', idempotencyKey: 'notes-create-1' };
	const noteMade = (await ask(11, 'tools/call', { name: 'notes.create', arguments: noteArgs })).result;
	assert.equal(noteMade.isError, false);
	assert.match(noteMade.structuredContent.uri, /^note:\/\/[0-9a-f-]{36}$/u);
	const repeated = (await ask(12, 'tools/call', { name: 'notes.create', arguments: noteArgs })).result;
	assert.deepEqual(repeated.structuredContent, noteMade.structuredContent);
	const noteTwo = (await ask(13, 'tools/call', { name: 'notes.create', arguments: { title: 'MCP Notes API 2', body: 'mcp smoke search token second', idempotencyKey: 'notes-create-2' } })).result;
	const search = (await ask(14, 'tools/call', { name: 'notes.search', arguments: { query: 'mcp smoke search token', limit: 1 } })).result;
	assert.equal(search.isError, false);
	assert.equal(search.structuredContent.results[0].uri, noteMade.structuredContent.uri);
	assert.equal(typeof search.structuredContent.nextCursor, 'string');
	const nextSearch = (await ask(15, 'tools/call', { name: 'notes.search', arguments: { query: 'mcp smoke search token', limit: 1, cursor: search.structuredContent.nextCursor } })).result;
	assert.equal(nextSearch.structuredContent.results[0].uri, noteTwo.structuredContent.uri);
	const wrongCursor = (await ask(16, 'tools/call', { name: 'notes.search', arguments: { query: 'different words', cursor: search.structuredContent.nextCursor } })).result;
	assert.equal(wrongCursor.isError, true);
	assert.equal(wrongCursor.structuredContent.error.code, 'INVALID_CURSOR');
	const updateArgs = { uri: noteMade.structuredContent.uri, body: 'mcp smoke updated token UPDATE_BODY_SECRET_MARKER', idempotencyKey: 'notes-update-1' };
	const updated = (await ask(17, 'tools/call', { name: 'notes.update', arguments: updateArgs })).result;
	assert.equal(updated.structuredContent.body.trim(), 'mcp smoke updated token UPDATE_BODY_SECRET_MARKER');
	const repeatedUpdate = (await ask(18, 'tools/call', { name: 'notes.update', arguments: updateArgs })).result;
	assert.deepEqual(repeatedUpdate.structuredContent, updated.structuredContent);
	const reusedKey = (await ask(19, 'tools/call', { name: 'notes.create', arguments: { ...noteArgs, title: 'TITLE_SECRET_MARKER' } })).result;
	assert.equal(reusedKey.isError, true);
	assert.equal(reusedKey.structuredContent.error.code, 'IDEMPOTENCY_KEY_REUSED');
	const failedUpdate = (await ask(22, 'tools/call', { name: 'notes.update', arguments: { ...updateArgs, body: 'FAILED_UPDATE_SECRET_MARKER' } })).result;
	assert.equal(failedUpdate.isError, true);
	assert.equal(failedUpdate.structuredContent.error.code, 'IDEMPOTENCY_KEY_REUSED');
	const oversizedKey = 'x'.repeat(10_000);
	const invalidKey = (await ask(23, 'tools/call', { name: 'notes.create', arguments: { title: 'Rejected key', idempotencyKey: oversizedKey } })).result;
	assert.equal(invalidKey.isError, true);
	assert.equal(invalidKey.structuredContent.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
	const resource = await ask(20, 'resources/read', { uri: noteMade.structuredContent.uri });
	assert.match(resource.result.contents[0].text, /mcp smoke updated token UPDATE_BODY_SECRET_MARKER/u);
	const resourceList = await ask(21, 'resources/list');
	assert.ok(resourceList.result.resources.some((entry: { uri: string }) => entry.uri === noteMade.structuredContent.uri));
	const auditText = readFileSync(join(blog, '.retainnote-cache', 'mcp-audit.jsonl'), 'utf8');
	const auditEvents = auditText.trim().split('\n').map((line) => JSON.parse(line));
	assert.ok(auditEvents.some((event: any) => event.operation === 'notes.create' && event.outcome === 'success' && event.requestId === 11));
	assert.ok(auditEvents.some((event: any) => event.operation === 'notes.update' && event.outcome === 'success' && event.requestId === 17));
	assert.ok(auditEvents.some((event: any) => event.operation === 'notes.create' && event.outcome === 'failure' && event.resultCode === 'IDEMPOTENCY_KEY_REUSED' && event.requestId === 19));
	assert.ok(auditEvents.some((event: any) => event.operation === 'notes.update' && event.outcome === 'failure' && event.resultCode === 'IDEMPOTENCY_KEY_REUSED' && event.requestId === 22));
	assert.ok(auditEvents.some((event: any) => event.operation === 'notes.create' && event.outcome === 'failure' && event.resultCode === 'IDEMPOTENCY_KEY_REQUIRED' && event.requestId === 23));
	assert.ok(auditEvents.filter((event: any) => event.idempotencyKeyDigest).every((event: any) => /^[a-f0-9]{64}$/u.test(event.idempotencyKeyDigest)));
	assert.equal(auditEvents.find((event: any) => event.requestId === 23).idempotencyKeyDigest, undefined);
	assert.doesNotMatch(auditText, /BODY_SECRET_MARKER|UPDATE_BODY_SECRET_MARKER|FAILED_UPDATE_SECRET_MARKER|TITLE_SECRET_MARKER|x{201}/u);
	const stderrEvents = stderr.split('\n').filter(Boolean).map((line) => JSON.parse(line));
	assert.equal(stderrEvents.length, 3);
	assert.ok(stderrEvents.every((event) => event.type === 'retainnote.mcp.operation' && event.outcome === 'failure'));
	assert.doesNotMatch(stderr, /BODY_SECRET_MARKER|UPDATE_BODY_SECRET_MARKER|FAILED_UPDATE_SECRET_MARKER|TITLE_SECRET_MARKER|x{201}/u);
});

test('MCP notes-only mode exposes note operations without the broader page tools or control tree', async (t) => {
	temporaryBlog(t);
	const server = spawn(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], { env: { ...process.env, RETAINNOTE_MCP_NOTES_ONLY: '1' } });
	t.after(() => server.kill());
	const answers: Array<{ id: number; result?: any }> = [];
	let buffer = '';
	server.stdout.on('data', (chunk) => {
		buffer += chunk;
		for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
			answers.push(JSON.parse(buffer.slice(0, at)));
			buffer = buffer.slice(at + 1);
		}
	});
	const ask = async (id: number, method: string, params?: unknown) => {
		server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
		const deadline = Date.now() + 20_000;
		while (Date.now() < deadline) {
			const answer = answers.find((entry) => entry.id === id);
			if (answer) return answer;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		throw new Error(`no answer to ${method}`);
	};
	await ask(1, 'initialize', { protocolVersion: '2025-06-18' });
	const tools = (await ask(2, 'tools/list')).result.tools;
	assert.deepEqual(tools.map((tool: { name: string }) => tool.name).sort(), ['notes.create', 'notes.get', 'notes.search', 'notes.update']);
	assert.ok(tools.every((tool: { outputSchema?: object }) => tool.outputSchema));
});

test('panel MCP searches and reads notes but rejects write tools', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const note = await ops.createPage({ title: 'Panel fixture', description: 'fixture description', body: 'Panel search fixture' });
	const requests = [
		{ method: 'initialize', params: { protocolVersion: '2025-06-18' } },
		{ method: 'tools/list' },
		{ method: 'tools/call', params: { name: 'list_pages', arguments: { limit: 1, fields: ['slug', 'description'] } } },
		{ method: 'tools/call', params: { name: 'search_pages', arguments: { query: 'Panel search fixture', limit: 1 } } },
		{ method: 'tools/call', params: { name: 'read_page', arguments: { slug: note.slug } } },
		{ method: 'tools/call', params: { name: 'create_page', arguments: { title: 'Unexpected write' } } },
		{ method: 'resources/list' },
		{ method: 'tools/call', params: { name: 'search_passages', arguments: { query: 'Panel search fixture', limit: 1 } } },
		{ method: 'tools/call', params: { name: 'backlinks', arguments: { slug: note.slug, summary: true } } },
	];
	const output = execFileSync(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], {
		encoding: 'utf8',
		env: { ...process.env, RETAINNOTE_MCP_PANEL_READ_ONLY: '1' },
		input: requests.map((request, id) => JSON.stringify({ jsonrpc: '2.0', id, ...request })).join('\n') + '\n',
		timeout: 5000,
	});
	const replies = new Map<number, { result?: any; error?: any }>(output.trim().split('\n').map((line) => {
		const reply = JSON.parse(line);
		return [reply.id, reply];
	}));
	assert.deepEqual(replies.get(0)?.result.capabilities, { tools: {} });
	assert.ok(replies.get(0)?.result.instructions.includes('retainnote update-page --slug SLUG --body "@body.md"'));
	assert.ok(replies.get(0)?.result.instructions.includes('retainnote edit-page --slug SLUG --edits "@edits.json"'));
	const tools = replies.get(1)?.result.tools;
	assert.deepEqual(tools.map(({ name }: { name: string }) => name).sort(),
		['backlinks', 'block_guide', 'control_invoke', 'control_list', 'control_read', 'list_files', 'list_pages', 'list_pending_review', 'list_templates', 'page_changes', 'page_tree', 'preview_page', 'read_database', 'read_page', 'read_page_file', 'search_files', 'search_pages', 'search_passages']);
	const schema = tools.find(({ name }: { name: string }) => name === 'list_pages').inputSchema;
	assert.equal(schema.properties.limit.minimum, 1);
	assert.ok(schema.properties.fields.items.enum.includes('slug'));
	assert.deepEqual(replies.get(2)?.result.structuredContent.items, [{ slug: note.slug, description: 'fixture description' }]);
	assert.equal(replies.get(3)?.result.structuredContent.items[0].slug, note.slug);
	assert.match(replies.get(4)?.result.structuredContent.source, /Panel search fixture/u);
	assert.equal(replies.get(5)?.error.code, -32602);
	assert.equal(replies.get(6)?.error.code, -32601);
	assert.equal(replies.get(7)?.result.structuredContent.passages[0].slug, note.slug);
	assert.deepEqual(replies.get(8)?.result.structuredContent, {
		slug: note.slug, referringPages: 0, publishedPages: 0, draftPages: 0, mentionCount: 0, backlinks: [],
	});
	assert.equal((await ops.listPages()).length, 1);
});

test('MCP create retry after server restart replays the persisted result', async (t) => {
	temporaryBlog(t);
	const args = { title: 'Restarted MCP', body: 'one note only', idempotencyKey: 'restart-create-key' };
	const run = async (requestId: number) => {
		const server = spawn(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], { env: process.env });
		let buffer = '';
		const answers: Array<{ id: number; result?: any }> = [];
		server.stdout.on('data', (chunk) => {
			buffer += chunk;
			for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
				answers.push(JSON.parse(buffer.slice(0, at)));
				buffer = buffer.slice(at + 1);
			}
		});
		const ask = async (id: number, method: string, params?: unknown) => {
			server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
			const deadline = Date.now() + 20_000;
			while (Date.now() < deadline) {
				const answer = answers.find((entry) => entry.id === id);
				if (answer) return answer;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			throw new Error(`no answer to ${method}`);
		};
		try {
			await ask(1, 'initialize', { protocolVersion: '2025-06-18' });
			return (await ask(requestId, 'tools/call', { name: 'notes.create', arguments: args })).result;
		} finally {
			server.kill();
			await new Promise<void>((resolve) => server.once('exit', () => resolve()));
		}
	};
	const original = await run(2);
	const replayed = await run(3);
	assert.equal(original.isError, false);
	assert.deepEqual(replayed.structuredContent, original.structuredContent);
	assert.equal((await createRetainNoteOps({ root }).listPages()).filter((page) => page.title === 'Restarted MCP').length, 1);
});

test('the author’s apps for an AI: listed from their folders; how one is now, asked of the RetainNote running', async (t) => {
	const project = mkdtempSync(join(tmpdir(), 'retainnote-ops-apps-'));
	const code = mkdtempSync(join(tmpdir(), 'retainnote-ops-code-'));
	temporaryBlog(t);
	// The author's apps in their notes; the RetainNote's own in its code.
	process.env.RETAINNOTE_NOTES_DIR = project;
	t.after(() => {
		rmSync(project, { recursive: true, force: true });
		rmSync(code, { recursive: true, force: true });
		delete process.env.RETAINNOTE_URL;
	});
	const { mkdirSync, writeFileSync } = await import('node:fs');
	mkdirSync(join(project, 'apps', 'mol'), { recursive: true });
	writeFileSync(join(project, 'apps', 'mol', 'app.json'), JSON.stringify({ name: '分子', dev: { command: ['npm', 'run', 'dev'] }, blocks: [{ fence: 'molblock' }] }));
	mkdirSync(join(project, 'apps', 'units'));
	writeFileSync(join(project, 'apps', 'units', 'app.json'), JSON.stringify({ name: '换算' }));
	mkdirSync(join(code, 'apps', 'library'), { recursive: true });
	writeFileSync(join(code, 'apps', 'library', 'app.json'), JSON.stringify({ name: '代码库' }));
	const ops = createRetainNoteOps({ root: code });
	// By name, as the RetainNote lists them.
	assert.deepEqual(await ops.listApps(), [
		{ id: 'library', name: '代码库', description: '', kind: 'page', folder: join(code, 'apps', 'library'), blocks: [] },
		{ id: 'mol', name: '分子', description: '', kind: 'project', folder: join('apps', 'mol'), code: join('apps', 'mol'), blocks: ['molblock'] },
		{ id: 'units', name: '换算', description: '', kind: 'page', folder: join('apps', 'units'), blocks: [] },
	]);

	// The RetainNote's answer (a stand-in here), the last of its output.
	const { createServer } = await import('node:http');
	const retainnote = createServer((request, response) => {
		response.setHeader('content-type', 'application/json');
		if (request.url !== '/api/retainnote/apps/mol/status') return response.writeHead(404).end(JSON.stringify({ error: '没有这个小程序' }));
		response.end(JSON.stringify({ state: 'running', pageOpen: true, port: 5555, error: null, log: Array.from({ length: 100 }, (_, n) => `line ${n}`).join('\n'), errors: [{ when: 'now', message: 'TypeError: x is undefined' }] }));
	});
	await new Promise<void>((resolve) => retainnote.listen(0, '127.0.0.1', resolve));
	t.after(() => retainnote.close());
	process.env.RETAINNOTE_URL = `http://127.0.0.1:${(retainnote.address() as { port: number }).port}`;
	const status = (await ops.appStatus({ id: 'mol' })) as { state: string; pageOpen: boolean; errors: Array<{ message: string }>; log: string };
	assert.equal(status.state, 'running');
	assert.equal(status.pageOpen, true);
	assert.equal(status.errors[0]!.message, 'TypeError: x is undefined');
	assert.equal(status.log.split('\n').length, 60);
	await assert.rejects(ops.appStatus({ id: 'nothing' }), /没有这个小程序/u);
});

test('代码仓库 for an AI: one of this machine found and added, one made, listed as the RetainNote lists them, one taken off', async (t) => {
	const blog = temporaryBlog(t);
	const { mkdirSync, writeFileSync } = await import('node:fs');
	const home = `${blog}-home`;
	t.after(() => {
		rmSync(home, { recursive: true, force: true });
		rmSync(`${blog}-repos`, { recursive: true, force: true });
	});
	const resume = join(home, 'Code', 'resume');
	mkdirSync(join(resume, 'src'), { recursive: true });
	writeFileSync(join(resume, 'README.md'), '# resume\n\n我的简历，LaTeX 写的。\n');
	const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
	execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: resume, env });
	execFileSync('git', ['add', '.'], { cwd: resume, env });
	execFileSync('git', ['commit', '-q', '-m', '简历'], { cwd: resume, env });
	const ops = createRetainNoteOps({ root });

	const { found } = (await ops.addRepo({ found: true })) as { found: Array<{ path: string; name: string }> };
	assert.deepEqual(found.map((each) => each.name), ['resume']);
	await assert.rejects(ops.addRepo({}), /要给出仓库的路径/u);
	await assert.rejects(ops.addRepo({ path: 'relative/project' }), /要给出完整的路径/u);
	await assert.rejects(ops.addRepo({ path: home }), /不是 git 仓库/u);
	const { added } = (await ops.addRepo({ path: join(resume, 'src') })) as { added: { id: string; name: string; description: string } };
	assert.deepEqual({ name: added.name, description: added.description }, { name: 'resume', description: '我的简历，LaTeX 写的。' });

	const { created } = (await ops.createRepo({ name: 'ts-search', description: '找过渡态' })) as { created: { id: string; own: boolean } };
	assert.equal(created.own, true);
	const listed = (await ops.listRepos()) as Array<{ name: string }>;
	assert.deepEqual(listed.map((each) => each.name).sort(), ['resume', 'ts-search']);

	assert.deepEqual(await ops.removeRepo({ id: added.id }), { removed: true });
	await assert.rejects(ops.removeRepo({ id: created.id }), /不在这里删/u);
	assert.deepEqual(((await ops.listRepos()) as Array<{ name: string }>).map((each) => each.name), ['ts-search']);
	// The command line has them too.
	assert.match(execFileSync('node', [join(root, 'bin/retainnote.mjs'), 'help'], { env: { ...process.env, RETAINNOTE_BLOG_DIR: blog } }).toString(), /add-repo/u);
});

test('a database made and its rows changed through the operations: create_database, create_page and update_page with props', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug: project } = await ops.createPage({ title: '项目' });
	// A database of its own, shown at the end of the page it is under.
	const { slug: table, columns } = await ops.createDatabase({ title: '计算记录', parent: project, columns: [{ name: '方法', type: 'select' }, { name: '能量', type: 'number' }, { name: '收敛', type: 'checkbox' }] });
	assert.deepEqual(columns.map((column: { name: string }) => column.name), ['方法', '能量', '收敛']);
	assert.match(readFileSync(join(blog, table, 'index.md'), 'utf8'), /^type: database$/mu);
	assert.ok(readFileSync(join(blog, project, 'index.md'), 'utf8').includes(`\`\`\`database\n{"source":"${table}"}\n\`\`\``));
	assert.equal(((await ops.listPages({ parent: project })) as Array<{ slug: string; type?: string }>).find((page) => page.slug === table)?.type, 'database');
	const made = await ops.createPage({ title: 'H2O', parent: table, description: '计算结果', tags: ['科研'], props: { 方法: 'B3LYP', 能量: -76.41, 收敛: true } });
	const row = made.slug;
	for (const props of [{ 能: -76.4 }, ['B3LYP'], { 备注: null }]) {
		await assert.rejects(ops.createPage({ title: 'x', slug: 'invalid-row', parent: table, props: props as Record<string, unknown> }), /没有列|props 要写成/u);
		assert.equal(existsSync(join(blog, 'invalid-row')), false);
	}
	const projectBefore = readFileSync(join(blog, project, 'index.md'), 'utf8');
	await assert.rejects(ops.updatePage({ slug: project, title: 'wrong', props: { description: 'wrong' } }), /只有数据库的行有 props/u);
	assert.equal(readFileSync(join(blog, project, 'index.md'), 'utf8'), projectBefore);

	const written = () => readFileSync(join(blog, row, 'index.md'), 'utf8');
	assert.doesNotMatch(written(), /^database:/mu);
	assert.match(written(), /^description: "计算结果"$/mu);
	assert.match(written(), /^tags: \["科研"\]$/mu);
	const before = written();
	await assert.rejects(ops.updatePage({ slug: row, title: 'wrong', props: { 能: -76.4 } }), /没有列/u);
	assert.equal(written(), before);
	assert.match(written(), /^props: \{ "方法": "B3LYP", "能量": -76\.41, "收敛": true \}$/mu);
	// Values only for a row: the page above a database.
	await assert.rejects(ops.createPage({ title: 'x', parent: project, props: { 方法: 'PBE0' } }), /只有数据库的行有 props/u);
	// Not shown anywhere: a full-page database, from the command line too.
	const quiet = JSON.parse(execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'create-database', '--title', '文献', '--parent', project, '--show', 'false', '--columns', '[{"name": "年份", "type": "number"}]'], { env: process.env, encoding: 'utf8' }));
	assert.doesNotMatch(readFileSync(join(blog, project, 'index.md'), 'utf8'), new RegExp(quiet.slug, 'u'));
	assert.deepEqual(quiet.columns, [{ name: '年份', type: 'number' }]);
	// Only those given changed; null takes one away; the rest of the page as it was.
	await ops.updatePage({ slug: row, props: { 能量: -76.42, 收敛: null } });
	assert.match(written(), /^props: \{ "方法": "B3LYP", "能量": -76\.42 \}$/mu);
	await ops.updatePage({ slug: row, props: { 方法: null, 能量: null } });
	assert.doesNotMatch(written(), /props:/u);
	await assert.rejects(ops.updatePage({ slug: row, props: ['B3LYP'] as unknown as Record<string, unknown> }), /props 要写成/u);
	// On the command line, as JSON.
	execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'update-page', '--slug', row, '--props', '{"方法": "PBE0"}'], { env: process.env, encoding: 'utf8' });
	assert.match(written(), /^props: \{ "方法": "PBE0" \}$/mu);
});

test('a page’s link put in the page above: at its end, at the end of a heading’s section, after a sentence’s paragraph', () => {
	const body = '\n开头一段。\n\n## 计算方法\n\n用 B3LYP。\n\n### 基组\n\ndef2-SVP。\n\n```md\n## 不是标题\n```\n\n## 结果\n\n能量 -76.4。\n';
	const link = '[基组的选择](/blog/basis/)';
	assert.equal(withLinkAt(body, link), `${body}\n${link}\n`);
	// The section's end: past its subsections and a fenced "##" (no heading), before the next heading of its level.
	assert.equal(withLinkAt(body, link, '## 计算方法'), '\n开头一段。\n\n## 计算方法\n\n用 B3LYP。\n\n### 基组\n\ndef2-SVP。\n\n```md\n## 不是标题\n```\n\n[基组的选择](/blog/basis/)\n\n## 结果\n\n能量 -76.4。\n');
	assert.equal(withLinkAt(body, link, '基组'), '\n开头一段。\n\n## 计算方法\n\n用 B3LYP。\n\n### 基组\n\ndef2-SVP。\n\n```md\n## 不是标题\n```\n\n[基组的选择](/blog/basis/)\n\n## 结果\n\n能量 -76.4。\n');
	// After a sentence: the end of its paragraph.
	assert.equal(withLinkAt(body, link, '用 B3LYP'), '\n开头一段。\n\n## 计算方法\n\n用 B3LYP。\n\n[基组的选择](/blog/basis/)\n\n### 基组\n\ndef2-SVP。\n\n```md\n## 不是标题\n```\n\n## 结果\n\n能量 -76.4。\n');
	assert.throws(() => withLinkAt(body, link, '没有这句'), /没有「没有这句」/u);
	assert.equal(withLinkAt('\n', link), `\n${link}\n`);
});

test('a page made under another is linked from it (where asked); a database’s row is not; edit_page changes a passage of the text only', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const page = (slug: string) => readFileSync(join(blog, slug, 'index.md'), 'utf8');
	const { slug: project } = await ops.createPage({ title: '项目', body: '## 方法\n\n用 B3LYP。\n\n## 结果\n\n能量 -76.4。' });
	const { slug: basis, linked } = await ops.createPage({ title: '基组的选择', parent: project, link_after: '方法' });
	assert.equal(linked, true);
	assert.match(page(project), new RegExp(`用 B3LYP。\\n\\n\\[基组的选择\\]\\(/blog/${basis}/\\)\\n\\n## 结果`, 'u'));
	const { slug: end } = await ops.createPage({ title: '附录', parent: project });
	assert.ok(page(project).trimEnd().endsWith(`[附录](/blog/${end}/)`));
	await ops.createPage({ title: '不链', parent: project, link: false });
	assert.doesNotMatch(page(project), /不链/u);
	// Words not in the page above: nothing made.
	const before = (await ops.listPages({ parent: project })).length;
	await assert.rejects(ops.createPage({ title: 'x', parent: project, link_after: '没有这句' }), /link_after/u);
	assert.equal((await ops.listPages({ parent: project })).length, before);
	const { slug: table } = await ops.createDatabase({ title: '记录', parent: project, show: false });
	await ops.createPage({ title: '一行', parent: table, props: {} });
	assert.doesNotMatch(page(table), /一行/u);

	// A passage changed, once; the properties as they were; what was there kept.
	const properties = page(project).split('---')[1];
	const edited = await ops.editPage({ slug: project, old: '能量 -76.4。', new: '能量 -76.41 Hartree。' });
	assert.equal(edited.changed, 1);
	assert.equal(typeof edited.revision, 'string');
	assert.ok(edited.line > 1);
	assert.match(page(project), /能量 -76\.41 Hartree。/u);
	assert.equal(page(project).split('---')[1], properties);
	assert.ok(((await ops.listHistory({ slug: project })) as unknown[]).length >= 1);
	await assert.rejects(ops.editPage({ slug: project, old: '没有这段', new: 'x' }), /正文里没有这段/u);
	await assert.rejects(ops.editPage({ slug: project, old: '## ', new: '### ' }), /有 2 处/u);
	assert.equal((await ops.editPage({ slug: project, old: '## ', new: '### ', all: true })).changed, 2);
	// Its properties are not its text: not found there.
	await assert.rejects(ops.editPage({ slug: project, old: 'title:', new: 'x' }), /正文里没有这段/u);
	// From the command line, the new text empty: taken away.
	execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'edit-page', '--slug', project, '--old', '用 B3LYP。', '--new', ''], { env: process.env, encoding: 'utf8' });
	assert.doesNotMatch(page(project), /用 B3LYP/u);
});

test('edit_page checks all replacements against the original body and saves the batch as one version', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '方法', body: '甲 乙\n乙 丙' });
	const page = join(blog, slug, 'index.md');
	const original = readFileSync(page, 'utf8');
	const good = { old: '甲', new: '乙' };
	for (const [invalid, error] of [
		[{ old: '不存在', new: '' }, /正文里没有这段/u],
		[{ old: '乙', new: '丁' }, /有 2 处/u],
		[{ old: '甲 乙', new: '' }, /范围重叠/u],
	] as const) {
		await assert.rejects(ops.editPage({ slug, edits: [good, invalid] }), error);
		assert.equal(readFileSync(page, 'utf8'), original);
		assert.deepEqual(await ops.listHistory({ slug }), []);
	}

	const result = await ops.editPage({ slug, edits: [good, { old: '乙', new: '丁', all: true }, { old: ' 丙', new: '' }] });
	assert.equal(result.changed, 4);
	const line = original.slice(0, original.indexOf('甲')).split('\n').length;
	assert.ok('changes' in result);
	assert.deepEqual(result.changes, [
		{ edit: 1, line, count: 1, before: '甲', after: '乙' },
		{ edit: 2, line, count: 2, before: '乙', after: '丁' },
		{ edit: 3, line: line + 1, count: 1, before: ' 丙', after: '' },
	]);
	const history = await ops.listHistory({ slug });
	assert.equal(history.length, 1);
	assert.equal((await ops.readHistory({ slug, name: history[0].name })).source, original);
	assert.equal(readFileSync(page, 'utf8'), original.replace('甲 乙\n乙 丙', '乙 丁\n丁'));
	assert.equal(result.revision, (await new ArticleRepository(blog).read(slug)).revision);

	const stdout = execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'edit-page', '--slug', slug, '--edits', JSON.stringify([
		{ old: '乙 丁', new: '甲 乙' }, { old: '\n丁', new: '\n戊' },
	])], { env: process.env, encoding: 'utf8' });
	assert.equal(JSON.parse(stdout).changed, 2);
	assert.match(readFileSync(page, 'utf8'), /甲 乙\n戊/u);
});

test('update_page reports address, revision and modified, and retrying the same body writes nothing new', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const made = await ops.createPage({ title: '回执', body: '一。' });
	assert.equal(made.address, `/blog/${made.slug}/`);
	assert.equal(typeof made.revision, 'string');
	assert.ok(made.modified > 0);

	const first = await ops.updatePage({ slug: made.slug, body: '二。' });
	assert.equal(first.address, `/blog/${made.slug}/`);
	assert.equal(typeof first.revision, 'string');
	assert.ok(first.modified >= made.modified);
	assert.deepEqual(first.problems, []);
	const historyAfterFirst = (await ops.listHistory({ slug: made.slug })).length;
	assert.ok(historyAfterFirst >= 1);

	const second = await ops.updatePage({ slug: made.slug, body: '二。' });
	assert.equal(second.revision, first.revision);
	assert.equal((await ops.listHistory({ slug: made.slug })).length, historyAfterFirst);
});

test('edit_page on an empty body says to use update_page instead, and pending review is listed', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '空页' });
	await assert.rejects(ops.editPage({ slug, old: '甲', new: '乙' }), /正文是空的.*update_page/su);
	await ops.updatePage({ slug, body: '现在有正文了。' });
	assert.match(readFileSync(join(blog, slug, 'index.md'), 'utf8'), /现在有正文了/u);

	const file = join(chatsRootOf(blog), 'to-review.json');
	const review = new ToReview({ file, blogRoot: blog });
	assert.deepEqual(await ops.listPendingReview({}), { pages: [] });
	await review.touched(slug, { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	assert.deepEqual(((await ops.listPendingReview({})) as { pages: Array<{ slug: string }> }).pages.map((page) => page.slug), [slug]);
	assert.equal(((await ops.listPendingReview({ slug })) as { pending: boolean }).pending, true);
	await review.seen(slug);
	assert.deepEqual(await ops.listPendingReview({ slug }), { slug, pending: false });
});

test('CLI JSON is readable UTF-8 by default and legacy readers can request ASCII', async (t) => {
	temporaryBlog(t);
	const stdout = execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'commands', '--json'], { env: process.env, encoding: 'utf8' });
	assert.ok(JSON.parse(stdout).some((entry: { operation: string }) => entry.operation === 'list_pending_review'));
	if (process.platform === 'win32') {
		assert.match(stdout, /页面/u);
		const ascii = execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'commands', '--json'], { env: { ...process.env, RETAINNOTE_CLI_ASCII: '1' }, encoding: 'utf8', windowsHide: true });
		assert.match(ascii, /^[ -~\r\n\t]*$/u);
		assert.deepEqual(JSON.parse(ascii), JSON.parse(stdout));
		const shim = spawnSync('cmd.exe', ['/c', join(root, 'bin', 'retainnote.cmd'), 'help', 'update-page'], { env: process.env, encoding: 'utf8' });
		assert.equal(shim.status, 0, shim.stderr);
		assert.match(shim.stdout, /retainnote update-page/u);
	}
});

test('update-page refuses empty piped input before replacing a page and accepts UTF-8 files with a BOM', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '管道', body: '原文' });
	const before = await readPage(ops, { slug });
	const update = (body: string, input: string) => spawnSync(process.execPath, [join(root, 'bin/retainnote.mjs'), 'update-page', '--slug', slug, '--body', body], { input, encoding: 'utf8' });
	for (const input of ['', '\uFEFF \r\n']) {
		const empty = update('-', input);
		assert.equal(empty.status, 1);
		assert.equal(JSON.parse(empty.stderr).code, 'EMPTY_STDIN');
	}
	assert.equal((await readPage(ops, { slug })).source, before.source);
	const file = join(blog, '正文.txt');
	writeFileSync(file, '\uFEFF第一行');
	const written = update('@' + file, '');
	assert.equal(written.status, 0, written.stderr);
	assert.match((await readPage(ops, { slug })).source, /\n第一行\n$/u);
});

test('Windows PowerShell forwards UTF-8 article text, JSON edits and both halves of an emoji', { skip: process.platform !== 'win32' }, async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '空白文章' });
	const original = '正文 🧪';
	const edited = '修改 "第一段" 🧪';
	const script = [
		`'${original}' | & $env:TEST_CLI update-page --slug ${slug} --body - | Out-Null`,
		'if ($LASTEXITCODE) { exit $LASTEXITCODE }',
		`& $env:TEST_CLI edit-page --slug ${slug} --edits '${JSON.stringify([{ old: original, new: edited }])}' | Out-Null`,
		'if ($LASTEXITCODE) { exit $LASTEXITCODE }',
		`& $env:TEST_CLI read-page --slug ${slug}`,
		'exit $LASTEXITCODE',
	].join('\n');
	const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
		cwd: blog, env: { ...process.env, RETAINNOTE_NODE: process.execPath, TEST_CLI: join(root, 'bin/retainnote.ps1') }, encoding: 'utf8', windowsHide: true,
	});
	assert.equal(result.status, 0, result.stderr);
	const after = await readPage(ops, { slug });
	assert.ok(after.source.includes(edited));
	assert.match(result.stdout, /修改.*🧪/u);
	assert.equal(JSON.parse(result.stdout).source, after.source);
	const fail = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', join(root, 'bin/retainnote.ps1'), 'semantic-search', '--query', '测试'], {
		cwd: blog, env: { ...process.env, RETAINNOTE_NODE: process.execPath }, encoding: 'utf8', windowsHide: true,
	});
	assert.equal(fail.status, 1);
	assert.equal(fail.stdout, '');
	assert.match(fail.stderr, /向量模型/u);
	assert.doesNotMatch(fail.stderr, /NativeCommandError|retainnote\.ps1|\{"error"/u);
});

test('concurrent control-tree edits to separate passages of the same page both apply', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '并发修改', body: 'XX YY ZZ' });
	const registry = new CapabilityRegistry({ approve: async () => true });
	registry.register(createPagesCapability(new ArticleRepository(blog), ops));
	const edit = (args: object) => registry.invoke('pages.edit_page', { slug, ...args });
	await assert.rejects(edit({}), { code: 'invalid_input' });
	await assert.rejects(edit({ old: 'XX', new: 'X', edits: [{ old: 'YY', new: 'Y' }] }), { code: 'invalid_input' });
	await Promise.all([
		edit({ edits: [{ old: 'XX', new: 'X' }, { old: 'YY', new: 'Y' }] }),
		edit({ old: 'ZZ', new: 'Z' }),
	]);
	assert.match(readFileSync(join(blog, slug, 'index.md'), 'utf8'), /\nX Y Z\n$/u);
});

/** Another program writes the page (`change` of its text) once, right after the operation first reads it, or, if it reads it only in the save, right before that. */
function writtenMeanwhile(t: TestContext, blog: string, slug: string, change: (source: string) => string): void {
	const file = join(blog, slug, 'index.md');
	const { read, save } = ArticleRepository.prototype;
	let written = false;
	const write = (page: string) => {
		if (written || page !== slug) return;
		written = true;
		const source = readFileSync(file, 'utf8');
		const next = change(source);
		assert.notEqual(next, source, 'the other write changes the page');
		writeFileSync(file, next);
	};
	t.mock.method(ArticleRepository.prototype, 'read', async function (this: ArticleRepository, ...args: Parameters<typeof read>) {
		const page = await read.apply(this, args);
		write(args[0]);
		return page;
	});
	t.mock.method(ArticleRepository.prototype, 'save', async function (this: ArticleRepository, ...args: Parameters<typeof save>) {
		write(args[0]);
		return save.apply(this, args);
	});
	t.after(() => assert.ok(written, 'the other write happened'));
}

const SPLIT_BODY = '前言。\n\n## 方法\n\n用 B3LYP。\n\n## 结果\n\n能量 -76.4。';

test('split_page keeps what is written elsewhere in the page meanwhile', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '项目', body: SPLIT_BODY });
	writtenMeanwhile(t, blog, slug, (source) => source.replace('前言。', '前言。\n\n刚写的一段。').replace('能量 -76.4。', '能量 -76.41。'));
	const split = await ops.splitPage({ slug, heading: '方法' });
	assert.deepEqual(split, { slug: split.slug, title: '方法', address: `/blog/${split.slug}/`, parent: slug });
	const { source } = await readPage(ops, { slug });
	assert.ok(source.endsWith(`前言。\n\n刚写的一段。\n\n[方法](/blog/${split.slug}/)\n\n## 结果\n\n能量 -76.41。\n`), source);
	assert.match((await readPage(ops, { slug: split.slug })).source, /用 B3LYP。\n$/u);
});

for (const [what, change] of [
	['changed', (source: string) => source.replace('用 B3LYP。', '用 B3LYP，再加色散校正。')],
	['taken away', (source: string) => source.replace('## 方法\n\n用 B3LYP。\n\n', '')],
] as const) {
	test(`split_page refuses when the section itself is ${what} meanwhile, and leaves no page behind`, async (t) => {
		const blog = temporaryBlog(t);
		const ops = createRetainNoteOps({ root });
		const { slug } = await ops.createPage({ title: '项目', body: SPLIT_BODY });
		const file = join(blog, slug, 'index.md');
		const expected = change(readFileSync(file, 'utf8'));
		writtenMeanwhile(t, blog, slug, change);
		await assert.rejects(ops.splitPage({ slug, heading: '方法' }), { name: 'ArticleConflictError', statusCode: 409, message: /「方法」.*重新读/u });
		assert.equal(readFileSync(file, 'utf8'), expected, 'the other write is there whole');
		assert.deepEqual((await ops.listPages()).map((page) => page.slug), [slug]);
	});
}

test('create_page and create_database link from the page above as it is by then', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: '项目', body: SPLIT_BODY });
	const page = () => readFileSync(join(blog, slug, 'index.md'), 'utf8');
	await t.test('create_page', async (t) => {
		writtenMeanwhile(t, blog, slug, (source) => source.replace('前言。', '前言，改过。'));
		const child = await ops.createPage({ title: '基组', parent: slug, link_after: '方法' });
		assert.ok(page().includes('前言，改过。'));
		assert.ok(page().includes(`用 B3LYP。\n\n[基组](/blog/${child.slug}/)\n\n## 结果`));
	});
	await t.test('create_database', async (t) => {
		writtenMeanwhile(t, blog, slug, (source) => source.replace('能量 -76.4。', '能量 -76.41。'));
		const database = await ops.createDatabase({ title: '记录', parent: slug });
		assert.ok(page().includes('能量 -76.41。'));
		assert.ok(page().includes(database.slug));
	});
	await t.test('create_page, its place gone meanwhile: refused, nothing left', async (t) => {
		const before = (await ops.listPages()).length;
		writtenMeanwhile(t, blog, slug, (source) => source.replace('## 结果', '## 讨论'));
		await assert.rejects(ops.createPage({ title: '附录', parent: slug, link_after: '结果' }), /link_after/u);
		assert.ok(page().includes('## 讨论'));
		assert.equal((await ops.listPages()).length, before);
	});
});

test('publishing refuses a text written after its check; unpublishing keeps it', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ title: 'Methods', slug: 'methods', body: '第一段。' });
	const page = () => readFileSync(join(blog, slug, 'index.md'), 'utf8');
	await t.test('publish_page', async (t) => {
		writtenMeanwhile(t, blog, slug, (source) => source.replace('第一段。', '第一段。\n\n第二段。'));
		await assert.rejects(ops.publishPage({ slug }), { name: 'ArticleConflictError' });
		assert.match(page(), /第二段。/u);
		assert.equal((await ops.listPages())[0].draft, true);
	});
	await t.test('unpublish_page', async (t) => {
		await ops.publishPage({ slug });
		assert.equal((await ops.listPages())[0].draft, false);
		writtenMeanwhile(t, blog, slug, (source) => source.replace('第一段。', '第一段。\n\n第三段。').replace('Methods', 'Methods 2'));
		await ops.unpublishPage({ slug });
		assert.match(page(), /第三段。/u);
		assert.match(page(), /title: .*Methods 2/u);
		assert.equal((await ops.listPages())[0].draft, true);
	});
});

test('templates are discoverable and create_page can apply a template with frontmatter overrides', async (t) => {
	const blog = temporaryBlog(t);
	mkdirSync(join(blog, '.retainnote-templates'), { recursive: true });
	writeFileSync(join(blog, '.retainnote-templates', 'lab-note.md'), [
		'---', 'name: 实验记录', 'description: 体系和结果', "title: '{{date}} 实验记录'", 'tags: [实验]', '---',
		'', '# {{title}}', '', '## 体系', '',
	].join('\n'));
	const ops = createRetainNoteOps({ root });
	const templates = await ops.listTemplates();
	assert.ok(templates.templates.some((entry: { id: string }) => entry.id === 'lab-note'));
	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(new ArticleRepository(blog), ops));
	assert.ok(registry.listControls('/pages', { readOnly: true }).some((entry) => entry.path === '/pages/list-templates'));
	assert.ok((await registry.invoke('pages.list_templates') as { templates: Array<{ id: string }> }).templates.some(({ id }) => id === 'lab-note'));

	const parent = await ops.createPage({ title: '项目' });
	mkdirSync(join(blog, parent.slug, 'img'), { recursive: true });
	writeFileSync(join(blog, parent.slug, 'img', 'cover.webp'), 'fixture cover');
	const page = await ops.createPage({
		template: 'lab-note', parent: parent.slug, title: '手工标题', body: '## 覆盖正文\n',
		tags: ['手工标签'], order: 20, icon: '🧪', heroImage: './img/cover.webp',
	});
	assert.equal(page.title, '手工标题');
	assert.equal(page.template, 'lab-note');
	const source = readFileSync(join(blog, page.slug, 'index.md'), 'utf8');
	assert.match(source, /title: '手工标题'/u);
	assert.match(source, /tags: \["手工标签"\]/u);
	assert.match(source, /order: 20/u);
	assert.match(source, /icon: "🧪"/u);
	assert.match(source, /heroImage: "\.\/img\/cover\.webp"/u);
	assert.match(source, /## 覆盖正文/u);
	assert.doesNotMatch(source, /## 体系/u);
	assert.equal(readFileSync(join(blog, page.slug, 'img', 'cover.webp'), 'utf8'), 'fixture cover');

	const builtin = await ops.createPage({ template: 'builtin:literature' });
	assert.match(readFileSync(join(blog, builtin.slug, 'index.md'), 'utf8'), /title: '文献笔记'/u);
	assert.match(readFileSync(join(blog, builtin.slug, 'index.md'), 'utf8'), /## 方法/u);
	await assert.rejects(ops.createPage({ template: 'missing' }), /没有模板/u);
	await assert.rejects(ops.createPage({}), /title 或选择模板/u);
});

test('semantic_search: what the RetainNote indexed, searched by meaning; with no model set, said how to set one', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	await assert.rejects(ops.semanticSearch({ query: '怎么确认过渡态' }), /设置 › AI › 按意思搜/u);

	const { FakeEmbeddings } = await import('../src/retainnote/server/semantic/fake-embeddings.mjs');
	const { EmbeddingSettings } = await import('../src/retainnote/server/semantic/embedding-settings.mjs');
	const { SemanticIndex, semanticIndexFile } = await import('../src/retainnote/server/semantic/semantic-index.mjs');
	const service = await new FakeEmbeddings().start();
	t.after(() => service.stop());
	const settings = new EmbeddingSettings(join(blog, '.retainnote-settings.json'));
	await settings.set({ baseUrl: service.baseUrl, model: 'fake' });
	const page = await ops.createPage({ title: '过渡态', body: '## 验证\n\n确认过渡态：只有一个虚频。\n\n## 别的\n\n基组的选择。' });
	// As the RetainNote's server indexes them (the command never does).
	const index = new SemanticIndex({ file: semanticIndexFile(blog), settings, blogRoot: blog });
	try {
		await index.refresh();
	} finally {
		index.close();
	}

	const found = (await ops.semanticSearch({ query: '确认过渡态 虚频', limit: 1 })) as { results: Array<Record<string, unknown>> };
	assert.deepEqual(found.results.map(({ kind, slug, heading, title, passage }) => ({ kind, slug, heading, title, passage })), [{ kind: 'page', slug: page.slug, heading: '验证', title: '过渡态', passage: '确认过渡态：只有一个虚频。' }]);
});

test('search_pages (every word, from the words kept) and search_passages (the blocks that best answer, by words), under a page when asked', async (t) => {
	const blog = temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const project = await ops.createPage({ title: '课题', body: '上面的页面。' });
	const ts = await ops.createPage({ title: '过渡态', parent: project.slug, body: '## 验证\n\n确认过渡态：只有一个虚频。\n\n## 别的\n\n基组的选择。' });
	await ops.createPage({ title: '杂记', body: '虚频是负的频率，过渡态要另说。\n\n```sh\n# 过渡态\n```' });

	const pages = (await ops.searchPages({ query: '虚频 过渡态' })) as Array<{ slug: string; matches: Array<{ text: string; ranges: Array<[number, number]> }> }>;
	assert.deepEqual(pages.map((page) => page.slug).sort(), [ts.slug, pages.find((page) => page.slug !== ts.slug)!.slug].sort());
	assert.equal(pages.find((page) => page.slug === ts.slug)!.matches[0]!.text, '确认过渡态：只有一个虚频。');
	// Kept for the next command: the notes' .retainnote-cache/.
	assert.ok(existsSync(join(blog, '.retainnote-cache', 'text-index.json')));

	const { passages } = (await ops.searchPassages({ query: '怎么确认过渡态' })) as { passages: Array<{ slug: string; heading?: string; from: number; text: string }> };
	// Its lines as counted in the whole file.
	const line = readFileSync(join(blog, ts.slug, 'index.md'), 'utf8').split('\n').indexOf('确认过渡态：只有一个虚频。') + 1;
	assert.deepEqual({ ...passages[0], score: undefined }, { slug: ts.slug, title: '过渡态', heading: '验证', from: line, to: line, text: '确认过渡态：只有一个虚频。', score: undefined });
	const under = (await ops.searchPassages({ query: '虚频', scope: project.slug })) as { passages: Array<{ slug: string }> };
	assert.deepEqual(under.passages.map((passage) => passage.slug), [ts.slug]);
	assert.match(String(((await ops.searchPassages({ query: '没有的东西' })) as { note?: string }).note), /search_pages/u);
	await assert.rejects(ops.searchPassages({ query: '虚频', scope: 'no-such-page' }), /no-such-page/u);

	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(new ArticleRepository(blog), ops));
	assert.deepEqual(await registry.invoke('pages.search_passages', { query: '虚频', scope: project.slug }, {}, { readOnly: true }), under);
});

test('backlinks optionally counts published and draft referring pages and every mention', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const { slug } = await ops.createPage({ slug: 'target', title: '目标', body: '[自己](/blog/target/)' });
	const draft = await ops.createPage({ slug: 'draft-reader', title: '手记', body: '先看 [目标](/blog/target/)。\n\n再看 [小节](/blog/target/#detail)。' });
	const published = await ops.createPage({ slug: 'public-reader', title: '公开', body: '文中引用 [目标](/blog/target/)。' });
	await ops.publishPage({ slug: published.slug });

	const backlinks = await ops.backlinks({ slug });
	assert.ok(Array.isArray(backlinks));
	assert.equal(backlinks.length, 2);
	assert.deepEqual(Object.fromEntries(backlinks.map((page) => [page.slug, [page.draft, page.mentions.length]])), {
		[draft.slug]: [true, 2],
		[published.slug]: [false, 1],
	});
	assert.ok(backlinks.every((page) => page.mentions.every((mention) => mention.line > 0 && mention.text && mention.context)));
	const stdout = execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'backlinks', '--slug', slug, '--summary', 'true'], { env: process.env, encoding: 'utf8' });
	assert.deepEqual(JSON.parse(stdout), { slug, referringPages: 2, publishedPages: 1, draftPages: 1, mentionCount: 3, backlinks });
	assert.deepEqual(await ops.backlinks({ slug: draft.slug, summary: true }), {
		slug: draft.slug, referringPages: 0, publishedPages: 0, draftPages: 0, mentionCount: 0, backlinks: [],
	});
});

test('tell_author: what the AI tells the author, given to the RetainNote running (its conversation by default); `retainnote tell "标题"`; read_conversation', async (t) => {
	const blog = temporaryBlog(t);
	t.after(() => {
		delete process.env.RETAINNOTE_URL;
		delete process.env.RETAINNOTE_CONVERSATION;
	});
	// No RetainNote running: said so.
	process.env.RETAINNOTE_URL = '';
	const lone = createRetainNoteOps({ root: blog });
	await assert.rejects(lone.tellAuthor({ title: '算完了' }), /RetainNote 没有开着/u);

	// The RetainNote's answer (a stand-in here): what it was asked, kept.
	const { createServer } = await import('node:http');
	const asked: Array<{ url: string; type: string; body: Record<string, unknown> }> = [];
	const retainnote = createServer((request, response) => {
		let text = '';
		request.on('data', (chunk) => (text += chunk));
		request.on('end', () => {
			const body = JSON.parse(text || '{}');
			asked.push({ url: request.url ?? '', type: String(request.headers['content-type']), body });
			response.setHeader('content-type', 'application/json');
			if (body.title === '太多') return response.writeHead(429).end(JSON.stringify({ error: '发得太勤了，这条没有发出去' }));
			response.end(JSON.stringify({ result: 'sent', said: '已告诉作者' }));
		});
	});
	await new Promise<void>((resolve) => retainnote.listen(0, '127.0.0.1', resolve));
	t.after(() => retainnote.close());
	const url = `http://127.0.0.1:${(retainnote.address() as { port: number }).port}`;
	process.env.RETAINNOTE_URL = url;
	process.env.RETAINNOTE_CONVERSATION = 'chat-20261123-090000';
	const ops = createRetainNoteOps({ root });
	assert.deepEqual(await ops.tellAuthor({ title: '优化跑完了', body: '能垒 12.3', urgent: true }), { result: 'sent', said: '已告诉作者', conversation: 'chat-20261123-090000' });
	assert.deepEqual(asked[0], { url: '/api/retainnote/notify/tell', type: 'application/json', body: { title: '优化跑完了', body: '能垒 12.3', urgent: true, conversation: 'chat-20261123-090000' } });
	// Another conversation named; pi's, given as its own (pi-agent.mjs): that one.
	await ops.tellAuthor({ title: '别的', conversation: 'chat-other' });
	assert.equal(asked[1]!.body.conversation, 'chat-other');
	const pi = createRetainNoteOps({ root, conversation: 'chat-pi', url });
	await pi.tellAuthor({ title: 'pi 的' });
	assert.equal(asked[2]!.body.conversation, 'chat-pi');
	await assert.rejects(ops.tellAuthor({ title: '太多' }), /发得太勤了/u);

	// On the command line: `retainnote tell "标题" --body …`, as `tell-author --title`.
	const said = await new Promise<string>((resolve, reject) => {
		execFile(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'tell', '命令行告诉你', '--body', '细节', '--yes'], { env: process.env, encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
	});
	assert.equal(JSON.parse(said).result, 'sent');
	assert.deepEqual(asked.at(-1)!.body, { title: '命令行告诉你', body: '细节', urgent: false, conversation: 'chat-20261123-090000' });

	// read_conversation: the last turns of one kept in chats/ (beside blog/).
	const { mkdirSync, writeFileSync } = await import('node:fs');
	// The conversations beside the folder of articles (bundle-paths.mjs chatsRootOf: `<blog>-chats` for one not named blog).
	const chat = join(`${blog}-chats`, 'chat-20261123-090000', 'ai');
	mkdirSync(chat, { recursive: true });
	t.after(() => rmSync(`${blog}-chats`, { recursive: true, force: true }));
	const items = [
		{ kind: 'user', id: 'u1', text: '先算 opt' },
		{ kind: 'message', id: 'm1', text: '好，开始。' },
		{ kind: 'tool', id: 't1', title: 'xtb', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: { command: 'xtb' }, output: '', exitCode: 0 },
		{ kind: 'message', id: 'm2', text: '能量 -76.4' },
		{ kind: 'notified', id: 'n1', notice: 'job', title: '计算完成：opt', body: '用时 2 分', at: Date.parse('2026-11-23T09:05:00Z'), page: 'hf' },
		{ kind: 'user', id: 'u2', text: '再算频率' },
		{ kind: 'error', id: 'e1', message: 'xtb 没找到\n细节' },
	];
	writeFileSync(join(chat, 'conversation.json'), JSON.stringify({ id: 'chat-20261123-090000', title: '算能垒', agent: { id: 'pi', name: 'pi' }, cwd: blog, created: '2026-11-23T09:00:00Z', updated: '2026-11-23T09:10:00Z', items }));
	const read = (await createRetainNoteOps({ root }).readConversation({ id: 'chat-20261123-090000', turns: 5 })) as { title: string; total: number; turns: Array<Record<string, unknown>> };
	assert.equal(read.title, '算能垒');
	assert.equal(read.total, 2);
	assert.deepEqual(read.turns, [
		{ said: '先算 opt', answer: '能量 -76.4', tools: 1, notices: [{ title: '计算完成：opt', body: '用时 2 分', at: '2026-11-23T09:05:00.000Z', page: 'hf' }] },
		{ said: '再算频率', tools: 0, ended: 'xtb 没找到' },
	]);
	await assert.rejects(createRetainNoteOps({ root }).readConversation({ id: 'chat-20990101-000000' }), /没有这个对话/u);
});

test('search distinguishes a title hit from a body line and the CLI leaves manual Markdown intact', async (t) => {
	temporaryBlog(t);
	const ops = createRetainNoteOps({ root });
	const body = '<span data-mark="wavy">波浪线</span>';
	const { slug } = await ops.createPage({ title: '化学试验单', body });
	const [title] = await ops.searchPages({ query: '试验单' });
	assert.equal(title.inTitle, true);
	assert.deepEqual(title.matchedIn, ['title']);
	assert.deepEqual(title.matches, []);
	const [text] = await ops.searchPages({ query: '波浪线' });
	assert.deepEqual(text.matchedIn, ['body']);
	const read = await readPage(ops, { slug });
	assert.ok(read.source.trimEnd().endsWith(body));
	assert.doesNotMatch(read.source, /```/u);
	const status = await ops.gitStatus();
	assert.ok('hint' in status);
	assert.match(status.hint, /list-history/u);
});
