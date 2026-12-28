import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';
import { ArticleHistory } from '../src/retainnote/server/articles/article-history.mjs';
import { ArticleRepository } from '../src/retainnote/server/articles/article-repository.mjs';
import { withPageLocks } from '../src/retainnote/server/articles/page-lock.mjs';
import { createPagesCapability } from '../src/retainnote/server/capabilities/pages.mjs';
import { CapabilityRegistry } from '../src/retainnote/server/capabilities/registry.mjs';

// restore_history and duplicate_page, by each way in: the operations themselves, the command line, the MCP server.

const root = fileURLToPath(new URL('..', import.meta.url));

function setUp(t: TestContext) {
	const blog = mkdtempSync(join(tmpdir(), 'retainnote-copies-'));
	const notes = mkdtempSync(join(tmpdir(), 'retainnote-copies-notes-'));
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = notes;
	t.after(() => {
		rmSync(blog, { recursive: true, force: true });
		rmSync(notes, { recursive: true, force: true });
		delete process.env.RETAINNOTE_BLOG_DIR;
		delete process.env.RETAINNOTE_NOTES_DIR;
	});
	const ops = createRetainNoteOps({ root });
	const file = (slug: string) => join(blog, slug, 'index.md');
	return { blog, ops, file, text: (slug: string) => readFileSync(file(slug), 'utf8'), versions: (slug: string) => ops.listHistory({ slug }) };
}

const command = (...args: string[]) => spawnSync(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { env: process.env, encoding: 'utf8', timeout: 30_000 });

/** What the MCP server answers to `requests`, in order. */
function mcp(requests: Array<{ method: string; params?: unknown }>, env: Record<string, string> = {}) {
	const { stdout } = spawnSync(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], {
		env: { ...process.env, ...env }, encoding: 'utf8', timeout: 30_000,
		input: [{ method: 'initialize', params: { protocolVersion: '2025-06-18' } }, ...requests].map((request, id) => JSON.stringify({ jsonrpc: '2.0', id, ...request })).join('\n') + '\n',
	});
	const replies = new Map<number, any>(stdout.trim().split('\n').map((line) => [JSON.parse(line).id, JSON.parse(line)]));
	return requests.map((_, index) => replies.get(index + 1));
}

test('restore_history: the text of that version, the page’s properties as they are now, and the way back', async (t) => {
	const { ops, text, versions } = setUp(t);
	const { slug: first } = await ops.createPage({ title: '旧上级' });
	const { slug: second } = await ops.createPage({ title: '新上级' });
	const { slug } = await ops.createPage({ title: '旧标题', parent: first, body: '第一版。', order: 3 });
	await ops.updatePage({ slug, title: '新标题', tags: ['DFT'], body: '第二版。' });
	const [{ name }] = await versions(slug);
	await ops.movePage({ slug, parent: second });
	const before = text(slug);

	const done = await ops.restoreHistory({ slug, name });
	assert.equal(text(slug), before.replace('第二版。', '\n第一版。'), 'nothing but the text, as that version had it');
	assert.match(text(slug), /第一版。/u);
	assert.equal(done.restored, true);
	const [newest] = await versions(slug);
	assert.equal(newest.reason, 'before-restore');
	assert.equal(done.kept, newest.name);
	assert.equal((await ops.readHistory({ slug, name: done.kept! })).source, before);

	await ops.restoreHistory({ slug, name: done.kept! });
	assert.equal(text(slug), before, 'back as it was before the restore');

	const count = (await versions(slug)).length;
	const again = await ops.restoreHistory({ slug, name: done.kept! });
	assert.equal(again.restored, false);
	assert.equal((await versions(slug)).length, count, 'the same text: nothing written, nothing kept');
});

