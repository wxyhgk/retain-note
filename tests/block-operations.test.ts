import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';
import { ArticleRepository } from '../src/retainnote/server/articles/article-repository.mjs';
import { createPagesCapability } from '../src/retainnote/server/capabilities/pages.mjs';
import { CapabilityRegistry } from '../src/retainnote/server/capabilities/registry.mjs';

// A page changed by its blocks (read_page blocks, edit_blocks, set_cell), by each way in: the operations themselves, the
// command line, the MCP server, the control tree. How a change falls on the text: packages/document/test/block-edits.test.ts.

const root = fileURLToPath(new URL('..', import.meta.url));
type View = { id: string; type: string; markdown?: string; page?: string; blocks?: View[] };
type Refusal = { code: string; message: string; hint: string; candidates: Array<{ id: string; slug: string; heading: string }> };

function setUp(t: TestContext) {
	const blog = mkdtempSync(join(tmpdir(), 'retainnote-blocks-'));
	const notes = mkdtempSync(join(tmpdir(), 'retainnote-blocks-notes-'));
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
	const blocks = async (slug: string, args: object = {}) => (await ops.readPage({ slug, blocks: true, ...args }) as unknown as { blocks: View[] }).blocks;
	return { blog, ops, file, text: (slug: string) => readFileSync(file(slug), 'utf8'), blocks };
}
const refusal = async (run: Promise<unknown>): Promise<Refusal> => {
	try {
		await run;
	} catch (error) {
		return error as Refusal;
	}
	throw new assert.AssertionError({ message: '应当被拒绝' });
};

test('按块读、按块改：其余字节、属性和 Windows 换行不变，改前的版本存进历史', async (t) => {
	const { ops, file, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: '占位' });
	const before = `\uFEFF---\r\ntitle: "项目"\r\n方法: B3LYP # 注\r\n---\r\n\r\n## 方法\r\n\r\n用 B3LYP。\r\n\r\n- [ ] 待办\r\n- [ ] 待办\r\n\r\n| 量 | 值 |\r\n|---|---|\r\n| 能量 |  |\r\n\r\n## 结果\r\n\r\n待补。`;
	writeFileSync(file(slug), before);
	const all = await blocks(slug);
	assert.deepEqual(all.map(({ type }) => type), ['heading', 'paragraph', 'list', 'table', 'heading', 'paragraph']);
	assert.deepEqual((await blocks(slug, { heading: '结果' })).map(({ markdown }) => markdown), ['## 结果', '待补。']);

	const done = await ops.editBlocks({ slug, edits: [
		{ op: 'insert', section: '方法', markdown: '补一段。\n\n又一段。' },
		{ op: 'replace_text', id: all[1]!.id, old: 'B3LYP', new: 'PBE0' },
		{ op: 'replace', id: all[2]!.blocks![1]!.id, markdown: '- [x] 待办' },
	] });
	const after = before.replace('用 B3LYP', '用 PBE0').replace('待办\r\n- [ ] 待办', '待办\r\n- [x] 待办').replace('|  |', '|  |\r\n\r\n补一段。\r\n\r\n又一段。');
	assert.equal(text(slug), after);
	assert.deepEqual((done.edits as Array<{ edit: number; ids: string[]; line?: number }>).map(({ edit, ids, line }) => [edit, ids.length, line]), [[1, 2, 17], [2, 1, 8], [3, 1, 11]]);
	assert.ok(done.revision);
	assert.equal(((await ops.listHistory({ slug })) as unknown[]).length >= 1, true);

	const cell = await ops.setCell({ slug, section: '方法', row: '能量', column: '值', value: '-76.4 | $|E|$' });
	assert.equal(text(slug), after.replace('| 能量 |  |', '| 能量 | -76.4 \\| $\\vert E\\vert $ |'));
	assert.deepEqual([cell.row, cell.column, cell.line], [1, 2, 15]);

	// One wrong: none done.
	const now = text(slug);
	const wrong = await refusal(ops.editBlocks({ slug, edits: [{ op: 'insert', markdown: '不该有' }, { op: 'insert', section: '没有这节', markdown: 'x' }] }));
	assert.equal(wrong.code, 'INVALID_ARGUMENTS');
	assert.equal(text(slug), now);
	assert.equal((await refusal(ops.editBlocks({ slug: 'nowhere', edits: [{ op: 'insert', markdown: 'x' }] }))).code, 'PAGE_NOT_FOUND');
	assert.equal((await refusal(ops.editBlocks({ slug, edits: [] }))).code, 'INVALID_ARGUMENTS');
});

