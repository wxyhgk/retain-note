import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readConfig } from '@blog/database/config.ts';
import { checkedValue, pickedRows, plannedEdits } from './database-tools.mjs';

// A database as an AI reads and changes it: read_database, set_row_props, edit_database (ops/retainnote-ops.mjs), on a
// blog of the test's own; and what they are worked out by (database-tools.mjs).

const root = fileURLToPath(new URL('../../../../', import.meta.url));

function temporaryBlog(t) {
	const blog = mkdtempSync(join(tmpdir(), 'retainnote-db-tools-'));
	const notes = mkdtempSync(join(tmpdir(), 'retainnote-db-tools-notes-'));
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

/** A blog with a project page showing a database of calculations, three rows. */
async function calculations(t) {
	const blog = temporaryBlog(t);
	const { createRetainNoteOps } = await import('../../ops/retainnote-ops.mjs');
	const ops = createRetainNoteOps({ root });
	const { slug: project } = await ops.createPage({ title: '项目' });
	const { slug: database } = await ops.createDatabase({
		title: '计算记录',
		parent: project,
		columns: [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0'] }, { name: '能量', type: 'number' }, { name: '收敛', type: 'checkbox' }, { name: '日期', type: 'date' }, { name: '标签', type: 'multi', options: ['溶剂'] }],
	});
	const rows = {};
	for (const [title, props] of [['H2O', { 方法: 'B3LYP', 能量: -76.4, 收敛: true, 日期: '2026-12-01' }], ['NH3', { 方法: 'PBE0', 能量: -56.5 }], ['CH4', { 方法: 'B3LYP', 能量: -40.5, 标签: ['溶剂'] }]]) {
		rows[title] = (await ops.createPage({ title, parent: database, props })).slug;
	}
	const page = (slug) => readFileSync(join(blog, slug, 'index.md'), 'utf8');
	const history = (slug) => {
		try {
			return readdirSync(join(blog, slug, 'ai', 'history')).length;
		} catch {
			return 0;
		}
	};
	return { blog, ops, project, database, rows, page, history };
}

test('read_database: its columns, views and rows; picked out by conditions, ordered, found, a part at a time; a page showing it names it', async (t) => {
	const { ops, project, database, rows } = await calculations(t);
	const all = await ops.readDatabase({ database });
	assert.equal(all.title, '计算记录');
	assert.deepEqual(all.columns.map((column) => `${column.name}:${column.type}`), ['方法:select', '能量:number', '收敛:checkbox', '日期:date', '标签:multi']);
	assert.deepEqual(all.views, [{ name: '表格', type: 'table' }]);
	assert.equal(all.total, 3);
	// In the tree's order: by title, none numbered.
	assert.deepEqual(all.rows.map((row) => row.title), ['CH4', 'H2O', 'NH3']);
	assert.deepEqual(all.rows[1], { slug: rows.H2O, title: 'H2O', props: { 方法: 'B3LYP', 能量: -76.4, 收敛: true, 日期: '2026-12-01' } });

	// The page it is shown in names it.
	assert.equal((await ops.readDatabase({ database: project })).database, database);
	await assert.rejects(ops.readDatabase({ database: rows.H2O }), /不是数据库页面/u);
	await assert.rejects(ops.readDatabase({ database: 'nothing-here' }), /没有文件夹名/u);

	const titles = async (asked) => (await ops.readDatabase({ database, ...asked })).rows.map((row) => row.title);
	assert.deepEqual(await titles({ where: [{ column: '能量', op: '<', value: -50 }] }), ['H2O', 'NH3']);
	assert.deepEqual(await titles({ where: [{ column: '方法', op: '=', value: 'B3LYP' }, { column: '能量', op: 'gt', value: -50 }] }), ['CH4']);
	assert.deepEqual(await titles({ where: [{ column: '收敛', op: 'checked', value: true }] }), ['H2O']);
	assert.deepEqual(await titles({ where: [{ column: '日期', op: '为空' }] }), ['CH4', 'NH3']);
	assert.deepEqual(await titles({ where: [{ column: '标题', op: 'contains', value: 'h' }] }), ['CH4', 'H2O', 'NH3']);
	assert.deepEqual(await titles({ where: [{ column: '标签', op: 'any', value: ['溶剂'] }] }), ['CH4']);
	assert.deepEqual(await titles({ sort: [{ column: '能量', dir: 'asc' }] }), ['H2O', 'NH3', 'CH4']);
	assert.deepEqual(await titles({ sort: [{ column: '能量', dir: 'desc' }] }), ['CH4', 'NH3', 'H2O']);
	assert.deepEqual(await titles({ query: 'pbe0' }), ['NH3']);
	const first = await ops.readDatabase({ database, limit: 2 });
	assert.deepEqual([first.rows.length, first.next], [2, 2]);
	const rest = await ops.readDatabase({ database, limit: 2, offset: first.next });
	assert.deepEqual([rest.rows.map((row) => row.title), rest.next], [['NH3'], undefined]);
	await assert.rejects(ops.readDatabase({ database, where: [{ column: '温度', op: '=', value: 1 }] }), /没有列「温度」/u);
	await assert.rejects(ops.readDatabase({ database, where: [{ column: '收敛', op: 'gt', value: 1 }] }), /不能用 gt/u);
	await assert.rejects(ops.readDatabase({ database, view: '看板' }), /没有视图「看板」：有 表格/u);
});

test('a view’s filters and order, as the table shows it', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select' }, { name: '能量', type: 'number' }], views: [{ id: 'aaaaaa', name: '全部', type: 'table' }, { id: 'bbbbbb', name: '只看 B3LYP', type: 'table', filter: [{ column: '方法', op: 'any', value: ['B3LYP'] }], sorts: [{ column: '能量', dir: 'desc' }] }] }));
	const rows = [
		{ slug: 'a', title: 'H2O', icon: '', props: { 方法: 'B3LYP', 能量: -76.4 } },
		{ slug: 'b', title: 'NH3', icon: '', props: { 方法: 'PBE0', 能量: -56.5 } },
		{ slug: 'c', title: 'CH4', icon: '', props: { 方法: 'B3LYP', 能量: -40.5 } },
	];
	const picked = pickedRows(rows, config, { view: '只看 B3LYP' });
	assert.equal(picked.view, '只看 B3LYP');
	assert.deepEqual(picked.rows.map((row) => row.slug), ['c', 'a']);
	assert.deepEqual(pickedRows(rows, config, { view: 'bbbbbb', sort: [{ column: '能量' }] }).rows.map((row) => row.slug), ['a', 'c']);
	assert.deepEqual(pickedRows(rows, config, { view: 'bbbbbb', where: [{ column: '能量', op: '<', value: -50 }] }).rows.map((row) => row.slug), ['a']);
	assert.equal(pickedRows(rows, config, { limit: 1000 }).rows.length, 3);
});

test('a value checked against its column: numbers, boxes, dates, choices (a new one said), words', () => {
	const ok = (type, value, options) => checkedValue({ name: '列', type, options }, value);
	assert.deepEqual(ok('number', '-76.41'), { value: -76.41, added: [] });
	assert.deepEqual(ok('number', '1,200'), { value: 1200, added: [] });
	assert.throws(() => ok('number', 'abc'), /「列」是数字列，"abc" 不行/u);
	assert.throws(() => ok('number', true), /数字/u);
	assert.deepEqual(ok('checkbox', 'false'), { value: false, added: [] });
	assert.throws(() => ok('checkbox', 'yes'), /勾选/u);
	assert.deepEqual(ok('date', '2026-02-28'), { value: '2026-02-28', added: [] });
	assert.throws(() => ok('date', '2026-02-30'), /日期/u);
	assert.throws(() => ok('date', '12/05/2026'), /日期/u);
	assert.deepEqual(ok('select', 'B3LYP', ['B3LYP']), { value: 'B3LYP', added: [] });
	assert.deepEqual(ok('select', 'wB97X', ['B3LYP']), { value: 'wB97X', added: ['wB97X'] });
	assert.throws(() => ok('select', ['a']), /单选/u);
	assert.deepEqual(ok('multi', '溶剂，气相', ['溶剂']), { value: ['溶剂', '气相'], added: ['气相'] });
	assert.deepEqual(ok('text', 42), { value: '42', added: [] });
	assert.throws(() => ok('url', { href: 'x' }), /网址/u);
	for (const nothing of [null, '', []]) assert.deepEqual(ok('number', nothing), { value: null, added: [] });
});

test('set_row_props: values set in several rows at once as the table writes a cell (history kept); one wrong value, no row changed', async (t) => {
	const { ops, database, rows, page, history } = await calculations(t);
	const before = history(rows.H2O);
	const done = await ops.setRowProps({ rows: [rows.H2O, rows.NH3], props: { 方法: 'wB97X', 收敛: true, 日期: '2026-12-05' } });
	assert.deepEqual(done.optionsAdded, { 方法: ['wB97X'] });
	assert.match(page(rows.H2O), /^props: \{ "方法": "wB97X", "能量": -76\.4, "收敛": true, "日期": "2026-12-05" \}$/mu);
	assert.match(page(rows.NH3), /^props: \{ "方法": "wB97X", "能量": -56\.5, "收敛": true, "日期": "2026-12-05" \}$/mu);
	assert.ok(history(rows.H2O) > before, 'kept in its history first');
	assert.deepEqual((await ops.readDatabase({ database })).columns[0].options, ['B3LYP', 'PBE0', 'wB97X']);

	// Taken away: null, a box false; the title of one row.
	await ops.setRowProps({ rows: [rows.H2O], props: { 日期: null, 收敛: false }, title: '水' });
	assert.match(page(rows.H2O), /^props: \{ "方法": "wB97X", "能量": -76\.4 \}$/mu);
	assert.match(page(rows.H2O), /^title: '水'$/mu);

	// Refused, nothing written.
	const was = [page(rows.H2O), page(rows.NH3)];
	await assert.rejects(ops.setRowProps({ rows: [rows.H2O, rows.NH3], props: { 方法: 'PBE0', 能量: '很低' } }), /「能量」是数字列/u);
	await assert.rejects(ops.setRowProps({ rows: [rows.H2O], props: { 温度: 300 } }), /没有列「温度」/u);
	await assert.rejects(ops.setRowProps({ rows: [rows.H2O, rows.NH3], title: 'x' }), /只能在改一行时给/u);
	await assert.rejects(ops.setRowProps({ rows: [rows.H2O, database] }), /同一个数据库|不是数据库的行|要给 props/u);
	await assert.rejects(ops.setRowProps({ rows: [database], props: { 方法: 'PBE0' } }), /不是数据库的行/u);
	assert.deepEqual([page(rows.H2O), page(rows.NH3)], was);

	// From the command line: the rows split by commas, the values as JSON.
	execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'set-row-props', '--rows', `${rows.H2O},${rows.CH4}`, '--props', '{"能量": "-1"}'], { env: process.env, encoding: 'utf8' });
	assert.match(page(rows.CH4), /"能量": -1\b/u);
});