test('restore_history: a version not there, a name that is a path and a page not there are refused', async (t) => {
	const { ops, text, versions } = setUp(t);
	const { slug } = await ops.createPage({ title: '页', body: '正文。' });
	const { slug: other } = await ops.createPage({ title: '别的页', body: '别的。' });
	await ops.updatePage({ slug: other, body: '改过。' });
	const [{ name }] = await versions(other);
	const before = text(slug);
	await assert.rejects(ops.restoreHistory({ slug, name: '2026-10-17T06-00-00-000-edit.md' }), { code: 'VERSION_NOT_FOUND', hint: /list_history/u });
	for (const path of ['../../index.md', `../../../${other}/ai/history/${name}`, `../history/${name}`, '..', '']) {
		await assert.rejects(ops.restoreHistory({ slug, name: path }), { code: 'INVALID_ARGUMENTS' }, path);
	}
	await assert.rejects(ops.restoreHistory({ slug: `../${slug}`, name }), { code: 'INVALID_ARGUMENTS' });
	await assert.rejects(ops.restoreHistory({ slug: 'nowhere', name }), { code: 'PAGE_NOT_FOUND' });
	assert.equal(text(slug), before);
	assert.deepEqual(await versions(slug), []);
});

test('restore_history: a page another program is writing is not written over', async (t) => {
	const { blog, ops, file, text, versions } = setUp(t);
	const { slug } = await ops.createPage({ title: '页', body: '第一版。' });
	await ops.updatePage({ slug, body: '第二版。' });
	const [{ name }] = await versions(slug);

	await t.test('one that holds the page’s lock', async () => {
		const written = text(slug).replace('第二版。', '别处写的。');
		let read!: () => void;
		const waiting = new Promise<void>((resolve) => (read = resolve));
		const keep = ArticleHistory.prototype.keep;
		const mocked = t.mock.method(ArticleHistory.prototype, 'keep', async function (this: ArticleHistory, ...args: Parameters<typeof keep>) {
			const kept = await keep.apply(this, args);
			read();
			return kept;
		});
		let restoring!: Promise<unknown>;
		await withPageLocks(blog, slug, async () => {
			restoring = ops.restoreHistory({ slug, name });
			restoring.catch(() => {});
			await waiting;
			writeFileSync(file(slug), written);
		});
		await assert.rejects(restoring, { name: 'ArticleConflictError', statusCode: 409 });
		mocked.mock.restore();
		assert.equal(text(slug), written);
	});

	await t.test('an editor, which knows no lock', async (t) => {
		const written = text(slug).replace('别处写的。', '编辑器写的。');
		const save = ArticleRepository.prototype.save;
		t.mock.method(ArticleRepository.prototype, 'save', async function (this: ArticleRepository, ...args: Parameters<typeof save>) {
			writeFileSync(file(slug), written);
			return save.apply(this, args);
		});
		await assert.rejects(ops.restoreHistory({ slug, name }), { name: 'ArticleConflictError' });
		assert.equal(text(slug), written);
	});

	await t.test('what is there now cannot be kept: not restored', async (t) => {
		const before = text(slug);
		t.mock.method(ArticleHistory.prototype, 'keep', async () => { throw new Error('ENOSPC'); });
		await assert.rejects(ops.restoreHistory({ slug, name }), /ENOSPC/u);
		assert.equal(text(slug), before);
	});
});