test('写错的键不会悄悄放到页末；几格一起改；同一节有几个表格按次序指', async (t) => {
	const { ops, text } = setUp(t);
	const table = (value: string) => `| 名 | 数 |\n| --- | --- |\n| A | ${value} |\n| B | 2 |\n`;
	const { slug } = await ops.createPage({ title: '键名', slug: 'keys', body: `## 第一节\n\n- 条目一\n\n${table('1')}\n${'隔开。'}\n\n${table('5')}\n## 第二节\n\n尾。\n` });
	const before = text(slug);
	for (const edit of [
		{ op: 'insert', heading: '第一节', markdown: '- 条目三' },
		{ op: 'insert', id: 'bk1', markdown: 'x' },
		{ op: 'insert', section: '第一节', content: 'x', markdown: 'y' },
	]) {
		const wrong = await refusal(ops.editBlocks({ slug, edits: [edit] } as never));
		assert.equal(wrong.code, 'INVALID_ARGUMENTS');
		assert.match(String(wrong.hint), /section/u);
		assert.equal(text(slug), before);
	}
	const now = text(slug);
	assert.equal((await refusal(ops.setCell({ slug, section: '第一节', row: 'A', column: '数', value: '9' }))).code, 'AMBIGUOUS_TARGET');
	const second = await ops.setCell({ slug, section: '第一节', table: '#2', cells: [{ row: 'A', column: '数', value: '50' }, { row: 'B', column: '数', value: '60' }, { row: 'B', column: '名', value: 'C' }] }) as { table: string; cells: Array<{ before: string; line: number }> };
	assert.deepEqual(second.cells.map(({ before: was }) => was), ['5', '2', 'B']);
	assert.equal(text(slug), now.replace('| A | 5 |\n| B | 2 |', '| A | 50 |\n| C | 60 |'));
	assert.equal(text(slug).split('\n')[second.cells[0]!.line - 1], '| A | 50 |');
	// The id given back is the table as it is now.
	await ops.setCell({ slug, table: second.table, row: 'C', column: '数', value: '61' });
	const kept = text(slug);
	assert.match(kept, /\| C \| 61 \|/u);
	// One wrong: none done.
	const wrong = await refusal(ops.setCell({ slug, table: '#1', cells: [{ row: 'A', column: '数', value: '7' }, { row: 'Z', column: '数', value: '8' }] }));
	assert.equal(wrong.code, 'INVALID_ARGUMENTS');
	assert.match(wrong.message, /第 2 格/u);
	assert.equal((await refusal(ops.setCell({ slug, table: '#3', row: 'A', column: '数', value: '7' }))).code, 'INVALID_ARGUMENTS');
	assert.equal((await refusal(ops.setCell({ slug, table: '#1' }))).code, 'INVALID_ARGUMENTS');
	assert.equal(text(slug), kept);
});

test('工具没有的参数会拒绝，不会当没看见', async (t) => {
	const { blog, ops } = setUp(t);
	const run = (name: string, args: object) => OPERATIONS.find((operation) => operation.name === name)!.run(ops as never, args);
	const wrong = await refusal(run('create_page', { title: '空页', slug: 'empty', content: '正文' }));
	assert.equal(wrong.code, 'INVALID_ARGUMENTS');
	assert.match(wrong.message, /content/u);
	assert.match(String(wrong.hint), /body/u);
	assert.equal(existsSync(join(blog, 'empty')), false);
	const { slug } = await run('create_database', { title: '样品', slug: 'samples', columns: [{ name: '量', type: 'number' }] }) as { slug: string };
	assert.equal(slug, 'samples');
	await assert.rejects(run('edit_database', { database: slug, ops: [{ op: 'add_row', title: '甲', values: { 量: 1 } }] }), /values/u);
	const { rowsAdded: added } = await run('edit_database', { database: slug, ops: [{ op: 'add_row', title: '甲', props: { 量: 1 } }] }) as { rowsAdded: string[] };
	const { slug: other } = await run('create_database', { title: '别的', slug: 'other' }) as { slug: string };
	await assert.rejects(run('set_row_props', { database: other, rows: added, props: { 量: 2 } }), /samples/u);
	await run('set_row_props', { database: slug, rows: added, props: { 量: 2 } });
});

