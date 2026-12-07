import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { readConfig, writeConfig } from '@blog/database/config.ts';
import { ArticleHistory } from './article-history.mjs';
import { ArticleRepository } from './article-repository.mjs';
import { BlogWatcher } from './blog-watcher.mjs';
import { Databases } from './databases.mjs';
import { AiColumns, BODY_MOST, cellOf } from './ai-columns.mjs';
import { askCheap, cheapReady, noCheapSaid } from '../ai/cheap-model.mjs';

// AI 列: a database's column whose cells the cheap model fills (ai-columns.mjs), on a blog of the test's own; the model a
// stand-in (`ask`), never a real service.

const COLUMNS = [
	{ name: '年份', type: 'number' },
	{ name: '标签', type: 'multi', options: ['综述'] },
	{ name: '别的 AI', type: 'ai', prompt: '别管' },
	{ name: '结论', type: 'ai', prompt: '用一句话总结这篇文献的结论' },
];

/**
 * A blog with a database of papers (`papers`): a row with a title, values and a long text; one already filled; one with
 * nothing in it. `answer(content)`: what the stand-in model says (a promise: it waits); what it was asked is in `asked`.
 */
async function papers(t, { answer = (content) => `结论：${/标题：(.*)/u.exec(content)?.[1]}`, ready = true, columns = COLUMNS, wait = 20, atOnce } = {}) {
	const project = await mkdtemp(join(tmpdir(), 'retainnote-ai-columns-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const blogRoot = join(project, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(project, 'settings.json');
	await writeFile(settingsFile, '{}');
	const articles = new ArticleRepository(blogRoot);
	const history = new ArticleHistory(blogRoot);
	const databases = new Databases({ articles, history });
	await databases.create({ slug: 'papers', title: '文献', config: { columns } });
	await databases.addRow('papers', { slug: 'p1', title: '水的结构', props: { 年份: 2024, 标签: ['综述'], 别的: 'x', '别的 AI': '不该给它看' }, body: `正文开头。${'很长'.repeat(BODY_MOST)}正文结尾。` });
	await databases.addRow('papers', { slug: 'p2', title: '冰的相变', props: { 结论: '早就填好的' } });
	await databases.addRow('papers', { slug: 'p3', title: '' });
	const asked = [];
	const events = [];
	const aiColumns = new AiColumns({
		databases,
		articles,
		settingsFile,
		wait,
		...(atOnce ? { atOnce } : {}),
		cheap: {
			ready: () => (ready ? { ready: true, label: '假模型 · fake', why: null } : { ready: false, label: '', why: 'no-key' }),
			ask: async (_settings, { system, content, signal }) => {
				asked.push({ system, content });
				return answer(content, signal);
			},
			noneSaid: noCheapSaid,
		},
	});
	aiColumns.subscribe((event) => events.push(event));
	t.after(() => aiColumns.close());
	const props = async (slug) => (await databases.rows('papers')).find((row) => row.slug === slug)?.props;
	return { blogRoot, articles, history, databases, aiColumns, asked, events, props };
}

test('填空白行: the empty cells filled from the row’s title, other values and text (cut short); not the other AI columns, not a row with nothing in it', async (t) => {
	const { aiColumns, asked, events, props, history } = await papers(t);
	const { count } = await aiColumns.fill('papers', { column: '结论', scope: 'empty' });
	assert.equal(count, 2, 'p1, p3: p2 has one');
	await aiColumns.idle();
	assert.equal(asked.length, 1, 'p3 has nothing to go on: not asked');
	const [{ system, content }] = asked;
	assert.match(system, /只输出这一格的值/u);
	assert.match(content, /^标题：水的结构$/mu);
	assert.match(content, /^年份：2024$/mu);
	assert.match(content, /^标签：综述$/mu);
	assert.doesNotMatch(content, /不该给它看|别的 AI/u);
	assert.match(content, /正文开头/u);
	assert.doesNotMatch(content, /正文结尾/u, 'the text cut at BODY_MOST');
	assert.match(content, /这一列（结论）的要求：用一句话总结这篇文献的结论$/u);
	assert.equal((await props('p1')).结论, '结论：水的结构');
	assert.equal((await props('p2')).结论, '早就填好的');
	assert.equal((await props('p3')).结论, undefined);
	// Written as the table writes a cell: the text before it kept as a version.
	assert.ok((await history.list('p1')).length >= 1);
	assert.deepEqual(events.filter((event) => event.row === 'p1').map((event) => event.state), ['queued', 'running', 'done']);
	assert.equal(events.find((event) => event.state === 'done').value, '结论：水的结构');
	assert.deepEqual(events.filter((event) => event.row === 'p3').map((event) => event.state), ['queued', 'running', 'idle']);
});

test('全部重新生成: every row asked again, the one filled by hand too; the instruction as typed now when given', async (t) => {
	const { aiColumns, asked, props } = await papers(t);
	await aiColumns.fill('papers', { column: '结论', scope: 'all', prompt: '一个词' });
	await aiColumns.idle();
	assert.equal(asked.length, 2);
	assert.ok(asked.every((each) => each.content.endsWith('这一列（结论）的要求：一个词')));
	assert.equal((await props('p2')).结论, '结论：冰的相变');
	// One row's ↻.
	await aiColumns.fill('papers', { column: '结论', scope: 'rows', rows: ['p2'] });
	await aiColumns.idle();
	assert.equal(asked.length, 3);
});

test('refused before anything is asked: no model (去填 key), no instruction, not an AI column, not a database', async (t) => {
	const none = await papers(t, { ready: false });
	await assert.rejects(none.aiColumns.fill('papers', { column: '结论' }), (error) => error.statusCode === 409 && error.code === 'no-model' && /便宜的模型/u.test(error.message));
	assert.equal((await none.aiColumns.status('papers')).model.ready, false);
	const { aiColumns, asked } = await papers(t, { columns: [{ name: '结论', type: 'ai' }, { name: '年份', type: 'number' }] });
	await assert.rejects(aiColumns.fill('papers', { column: '结论' }), /先写上要 AI 填什么/u);
	await assert.rejects(aiColumns.fill('papers', { column: '年份', prompt: 'x' }), /不是 AI 列/u);
	await assert.rejects(aiColumns.fill('p1', { column: '结论', prompt: 'x' }), /不是数据库/u);
	assert.equal(asked.length, 0);
});

test('the cheap model asked for real (askCheap): no model chosen says where to choose one', async (t) => {
	const { databases, articles, blogRoot } = await papers(t);
	const settingsFile = join(blogRoot, '..', 'settings.json');
	const aiColumns = new AiColumns({ databases, articles, settingsFile, cheap: { ask: askCheap, ready: cheapReady, noneSaid: noCheapSaid }, fetch: () => assert.fail('no service is asked') });
	await assert.rejects(aiColumns.fill('papers', { column: '结论' }), /设置 › 自动帮你做 › 便宜的模型/u);
});

test('three at a time; 停止 drops those not begun and gives up on those being asked, nothing written', async (t) => {
	let now = 0;
	let most = 0;
	const { aiColumns, databases, events, props } = await papers(t, {
		answer: (_content, signal) =>
			new Promise((_done, fail) => {
				now += 1;
				most = Math.max(most, now);
				signal.addEventListener('abort', () => {
					now -= 1;
					fail(signal.reason);
				});
			}),
	});
	for (const n of [4, 5, 6, 7]) await databases.addRow('papers', { slug: `p${n}`, title: `第 ${n} 篇` });
	const { count } = await aiColumns.fill('papers', { column: '结论', scope: 'all' });
	assert.equal(count, 7);
	// Three being asked, and p3 (nothing to go on) done with, however busy the machine.
	while (now < 3 || !events.some((event) => event.row === 'p3' && event.state === 'idle')) await new Promise((done) => setTimeout(done, 5));
	await new Promise((done) => setTimeout(done, 30));
	assert.equal(most, 3);
	const shown = await aiColumns.status('papers');
	assert.equal(shown.cells.filter((cell) => cell.state === 'running').length, 3);
	assert.equal(shown.cells.filter((cell) => cell.state === 'queued').length, 3);
	assert.equal(aiColumns.cancel('papers', '结论').cancelled, 6);
	await aiColumns.idle();
	assert.equal(most, 3);
	assert.equal((await aiColumns.status('papers')).cells.length, 0);
	assert.equal((await props('p2')).结论, '早就填好的');
	assert.equal(events.filter((event) => event.state === 'done').length, 0);
	assert.equal(events.filter((event) => event.state === 'idle').length, 7);
});

test('a row the model fails on says why (and stays so in status); the others go on; a model that refuses all stops the rest', async (t) => {
	const { aiColumns, databases, events, props } = await papers(t, {
		answer: (content) => {
			if (content.includes('水的结构')) throw new Error('DeepSeek 500: 服务器忙');
			return '好';
		},
	});
	await aiColumns.fill('papers', { column: '结论', scope: 'all' });
	await aiColumns.idle();
	assert.equal(events.find((event) => event.state === 'error')?.error, 'DeepSeek 500: 服务器忙');
	assert.equal((await props('p2')).结论, '好');
	assert.deepEqual((await aiColumns.status('papers')).cells, [{ column: '结论', row: 'p1', state: 'error', error: 'DeepSeek 500: 服务器忙' }]);
	// Asked again, failed again; then typed in by hand: the error let be.
	await aiColumns.fill('papers', { column: '结论', scope: 'rows', rows: ['p1'], prompt: '另一种' });
	await aiColumns.idle();
	assert.equal((await aiColumns.status('papers')).cells.length, 1);
	await databases.setValues('p1', [{ column: '结论', type: 'ai', value: '手写的' }]);
	assert.deepEqual((await aiColumns.status('papers')).cells, []);

	const refused = await papers(t, { atOnce: 1, answer: () => Promise.reject(new Error('DeepSeek 401: invalid x-api-key')) });
	await refused.databases.addRow('papers', { slug: 'p4', title: '第四篇' });
	await refused.aiColumns.fill('papers', { column: '结论', scope: 'all' });
	await refused.aiColumns.idle();
	assert.equal(refused.asked.length, 1, 'not asked again for the rest');
	assert.equal(refused.events.filter((event) => event.state === 'error').length, 1);
});

test('what the AI said made a cell: one line, no quotes around it, cut short', () => {
	assert.equal(cellOf('  「水在 4 ℃ 最密」\n'), '水在 4 ℃ 最密');
	assert.equal(cellOf('第一行\n第二行'), '第一行 第二行');
	assert.equal(cellOf('x'.repeat(3000)).length, 2000);
	assert.equal(cellOf(''), '');
});

test('自动更新: a row added or its other values changed is filled again once it stays so; its own writes, the cell typed over and the text typed ask nothing', async (t) => {
	const columns = COLUMNS.map((column) => (column.name === '结论' ? { ...column, auto: true } : column));
	// Waiting long enough that two writes one after another are one change, however busy the machine.
	const { blogRoot, aiColumns, databases, articles, asked, props } = await papers(t, { columns, wait: 400 });
	const watcher = new BlogWatcher(blogRoot, { delay: 10 });
	t.after(() => watcher.close());
	aiColumns.watch(watcher);
	const settled = async () => {
		// The watcher's news gathered, the row's wait, the asking.
		await new Promise((done) => setTimeout(done, 150));
		await aiColumns.idle();
	};
	await settled();
	assert.equal(asked.length, 0, 'nothing asked for the rows as they were');

	await databases.setValues('p1', [{ column: '年份', type: 'number', value: 2025 }]);
	await databases.setValues('p1', [{ column: '年份', type: 'number', value: 2026 }]);
	await settled();
	assert.equal(asked.length, 1, 'two changes in a row: asked once');
	assert.match(asked[0].content, /^年份：2026$/mu);
	assert.equal((await props('p1')).结论, '结论：水的结构');
	// Its own write was news too: nothing more asked.
	await settled();
	assert.equal(asked.length, 1);

	// Typed over by hand: kept, nothing asked.
	await databases.setValues('p1', [{ column: '结论', type: 'ai', value: '我自己写的' }]);
	await settled();
	assert.equal(asked.length, 1);
	assert.equal((await props('p1')).结论, '我自己写的');
	// The other AI column, the row's text: not what it is made of.
	await databases.setValues('p1', [{ column: '别的 AI', type: 'ai', value: '变了' }]);
	const { source, revision } = await articles.read('p1');
	await articles.save('p1', { source: `${source}\n又写了一段。\n`, expectedRevision: revision });
	await settled();
	assert.equal(asked.length, 1);

	// A row added: once it has a title.
	await databases.addRow('papers', { slug: 'p9', title: '' });
	await settled();
	assert.equal(asked.length, 1);
	await databases.setTitle('p9', '新加的一篇');
	await settled();
	assert.equal(asked.length, 2);
	assert.equal((await props('p9')).结论, '结论：新加的一篇');

	// 自动更新 turned off: changes ask nothing.
	const { config } = await databases.info('papers');
	await databases.setConfig('papers', { ...config, columns: config.columns.map(({ auto: _, ...column }) => column) });
	await settled();
	await databases.setTitle('p9', '又改了标题');
	await settled();
	assert.equal(asked.length, 2);
	assert.match(await readFile(join(blogRoot, 'papers', 'index.md'), 'utf8'), /"prompt": "用一句话总结这篇文献的结论"/u);
});

test('自动更新 turned on later: from then on, the rows as they were then not asked', async (t) => {
	const { blogRoot, aiColumns, databases, asked } = await papers(t, { wait: 400 });
	const watcher = new BlogWatcher(blogRoot, { delay: 10 });
	t.after(() => watcher.close());
	aiColumns.watch(watcher);
	const settled = async () => {
		await new Promise((done) => setTimeout(done, 150));
		await aiColumns.idle();
	};
	await databases.setTitle('p2', '冰的相变（改）');
	await settled();
	assert.equal(asked.length, 0, 'off: nothing');
	const { config } = await databases.info('papers');
	const on = readConfig(writeConfig({ ...config, columns: config.columns.map((column) => (column.name === '结论' ? { ...column, auto: true } : column)) }));
	await databases.setConfig('papers', on);
	await settled();
	assert.equal(asked.length, 0, 'turned on: the rows as they are now remembered, not asked');
	await databases.setTitle('p2', '冰的相变（再改）');
	await settled();
	assert.equal(asked.length, 1);
});