test('duplicate_page: a draft with the files, an id of its own; the page and those around it untouched', async (t) => {
	const { blog, ops, file, text } = setUp(t);
	const { slug: above } = await ops.createPage({ title: '上级' });
	const note = await ops.createNote({ title: '原页', body: '![图](./img/a.png)', parent: `note://${above}`, tags: ['DFT'], requestDigest: 'digest' });
	const { slug } = note;
	await ops.createPage({ title: '子页', parent: slug });
	mkdirSync(join(blog, slug, 'img'), { recursive: true });
	writeFileSync(join(blog, slug, 'img', 'a.png'), 'png');
	writeFileSync(file(slug), text(slug).replace('draft: true', 'draft: false'));
	const [before, aboveBefore] = [text(slug), text(above)];

	const copy = await ops.duplicatePage({ slug });
	assert.equal(text(slug), before);
	assert.equal(text(above), aboveBefore);
	assert.equal(copy.slug, `${slug}-copy`);
	assert.deepEqual([copy.title, copy.parent, copy.draft, copy.from], ['原页（副本）', above, true, slug]);
	assert.equal(readFileSync(join(blog, copy.slug, 'img', 'a.png'), 'utf8'), 'png');
	const idOf = (source: string) => /^retainnoteId: "?([0-9a-f-]{36})"?$/mu.exec(source)?.[1];
	assert.equal(idOf(before), note.id);
	assert.ok(idOf(text(copy.slug)));
	assert.notEqual(idOf(text(copy.slug)), note.id);
	assert.doesNotMatch(text(copy.slug), /retainnoteCreateDigest/u);
	assert.equal((await ops.getNote({ uri: note.uri })).slug, slug);
	assert.deepEqual(await ops.listPages({ parent: copy.slug }), [], 'the pages under it are not copied');

	assert.equal((await ops.duplicatePage({ slug })).slug, `${slug}-copy-2`);
	assert.equal(text(slug), before);
});

test('duplicate_page: its title and place as asked; what cannot be, refused with nothing left behind', async (t) => {
	const { blog, ops, text } = setUp(t);
	const { slug } = await ops.createPage({ title: '原页', body: '正文。' });
	const { slug: above } = await ops.createPage({ title: '上级' });
	const before = text(slug);
	const copy = await ops.duplicatePage({ slug, title: ' 新页: "一" ', parent: above });
	assert.deepEqual([copy.title, copy.parent], ['新页: "一"', above]);
	assert.match(text(above), new RegExp(`\\(/blog/${copy.slug}/\\)`, 'u'), 'linked from there, as a page moved there is');
	const top = await ops.duplicatePage({ slug: copy.slug, parent: '' });
	assert.equal(top.parent, '');
	assert.doesNotMatch(text(slug), /retainnoteId/u);
	assert.doesNotMatch(text(copy.slug), /retainnoteId/u, 'a page with no id is given none');
	assert.equal(text(slug), before);

	const folders = readdirSync(blog).sort();
	await assert.rejects(ops.duplicatePage({ slug, parent: 'nowhere' }), { code: 'PAGE_NOT_FOUND' });
	await assert.rejects(ops.duplicatePage({ slug: '../x' }), { code: 'PAGE_NOT_FOUND' });
	await assert.rejects(ops.duplicatePage({ slug, title: ' ' }), { code: 'INVALID_ARGUMENTS' });
	assert.deepEqual(readdirSync(blog).sort(), folders);
	t.mock.method(ArticleRepository.prototype, 'setParent', async () => { throw new Error('moved away'); });
	await assert.rejects(ops.duplicatePage({ slug, parent: above }), /moved away/u);
	assert.equal(existsSync(join(blog, `${slug}-copy-2`)), false);
	assert.equal((await ops.listPages()).length, 4);
});

