import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { hintsOf, OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';

// What Notion's MCP has and ours had not: what each tool may do said, files put in a page, what changed in one,
// search kept to some pages, a page's cover.

const root = fileURLToPath(new URL('..', import.meta.url));

function notes(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), 'retainnote-mcp-notion-'));
	const blog = join(base, 'blog');
	mkdirSync(blog);
	mkdirSync(join(base, 'notes'));
	const env = { RETAINNOTE_BLOG_DIR: blog, RETAINNOTE_NOTES_DIR: join(base, 'notes') };
	Object.assign(process.env, env);
	t.after(() => {
		rmSync(base, { recursive: true, force: true });
		for (const name of [...Object.keys(env), 'RETAINNOTE_WEB_ALLOW_LOCAL']) delete process.env[name];
	});
	return { blog, env, ops: createRetainNoteOps({ root }) };
}

/** One request after another to a real MCP server; the answers' results. */
async function mcp(env: Record<string, string>, requests: Array<{ method: string; params?: unknown }>) {
	const child = spawn(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
	const answers: any[] = [];
	try {
		const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
		for (const [id, request] of requests.entries()) {
			child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...request })}\n`);
			answers.push(JSON.parse(String((await lines.next()).value)).result);
		}
	} finally {
		child.kill();
	}
	return answers;
}

test('every tool of the MCP says whether it only reads; what takes away says so', async (t) => {
	const { env } = notes(t);
	const [{ tools }] = await mcp(env, [{ method: 'tools/list' }]);
	assert.deepEqual(tools.filter((tool: any) => typeof tool.annotations?.readOnlyHint !== 'boolean').map((tool: any) => tool.name), []);
	const of = (name: string) => tools.find((tool: any) => tool.name === name).annotations;
	assert.deepEqual(of('read_page'), { readOnlyHint: true, openWorldHint: false });
	assert.equal(of('delete_page').destructiveHint, true);
	assert.equal(of('create_page').destructiveHint, false);
	assert.equal(of('web_search').openWorldHint, true);
	// The panel's read-only server gives nothing that writes.
	const [{ tools: panel }] = await mcp({ ...env, RETAINNOTE_MCP_PANEL_READ_ONLY: '1' }, [{ method: 'tools/list' }]);
	assert.deepEqual(panel.filter((tool: any) => !tool.annotations.readOnlyHint).map((tool: any) => tool.name), []);
	assert.ok(panel.some((tool: any) => tool.name === 'page_changes'));
	// A new operation that writes is not to pass for one that reads by its name being forgotten: those that read, by name.
	const writes = OPERATIONS.filter(({ name }) => !hintsOf(name).readOnlyHint).map(({ name }) => name);
	assert.deepEqual(writes.filter((name) => /^(?:list|read|search|check|preview)_/u.test(name)), []);
});

test('add_file by the MCP: words kept as a file, the name taken left alone unless told to replace', async (t) => {
	const { env, blog, ops } = notes(t);
	await ops.createPage({ title: '数据', slug: 'data', body: '前言。' });
	const call = (args: object) => ({ method: 'tools/call', params: { name: 'add_file', arguments: args } });
	const [first, second, replaced, none, both] = await mcp(env, [
		call({ slug: 'data', name: '能量.csv', content: 'a,b\n1,2\n' }),
		call({ slug: 'data', name: '能量.csv', content: 'other' }),
		call({ slug: 'data', name: '能量.csv', content: 'a,b\n3,4\n', replace: true }),
		call({ slug: 'nowhere', name: 'a.csv', content: 'x' }),
		call({ slug: 'data', name: 'a.csv', content: 'x', url: 'https://example.com/a.csv' }),
	]);
	assert.equal(first.isError, false, JSON.stringify(first));
	const { path, markdown } = first.structuredContent;
	assert.match(path, /^assets\/.+\.csv$/u);
	assert.notEqual(second.structuredContent.path, path);
	assert.equal(replaced.structuredContent.path, path);
	assert.equal(readFileSync(join(blog, 'data', path), 'utf8'), 'a,b\n3,4\n');
	assert.ok(markdown.includes(path));
	assert.equal(none.isError, true);
	assert.equal(both.structuredContent.error.code, 'INVALID_ARGUMENTS');
	assert.match(readFileSync(join(blog, 'data/index.md'), 'utf8'), /前言。\s*$/u, 'the text is left as it is');
});

test('add_file from an address keeps its bytes; one of this computer’s own is refused; a cover is a file of the page', async (t) => {
	const { blog, ops } = notes(t);
	await ops.createPage({ title: '图', slug: 'pic', body: '字' });
	const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
	const server = createServer((_request, response) => response.writeHead(200, { 'content-type': 'image/png' }).end(bytes));
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	t.after(() => server.close());
	const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/cover.png`;
	await assert.rejects(ops.addFile({ slug: 'pic', url }));
	assert.equal(existsSync(join(blog, 'pic/img/cover.png')), false);
	process.env.RETAINNOTE_WEB_ALLOW_LOCAL = '1';
	const { path, markdown } = await ops.addFile({ slug: 'pic', url });
	assert.equal(path, 'img/cover.png');
	assert.equal(markdown, '![cover.png](<./img/cover.png>)');
	assert.deepEqual(readFileSync(join(blog, 'pic', path)), bytes);
	await assert.rejects(ops.updatePage({ slug: 'pic', heroImage: './img/none.png' }));
	await ops.updatePage({ slug: 'pic', heroImage: path });
	assert.match(readFileSync(join(blog, 'pic/index.md'), 'utf8'), /heroImage: ['"]?\.\/img\/cover\.png/u);
	await ops.updatePage({ slug: 'pic', heroImage: '' });
	assert.doesNotMatch(readFileSync(join(blog, 'pic/index.md'), 'utf8'), /heroImage/u);
});

test('page_changes: against the newest version, one named, and what the page was at a time', async (t) => {
	const { ops } = notes(t);
	await ops.createPage({ title: '记录', slug: 'log', body: '一\n\n二\n\n三' });
	assert.deepEqual((await ops.pageChanges({ slug: 'log' })).changes, []);
	const start = new Date(Date.now() - 1000).toISOString();
	await ops.editPage({ slug: 'log', old: '二', new: '贰' });
	await new Promise((done) => setTimeout(done, 20));
	await ops.editPage({ slug: 'log', old: '三', new: '叁' });
	const last = await ops.pageChanges({ slug: 'log' });
	assert.deepEqual(last.changes.map(({ removed, added }) => ({ removed, added })), [{ removed: ['三'], added: ['叁'] }]);
	const all = await ops.pageChanges({ slug: 'log', since: start });
	assert.deepEqual(all.changes.map(({ removed, added }) => [removed[0], added[0]]), [['二', '贰'], ['三', '叁']]);
	const { source } = await ops.readPage({ slug: 'log' }) as { source: string };
	for (const change of all.changes) assert.equal(source.split('\n')[change.line - 1], change.added[0]);
	assert.deepEqual((await ops.pageChanges({ slug: 'log', since: new Date(Date.now() + 60_000).toISOString() })).changes, []);
	const oldest = (await ops.listHistory({ slug: 'log' })).at(-1)!;
	assert.equal((await ops.pageChanges({ slug: 'log', name: oldest.name })).added, 2);
	await assert.rejects(ops.pageChanges({ slug: 'log', since: '昨天' }));
});

test('search_pages kept to a page and those under it, a tag, the title, a time', async (t) => {
	const { blog, ops } = notes(t);
	await ops.createPage({ title: '项目', slug: 'project', body: '能量' });
	await ops.createPage({ title: '能量表', slug: 'child', parent: 'project', body: '数', tags: ['计算'] });
	await ops.createPage({ title: '深处', slug: 'deep', parent: 'child', body: '能量' });
	await ops.createPage({ title: '别处', slug: 'other', body: '能量', tags: ['计算'] });
	const old = new Date('2020-05-05T12:00:00');
	utimesSync(join(blog, 'other/index.md'), old, old);
	const found = async (filters: object) => (await ops.searchPages({ query: '能量', ...filters })).map(({ slug }: { slug: string }) => slug).sort();
	assert.deepEqual(await found({}), ['child', 'deep', 'other', 'project']);
	assert.deepEqual(await found({ under: 'project' }), ['child', 'deep', 'project']);
	assert.deepEqual(await found({ under: 'child' }), ['child', 'deep']);
	assert.deepEqual(await found({ tag: '计算' }), ['child', 'other']);
	assert.deepEqual(await found({ title_only: true }), ['child']);
	assert.deepEqual(await found({ modified_before: '2020-05-06' }), ['other']);
	assert.deepEqual(await found({ modified_after: '2020-05-06' }), ['child', 'deep', 'project']);
	assert.deepEqual(await found({ draft: false }), []);
	assert.equal((await found({ under: 'project', limit: 1 })).length, 1);
	await assert.rejects(ops.searchPages({ query: '能量', under: 'nowhere' }));
	await assert.rejects(ops.searchPages({ query: '能量', modified_after: '上周' }));
});