test('读过以后别的程序改了页面：各改各的都在；认不准就拒绝并给出候选，拿候选重发就行', async (t) => {
	const { ops, file, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '计划', body: '## 甲\n\n待定\n\n## 乙\n\n写报告' });
	const [, waiting] = await blocks(slug);
	writeFileSync(file(slug), text(slug).replace('写报告', '写完了'));
	await ops.editBlocks({ slug, edits: [{ op: 'insert', after: waiting!.id, markdown: '周五前' }] });
	assert.match(text(slug), /待定\n\n周五前\n\n## 乙\n\n写完了\n$/u);
	writeFileSync(file(slug), text(slug).replace('待定', '定了').replace('写完了', '待定'));
	const refused = await refusal(ops.editBlocks({ slug, edits: [{ op: 'replace', id: waiting!.id, markdown: '下周' }] }));
	assert.equal(refused.code, 'AMBIGUOUS_TARGET');
	assert.deepEqual(refused.candidates.map(({ heading }) => heading), ['乙']);
	await ops.editBlocks({ slug, edits: [{ op: 'replace', id: refused.candidates[0]!.id, markdown: '下周' }] });
	assert.match(text(slug), /## 甲\n\n定了\n\n周五前\n\n## 乙\n\n下周\n$/u);
});

test('去掉子页面的块要写明怎么办；普通页面链接直接去掉', async (t) => {
	const { ops, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: '开头' });
	const { slug: child } = await ops.createPage({ title: '子页', parent: slug });
	const { slug: other } = await ops.createPage({ title: '别的页' });
	await ops.editBlocks({ slug, edits: [{ op: 'insert', markdown: `[别的页](/blog/${other}/)` }] });
	const views = await blocks(slug);
	assert.deepEqual(views.map(({ type, page }) => [type, page]), [['paragraph', undefined], ['child_page', child], ['page_link', other]]);

	const remove = { slug, edits: [{ op: 'delete' as const, id: views[1]!.id }, { op: 'delete' as const, id: views[2]!.id }] };
	const refused = await refusal(ops.editBlocks(remove));
	assert.deepEqual([refused.code, refused.candidates], ['CHILD_PAGE_AFFECTED', [{ slug: child, title: '子页' }]]);
	assert.match(text(slug), new RegExp(child, 'u'));
	const kept = await ops.editBlocks({ ...remove, child_pages: 'keep' });
	assert.deepEqual(kept.childPages, [child]);
	assert.match(text(slug), /---\n\n开头\n$/u);
	assert.equal((await ops.listPages({ parent: slug })).length, 1);

	await ops.editBlocks({ slug, edits: [{ op: 'insert', markdown: `[子页](/blog/${child}/)` }] });
	const gone = await ops.editBlocks({ slug, edits: [{ op: 'delete', id: (await blocks(slug))[1]!.id }], child_pages: 'trash' });
	assert.equal(gone.trashed!.length, 1);
	assert.equal((await ops.listPages({ parent: slug })).length, 0);
	assert.equal((await ops.listTrash()).length, 1);
});

test('移动块：Windows 换行不变；子页面的块在页内移动不用写 child_pages，页面还在原来的上级下面', async (t) => {
	const { ops, file, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: '## 甲\n\n一\n\n## 乙\n\n二' });
	const { slug: child } = await ops.createPage({ title: '子页', parent: slug });
	writeFileSync(file(slug), text(slug).replaceAll('\n', '\r\n'));
	const before = text(slug);
	const link = `[子页](/blog/${child}/)`;
	const views = await blocks(slug);
	const page = views.find(({ type }) => type === 'child_page')!;
	const done = await ops.editBlocks({ slug, edits: [{ op: 'move', id: page.id, section: '甲', at: 'start' }] });
	assert.equal(text(slug), before.replace(`\r\n\r\n${link}`, '').replace('## 甲\r\n\r\n', `## 甲\r\n\r\n${link}\r\n\r\n`));
	assert.equal('childPages' in done, false);
	assert.deepEqual((await ops.listPages({ parent: slug })).map((each) => each.slug), [child]);
	const { ids } = (done.edits as Array<{ ids: string[] }>)[0]!;
	const again = await ops.editBlocks({ slug, edits: [{ op: 'move', id: ids[0]!, at: 'end' }] });
	assert.equal(text(slug), before);
	const same = await ops.editBlocks({ slug, edits: [{ op: 'move', id: (again.edits as Array<{ ids: string[] }>)[0]!.ids[0]!, at: 'end' }] });
	assert.equal((same.edits as Array<{ unchanged?: boolean }>)[0]!.unchanged, true);
	assert.equal(text(slug), before);
	// What the AI is told it may send.
	const { OPERATIONS } = await import('../src/retainnote/ops/operations.mjs');
	const { op, through } = OPERATIONS.find(({ name }) => name === 'edit_blocks')!.input.properties.edits.items.properties;
	assert.ok(op.enum.includes('move') && through);
});