test('edit_database: columns added, renamed (views and values with them), retyped, taken away; choices, its name; rows added and trashed; one wrong step, nothing changed', async (t) => {
	const { ops, database, rows, page, history } = await calculations(t);
	const before = page(database);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'add_column', name: '温度', type: 'number' }, { op: 'rename_column', column: '没有', name: 'x' }] }), /第 2 步（rename_column）不行，什么都没改：数据库没有列「没有」/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'add_column', name: '方法', type: 'text' }] }), /已经有一列叫「方法」/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'add_column', name: '标题' }] }), /不能当列名/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'set_type', column: '能量', type: 'float' }] }), /没有这种列/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'add_row', title: 'x', props: { 能量: 'abc' } }] }), /第 1 步（add_row）/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'remove_row', row: database }] }), /不是这个数据库的行/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'fly' }] }), /不认识的步骤/u);
	await assert.rejects(ops.editDatabase({ database, ops: [] }), /至少一步/u);
	assert.equal(page(database), before);
	assert.equal((await ops.readDatabase({ database })).total, 3);

	const historyBefore = history(rows.H2O);
	const done = await ops.editDatabase({
		database,
		ops: [
			{ op: 'add_column', name: '温度', type: 'number', after: '方法' },
			{ op: 'rename_column', column: '能量', name: 'E (Hartree)' },
			{ op: 'set_type', column: '收敛', type: 'text' },
			{ op: 'remove_column', column: '日期' },
			{ op: 'add_options', column: '标签', options: ['气相'] },
			{ op: 'rename', title: '计算' },
			{ op: 'add_row', title: 'CO2', props: { 方法: 'M06-2X', 温度: 298.15, 'E (Hartree)': '-188.5', 标签: ['气相'] } },
			{ op: 'remove_row', row: rows.NH3 },
		],
	});
	assert.equal(done.done.length, 8);
	assert.deepEqual(done.columns.map((column) => `${column.name}:${column.type}`), ['方法:select', '温度:number', 'E (Hartree):number', '收敛:text', '标签:multi']);
	assert.deepEqual(done.columns[0].options, ['B3LYP', 'PBE0', 'M06-2X']);
	assert.deepEqual(done.columns[4].options, ['溶剂', '气相']);
	assert.equal(done.trashed.length, 1);
	const read = await ops.readDatabase({ database });
	assert.equal(read.title, '计算');
	assert.deepEqual(read.rows.map((row) => [row.title, row.props]), [
		['CH4', { 方法: 'B3LYP', 'E (Hartree)': -40.5, 标签: ['溶剂'] }],
		['H2O', { 方法: 'B3LYP', 'E (Hartree)': -76.4, 收敛: 'true' }],
		['CO2', { 方法: 'M06-2X', 温度: 298.15, 'E (Hartree)': -188.5, 标签: ['气相'] }],
	]);
	assert.ok(history(rows.H2O) > historyBefore, 'each row kept in its history first');
	assert.ok((await ops.listTrash()).some((entry) => entry.slug === rows.NH3 || String(entry.trashed ?? entry.name ?? '').includes(rows.NH3)));
	assert.equal(done.rowsAdded.length, 1);
	assert.match(page(done.rowsAdded[0]), /^parent: /mu);
});

