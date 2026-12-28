import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { createRetainNoteOps } from '../src/retainnote/ops/retainnote-ops.mjs';

// What an AI gives a tool written a little otherwise than it takes: taken as meant where that is one thing, else refused
// with what to do. Never done half and said to be done.

const root = fileURLToPath(new URL('..', import.meta.url));

function setUp(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), 'retainnote-arguments-'));
	mkdirSync(join(base, 'blog'));
	process.env.RETAINNOTE_BLOG_DIR = join(base, 'blog');
	process.env.RETAINNOTE_NOTES_DIR = base;
	t.after(() => {
		rmSync(base, { recursive: true, force: true });
		delete process.env.RETAINNOTE_BLOG_DIR;
		delete process.env.RETAINNOTE_NOTES_DIR;
	});
	const ops = createRetainNoteOps({ root });
	return {
		run: (name: string, args: object): Promise<any> => OPERATIONS.find((operation) => operation.name === name)!.run(ops as never, args) as Promise<any>,
		text: (slug: string) => readFileSync(join(base, 'blog', slug, 'index.md'), 'utf8'),
	};
}

const body = '## 甲\n\n他说“你好，世界”。\n\n## 甲\n\n第二个。\n\n## 数据\n\n| 名 | 数 |\n|---|---|\n| A | 1 |\n';

test('a number, a list, a yes written as words is what it says; what cannot be is refused, the page as it was', async (t) => {
	const { run, text } = setUp(t);
	await run('create_page', { title: '页', slug: 'page', body });
	await run('set_cell', { slug: 'page', row: 1, column: '数', value: 5 });
	assert.match(text('page'), /\| A \| 5 \|/u);
	await run('update_page', { slug: 'page', tags: '化学,实验' });
	assert.match(text('page'), /tags: \[.*化学.*实验.*\]/u);
	await run('edit_blocks', { slug: 'page', edits: JSON.stringify([{ op: 'insert', section: '数据', markdown: '尾。' }]) });
	assert.match(text('page'), /尾。\n$/u);
	assert.equal((await run('read_page', { slug: 'page', limit: '200', lines: 'true' })).firstLine, 1);

	const before = text('page');
	for (const args of [{ tags: { 化学: true } }, { body: ['x'] }, { props: '甲' }]) {
		await assert.rejects(run('update_page', { slug: 'page', ...args }), { code: 'INVALID_ARGUMENTS' });
	}
	await assert.rejects(run('edit_page', { slug: 'page', edits: [{ old: '第二个。', new: 'x', replace_all: true }] }), { code: 'INVALID_ARGUMENTS', message: /replace_all/u });
	assert.equal(text('page'), before);
});

test('words not found for their quotes alone: said as the page has them; a heading with its ## is that heading, one of several said to be', async (t) => {
	const { run } = setUp(t);
	await run('create_page', { title: '页', slug: 'page', body });
	await assert.rejects(run('edit_page', { slug: 'page', old: '他说"你好,世界"。', new: 'x' }), (error: any) => {
		assert.equal(error.code, 'TEXT_NOT_FOUND');
		assert.deepEqual(error.candidates, [{ text: '他说“你好，世界”。' }]);
		return true;
	});
	await assert.rejects(run('edit_page', { slug: 'page', old: '没有的话', new: 'x' }), (error: any) => error.code === 'TEXT_NOT_FOUND' && error.candidates === undefined);
	assert.match((await run('read_page', { slug: 'page', heading: '## 数据' })).source, /^## 数据/u);
	const first = await run('read_page', { slug: 'page', heading: '甲' });
	assert.equal(first.sameHeading.length, 1);
	assert.ok(first.sameHeading[0] > first.firstLine);
	await assert.rejects(run('read_page', { slug: 'page', heading: '没有' }), (error: any) => error.candidates.some(({ heading }: any) => heading === '数据'));
});

test('a database read with a sort or a condition written otherwise is refused, not sorted the other way round', async (t) => {
	const { run } = setUp(t);
	await run('create_database', { title: '样品', slug: 'db', columns: [{ name: '量', type: 'number' }] });
	await run('edit_database', { database: 'db', ops: [1, 3, 2].map((value) => ({ op: 'add_row', title: `样 ${value}`, props: { 量: value } })) });
	const read = async (args: object) => (await run('read_database', { database: 'db', ...args })).rows.map((row: any) => row.props.量);
	assert.deepEqual(await read({ sort: [{ column: '量', dir: 'desc' }] }), [3, 2, 1]);
	assert.deepEqual(await read({ sort: [{ column: '量' }] }), [1, 2, 3]);
	await assert.rejects(read({ sort: [{ column: '量', direction: 'desc' }] }), /dir/u);
	await assert.rejects(read({ sort: [{ column: '量', dir: 'down' }] }), /dir/u);
	await assert.rejects(read({ where: [{ column: '量', operator: '>', value: 2 }] }), /operator/u);
	assert.deepEqual(await read({ where: [{ column: '量', op: '>', value: 1 }], sort: [{ column: '量', dir: 'asc' }] }), [2, 3]);
});