test('拆出去的一节带走脚注和链接定义，原处还在用的留下', async (t) => {
	const { ops, text } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: '开头[^1]。\n\n## 结果\n\n能量[^1][^2]。\n\n## 说明\n\n尾。\n\n[^1]: 注一\n\n[^2]: 注二' });
	const { slug: child } = await ops.splitPage({ slug, heading: '结果' });
	assert.match(text(child), /---\n\n能量\[\^1\]\[\^2\]。\n\n\[\^1\]: 注一\n\n\[\^2\]: 注二\n$/u);
	assert.match(text(slug), /尾。\n\n\[\^1\]: 注一\n$/u);
});

test('长页面按块分几次读，接起来是整页', async (t) => {
	const { ops, text } = setUp(t);
	const body = Array.from({ length: 30 }, (_, at) => `第 ${at} 段${'字'.repeat(40)}`).join('\n\n');
	const { slug } = await ops.createPage({ title: '长', body });
	const read: string[] = [];
	let offset: number | null = 0;
	let times = 0;
	while (offset !== null) {
		const part = await ops.readPage({ slug, blocks: true, offset, limit: 800 }) as unknown as { blocks: View[]; next: number | null; total: number };
		assert.equal(part.total, 30);
		read.push(...part.blocks.map(({ markdown }) => markdown!));
		offset = part.next;
		times += 1;
	}
	assert.ok(times > 3);
	assert.ok(text(slug).endsWith(`${read.join('\n\n')}\n`));
});