test('edit steps worked out: a column renamed in every view; taken away and named again, its old values not the new one’s; names swapped, refused', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: 'A', type: 'number' }, { name: 'B', type: 'text' }], views: [{ id: 'aaaaaa', name: '全部', type: 'table', sorts: [{ column: 'A', dir: 'asc' }], hidden: ['B'] }, { id: 'bbbbbb', name: '筛', type: 'table', filter: [{ column: 'A', op: 'gt', value: '1' }] }] }));
	const rows = [{ slug: 'r', title: 'r', icon: '', props: { A: 1, B: 'x' } }];
	const renamed = plannedEdits(config, rows, [{ op: 'rename_column', column: 'A', name: 'C' }, { op: 'rename_column', column: 'C', name: 'D' }]);
	assert.deepEqual(renamed.renames, { A: 'D' });
	assert.deepEqual(renamed.config.views.map((view) => [view.sorts, view.filter]), [[[{ column: 'D', dir: 'asc' }], []], [[], [{ column: 'D', op: 'gt', value: '1' }]]]);
	assert.deepEqual(renamed.config.views[0].hidden, ['B']);

	const again = plannedEdits(config, rows, [{ op: 'remove_column', column: 'A' }, { op: 'add_column', name: 'A', type: 'date' }]);
	assert.deepEqual([again.removed, again.renames, again.types], [['A'], {}, {}]);
	// The views' settings of a column taken away: gone with it.
	assert.deepEqual(again.config.views.map((view) => [view.sorts, view.filter]), [[[], []], [[], []]]);

	const moved = plannedEdits(config, rows, [{ op: 'remove_column', column: 'B' }, { op: 'rename_column', column: 'A', name: 'B' }, { op: 'set_type', column: 'B', type: 'select' }]);
	assert.deepEqual([moved.removed, moved.renames, moved.types], [['B'], { A: 'B' }, { B: 'select' }]);
	// To choices: those the rows have.
	assert.deepEqual(moved.config.columns, [{ name: 'B', type: 'select', options: ['1'] }]);

	assert.throws(() => plannedEdits(config, rows, [{ op: 'rename_column', column: 'A', name: 'T' }, { op: 'rename_column', column: 'B', name: 'A' }, { op: 'rename_column', column: 'T', name: 'B' }]), /互换/u);
});