test('duplicate_page: a database’s row keeps its values, a database its columns but not its rows', async (t) => {
	const { ops, text } = setUp(t);
	const { slug: database } = await ops.createDatabase({ title: '计算', columns: [{ name: '方法', type: 'select', options: ['B3LYP'] }, { name: '能量', type: 'number' }] });
	const { slug: row } = await ops.createPage({ title: 'H2O', parent: database, props: { 方法: 'B3LYP', 能量: -76.41 } });
	const [databaseBefore, rowBefore] = [text(database), text(row)];
	const rowsOf = async (slug: string) => ((await ops.readDatabase({ database: slug })) as unknown as { rows: Array<{ slug: string; title: string; props: object }> }).rows;

	const copy = await ops.duplicatePage({ slug: row, title: 'D2O' });
	assert.deepEqual((await rowsOf(database)).map(({ slug, title, props }) => ({ slug, title, props })).sort((left, right) => left.title.localeCompare(right.title)), [
		{ slug: copy.slug, title: 'D2O', props: { 方法: 'B3LYP', 能量: -76.41 } },
		{ slug: row, title: 'H2O', props: { 方法: 'B3LYP', 能量: -76.41 } },
	]);
	const { slug: other } = await ops.duplicatePage({ slug: database, title: '计算二' });
	const read = await ops.readDatabase({ database: other }) as unknown as { title: string; columns: Array<{ name: string }>; rows: unknown[] };
	assert.equal(read.title, '计算二');
	assert.deepEqual(read.columns.map(({ name }) => name), ['方法', '能量']);
	assert.deepEqual(read.rows, []);
	// A row copied into another database is a row there, not a link in its text.
	const otherBefore = text(other);
	const { slug: there } = await ops.duplicatePage({ slug: row, parent: other });
	assert.deepEqual((await rowsOf(other)).map(({ slug }) => slug), [there]);
	assert.equal(text(other), otherBefore);
	assert.equal(text(database), databaseBefore);
	assert.equal(text(row), rowBefore);
});

test('both on the command line, their refusals with a code', async (t) => {
	const { ops, text, versions } = setUp(t);
	const { slug } = await ops.createPage({ title: '页', body: '第一版。' });
	await ops.updatePage({ slug, body: '第二版。' });
	const [{ name }] = await versions(slug);
	const restored = command('restore-history', '--slug', slug, '--name', name);
	assert.equal(restored.status, 0, restored.stderr);
	assert.equal(JSON.parse(restored.stdout).restored, true);
	assert.match(text(slug), /第一版。/u);
	const refused = command('restore-history', '--slug', slug, '--name', '../../index.md');
	assert.equal(refused.status, 1);
	assert.equal(JSON.parse(refused.stderr).code, 'INVALID_ARGUMENTS');
	const copied = command('duplicate-page', '--slug', slug, '--title', '另一页');
	assert.equal(copied.status, 0, copied.stderr);
	assert.equal(JSON.parse(copied.stdout).title, '另一页');
	assert.match(text(JSON.parse(copied.stdout).slug), /第一版。/u);
});

test('both by MCP and the control tree as writes; the panel’s read-only MCP has neither', async (t) => {
	const { ops, text, versions } = setUp(t);
	const { slug } = await ops.createPage({ title: '页', body: '第一版。' });
	await ops.updatePage({ slug, body: '第二版。' });
	const [{ name }] = await versions(slug);
	const calls = [
		{ method: 'tools/list' },
		{ method: 'tools/call', params: { name: 'restore_history', arguments: { slug, name } } },
		{ method: 'tools/call', params: { name: 'duplicate_page', arguments: { slug } } },
	];
	const before = text(slug);
	const [listed, ...refused] = mcp(calls, { RETAINNOTE_MCP_PANEL_READ_ONLY: '1' });
	const names = (reply: any) => reply.result.tools.map((tool: { name: string }) => tool.name);
	for (const tool of ['restore_history', 'duplicate_page']) assert.equal(names(listed).includes(tool), false, tool);
	for (const reply of refused) assert.equal(reply.error.code, -32602);
	assert.equal(text(slug), before);
	assert.equal((await ops.listPages()).length, 1);

	// One at a time: the server does not wait for one call before it takes the next.
	const [all, restored] = mcp(calls.slice(0, 2));
	for (const tool of ['restore_history', 'duplicate_page']) assert.ok(names(all).includes(tool), tool);
	assert.equal(restored.result.isError, false);
	assert.match(text(slug), /第一版。/u);
	const [copied] = mcp([calls[2]!]);
	assert.equal(copied.result.isError, false);
	assert.equal(copied.result.structuredContent.title, '页（副本）');

	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(new ArticleRepository(ops.blogRoot), ops));
	for (const path of ['/pages/restore-history', '/pages/duplicate-page']) {
		assert.equal((registry.listControls(path) as Array<{ access: string }>)[0]?.access, 'write', path);
	}
});