test('命令行、MCP、控制树：同样的命令，被拒绝时都带上怎么办和候选', async (t) => {
	const { blog, ops, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: '## 甲\n\n一\n\n## 甲\n\n| a | b |\n|---|---|\n| 1 | 2 |' });
	const cli = (...args: string[]) => {
		const { stdout, stderr } = spawnSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), ...args], { env: process.env, encoding: 'utf8' });
		return stdout ? JSON.parse(stdout) : { failed: JSON.parse(stderr.trim().split('\n').at(-1)!) };
	};
	const [, one] = cli('read-page', '--slug', slug, '--blocks', 'true').blocks as View[];
	cli('edit-blocks', '--slug', slug, '--edits', JSON.stringify([{ op: 'replace', id: one!.id, markdown: '壹' }]));
	assert.equal(cli('set-cell', '--slug', slug, '--row', '1', '--column', 'b', '--value', '3').before, '2');
	assert.match(text(slug), /## 甲\n\n壹\n\n## 甲\n\n\| a \| b \|\n\|---\|---\|\n\| 1 \| 3 \|\n$/u);
	const edits = [{ op: 'insert', section: '甲', markdown: 'x' }];
	const { failed } = cli('edit-blocks', '--slug', slug, '--edits', JSON.stringify(edits));
	assert.deepEqual([failed.code, failed.candidates.length, typeof failed.hint], ['AMBIGUOUS_TARGET', 2, 'string']);

	const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_blocks', arguments: { slug, edits } } };
	const mcp = spawnSync(process.execPath, [join(root, 'bin', 'retainnote-mcp.mjs')], { env: process.env, input: `${JSON.stringify(call)}\n`, encoding: 'utf8', timeout: 30_000 });
	const answer = JSON.parse(mcp.stdout.trim().split('\n').find((line) => JSON.parse(line).id === 1)!);
	assert.equal(answer.result.isError, true);
	assert.deepEqual([answer.result.structuredContent.error.code, answer.result.structuredContent.error.candidates.length], ['AMBIGUOUS_TARGET', 2]);

	const registry = new CapabilityRegistry({ approve: async () => true });
	registry.register(createPagesCapability(new ArticleRepository(blog), ops));
	const refused = await refusal(registry.invoke('pages.edit_blocks', { slug, edits }));
	assert.equal(refused.code, 'AMBIGUOUS_TARGET');
	assert.match(refused.message, /candidates: \[\{"id":"b/u);
	await registry.invoke('pages.edit_blocks', { slug, edits: [{ op: 'insert', markdown: '末尾' }] });
	await registry.invoke('pages.set_cell', { slug, row: '1', column: '1', value: '4' });
	assert.deepEqual((await blocks(slug)).slice(-2).map(({ markdown }) => markdown), ['| a | b |\n|---|---|\n| 4 | 3 |', '末尾']);
});

test('拆出去再并回来：标题里的括号、代码块里的示例、Windows 换行都不坏', async (t) => {
	const { ops, file, text } = setUp(t);
	const { slug } = await ops.createPage({ title: '项目', body: 'x' });
	const body = '开头。\n\n## 结果 [一]\n\n能量。\n\n## 说明\n\n尾。\n'.replaceAll('\n', '\r\n');
	const head = text(slug).slice(0, text(slug).lastIndexOf('---') + 3).replaceAll('\n', '\r\n');
	writeFileSync(file(slug), `${head}\r\n\r\n${body}`);
	const { slug: child } = await ops.splitPage({ slug, heading: '结果 [一]' });
	assert.equal(text(slug), `${head}\r\n\r\n${body.replace('## 结果 [一]\r\n\r\n能量。', `[结果 \\[一\\]](/blog/${child}/)`)}`);
	// An example of the very link, in code, before it.
	writeFileSync(file(slug), text(slug).replace('开头。', `开头。\r\n\r\n\`\`\`md\r\n[x](/blog/${child}/)\r\n\`\`\``));
	await ops.mergePage({ slug: child });
	assert.ok(text(slug).includes(`开头。\r\n\r\n\`\`\`md\r\n[x](/blog/${child}/)\r\n\`\`\`\r\n\r\n## 结果 [一]\r\n\r\n能量。\r\n\r\n## 说明`));
	assert.doesNotMatch(text(slug), /(?<!\r)\n/u);
});

test('move_blocks：移到另一页，脚注、文件、子页面一起走，重名的改名', async (t) => {
	const { blog, ops, text, blocks } = setUp(t);
	const { slug } = await ops.createPage({ title: '源', body: '占位' });
	const { slug: to } = await ops.createPage({ title: '目标', body: '前文[^1]。\n\n## 收集\n\n已有。\n\n[^1]: 目标的注。' });
	const { slug: child } = await ops.createPage({ title: '子页', parent: slug });
	writeFileSync(join(blog, slug, 'img', 'a.png'), 'one');
	writeFileSync(join(blog, to, 'img', 'a.png'), 'two');
	await ops.updatePage({ slug, body: `留下。\n\n## 结果\n\n能量[^1]。\n\n![图](./img/a.png)\n\n[子页](/blog/${child}/)\n\n## 尾声\n\n完。\n\n[^1]: 源的注。` });

	const done = await ops.moveBlocks({ slug, to, heading: '结果', section: '收集' }) as Record<string, unknown>;
	assert.match(text(slug), /留下。\n\n## 尾声\n\n完。\s*$/u);
	assert.match(text(to), /已有。[\s\S]*\n\n## 结果\n\n能量\[\^1-2\]。\n\n!\[图\]\(\.\/img\/a-2\.png\)/u);
	assert.match(text(to), /\[\^1-2\]: 源的注。/u);
	assert.equal(readFileSync(join(blog, to, 'img', 'a-2.png'), 'utf8'), 'one');
	assert.equal(readFileSync(join(blog, to, 'img', 'a.png'), 'utf8'), 'two');
	assert.deepEqual([done.movedPages, done.renamedFiles], [[child], { 'img/a.png': 'img/a-2.png' }]);
	assert.equal(text(to).split('\n')[(done.line as number) - 1], '## 结果');
	assert.equal((await ops.readPage({ slug: child }) as unknown as { properties: { parent: string } }).properties.parent, to);
	assert.equal(((await ops.listHistory({ slug })) as unknown[]).length >= 1, true);

	// Refused, both pages as they were: a page's block under that page itself; the same page; neither said.
	const was = [text(to), text(child)];
	const block = (await blocks(to)).flatMap((each) => [each, ...(each.blocks ?? [])]).find((each) => each.page === child)!;
	await assert.rejects(ops.moveBlocks({ slug: to, to: child, id: block.id }));
	assert.equal((await refusal(ops.moveBlocks({ slug: to, to, id: block.id }))).code, 'INVALID_ARGUMENTS');
	assert.equal((await refusal(ops.moveBlocks({ slug: to, to: child }))).code, 'INVALID_ARGUMENTS');
	assert.equal((await refusal(ops.moveBlocks({ slug: to, to: 'nowhere', heading: '结果' }))).code, 'PAGE_NOT_FOUND');
	assert.deepEqual([text(to), text(child)], was);
});

test('merge_page：和上级重名的脚注改名，各说各的', async (t) => {
	const { ops, text } = setUp(t);
	const { slug } = await ops.createPage({ title: '上级', body: '甲[^1]。\n\n[^1]: 上级的注。' });
	const { slug: child } = await ops.createPage({ title: '下级', parent: slug, body: '乙[^1]。\n\n[^1]: 下级的注。' });
	await ops.mergePage({ slug: child });
	assert.match(text(slug), /甲\[\^1\]。/u);
	assert.match(text(slug), /乙\[\^1-2\]。\n\n\[\^1-2\]: 下级的注。/u);
	assert.match(text(slug), /\[\^1\]: 上级的注。/u);
});
