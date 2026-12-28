import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { definitionText } from '@blog/database/blocks.mjs';
import { keptViews, readConfig } from '@blog/database/config.ts';
import { checkedValue, described, pickedRows, plannedEdits } from './database-tools.mjs';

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

/** The database's settings as the RetainNote reads them from its page (the same reader the table uses). */
const settings = (text) => readConfig(definitionText(text));

test('edit_database: views added, changed, taken away, as the RetainNote reads them; steps of one batch see the columns as they are by then', async (t) => {
	const { ops, database, page, history } = await calculations(t);
	const before = history(database);
	const done = await ops.editDatabase({
		database,
		ops: [
			{ op: 'add_view', name: '收敛的', where: [{ column: '收敛', op: 'checked', value: true }, { column: '能量', op: '<', value: '-50' }, { column: '日期', op: '>', value: '2026-01-01' }], sort: [{ column: '能量', dir: 'desc' }], group: '方法', columns: ['方法', '能量'], wrap: ['标题', '方法'], widths: { 标题: 300, 方法: 120 }, calcs: { 能量: 'average' }, openAs: 'page' },
			{ op: 'add_view', name: '按方法', type: 'board', group: '方法', hidden: ['日期'], after: '表格' },
			{ op: 'add_column', name: '图', type: 'url' },
			{ op: 'add_view', name: '图库', type: 'gallery', cover: { column: '图' }, cardSize: 'large' },
		],
	});
	assert.equal(done.done.length, 4);
	assert.ok(history(database) > before, 'the settings before kept in its history');
	const views = settings(page(database)).views;
	assert.deepEqual(views.map((view) => [view.name, view.type]), [['', 'table'], ['按方法', 'board'], ['收敛的', 'table'], ['图库', 'gallery']]);
	assert.equal(new Set(views.map((view) => view.id)).size, 4);
	assert.deepEqual([views[1].group, views[1].hidden], ['方法', ['日期']]);
	const { id, ...kept } = views[2];
	assert.match(id, /^[a-z0-9]{6}$/u);
	assert.deepEqual(kept, {
		name: '收敛的', type: 'table', filter: [{ column: '收敛', op: 'checked', value: 'true' }, { column: '能量', op: 'lt', value: '-50' }, { column: '日期', op: 'after', value: '2026-01-01' }],
		sorts: [{ column: '能量', dir: 'desc' }], group: null, tableGroup: '方法', calcs: { 能量: 'average' }, titleWrap: true, titleWidth: 300, openAs: 'page', hidden: ['收敛', '日期', '标签'], wrap: ['方法'], widths: { 方法: 120 }, cover: 'page', cardSize: 'medium',
	});
	assert.deepEqual([views[3].cover, views[3].cardSize], [{ column: '图' }, 'large']);
	// Read as the view shows them, and said so an AI can change them.
	assert.deepEqual((await ops.readDatabase({ database, view: '收敛的' })).rows.map((row) => row.title), ['H2O']);
	const said = (await ops.readDatabase({ database })).views;
	assert.deepEqual(said, done.views);
	assert.deepEqual(said[2], { id, name: '收敛的', type: 'table', filter: kept.filter, sorts: kept.sorts, hidden: kept.hidden, tableGroup: '方法', wrap: ['标题', '方法'], widths: { 标题: 300, 方法: 120 }, calcs: { 能量: 'average' }, openAs: 'page' });

	// What a step does not say stays; what it says is as given (its own words of a view given back: the same view).
	await ops.editDatabase({ database, ops: [{ op: 'update_view', view: id, name: '低能量', sort: [], where: said[2].filter.slice(1) }, { op: 'update_view', view: '低能量', group: null }] });
	const changed = settings(page(database)).views[2];
	assert.deepEqual(changed, { ...views[2], name: '低能量', sorts: [], filter: kept.filter.slice(1), tableGroup: null });

	// With the columns changed in the same batch: named as they are by then, the views following.
	await ops.editDatabase({
		database,
		ops: [
			{ op: 'rename_column', column: '能量', name: 'E' },
			{ op: 'update_view', view: '低能量', type: 'board', sort: [{ column: 'E' }] },
			{ op: 'add_options', column: '方法', options: ['M06-2X'] },
			{ op: 'add_view', name: '待删列', where: [{ column: '方法', op: 'any', value: ['M06-2X'] }, { column: 'E', op: 'gt', value: 0 }], sort: [{ column: '日期' }], group: '方法' },
			{ op: 'remove_column', column: '日期' },
			{ op: 'rename_column', column: '方法', name: '泛函' },
			{ op: 'remove_view', view: '图库' },
		],
	});
	const config = settings(page(database));
	assert.deepEqual(config.views.map((view) => view.name), ['', '按方法', '低能量', '待删列']);
	assert.deepEqual([config.views[2].type, config.views[2].group, config.views[2].filter, config.views[2].sorts], ['board', '泛函', [{ column: 'E', op: 'lt', value: '-50' }], [{ column: 'E', dir: 'asc' }]]);
	assert.deepEqual([config.views[3].filter, config.views[3].sorts, config.views[3].tableGroup], [[{ column: '泛函', op: 'any', value: ['M06-2X'] }, { column: 'E', op: 'gt', value: '0' }], [], '泛函']);
	assert.equal(config.views[1].group, '泛函');
	assert.deepEqual(keptViews(config), config.views);

	// Down to one; the last stays, as in the RetainNote.
	await ops.editDatabase({ database, ops: ['按方法', '低能量', '待删列'].map((view) => ({ op: 'remove_view', view })) });
	const last = page(database);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'remove_view', view: '表格' }] }), /第 1 步（remove_view）不行，什么都没改：「表格」是最后一个视图/u);
	assert.equal(page(database), last);
	assert.equal(settings(last).views.length, 1);
});

test('edit_database: a calendar by a column of days, a list; the column renamed, of another kind, taken away', async (t) => {
	const { ops, database, page } = await calculations(t);
	const done = await ops.editDatabase({ database, ops: [{ op: 'add_view', name: '日程', type: 'calendar' }, { op: 'add_view', name: '清单', type: 'list', hidden: ['标签'] }, { op: 'update_view', view: '表格', type: 'calendar' }] });
	assert.deepEqual(done.views.map((view) => [view.type, view.calendarBy]), [['calendar', '日期'], ['calendar', '日期'], ['list', undefined]]);
	await ops.editDatabase({ database, ops: [{ op: 'add_column', name: '截止', type: 'date' }, { op: 'update_view', view: '日程', calendarBy: '截止' }, { op: 'rename_column', column: '截止', name: '到期' }] });
	assert.deepEqual(settings(page(database)).views.map((view) => view.calendarBy), ['日期', '到期', undefined]);
	await ops.editDatabase({ database, ops: [{ op: 'remove_column', column: '到期' }, { op: 'set_type', column: '日期', type: 'text' }] });
	assert.deepEqual(settings(page(database)).views.map((view) => [view.type, view.calendarBy]), [['calendar', undefined], ['calendar', undefined], ['list', undefined]]);
	assert.ok(!page(database).includes('calendarBy'));
});

test('edit_database: a chart made, read, changed; its columns renamed, of another kind, taken away; one not right refused, saying why', async (t) => {
	const { ops, database, page } = await calculations(t);
	const chart = { kind: 'line', x: '日期', by: 'week', calc: 'average', y: '能量', series: '方法', hideEmpty: true };
	const done = await ops.editDatabase({ database, ops: [{ op: 'add_view', name: '趋势', type: 'chart', chart }, { op: 'add_view', name: '各方法', type: 'chart' }, { op: 'add_column', name: '耗时', type: 'number' }, { op: 'add_view', name: '误差', type: 'chart', chart: { kind: 'scatter', x: '耗时', y: '能量', logX: true } }] });
	assert.deepEqual(done.views.map((view) => view.chart), [undefined, chart, { kind: 'column', x: '方法', calc: 'count' }, { kind: 'scatter', x: '耗时', y: '能量', logX: true }]);
	assert.deepEqual(settings(page(database)).views.map((view) => view.chart), [undefined, chart, { x: '方法' }, { kind: 'scatter', x: '耗时', y: '能量', logX: true }]);
	const refused = async (asked, why) => assert.rejects(ops.editDatabase({ database, ops: [{ op: 'update_view', view: '各方法', chart: asked }] }), why);
	const before = page(database);
	await refused([], /chart 要写成/u);
	await refused({ type: 'line' }, /不认识 type：能用 kind/u);
	await refused({ kind: 'pie' }, /chart.kind 不能是 "pie"：能用 column、bar、line、donut、scatter/u);
	await refused({ x: '温度' }, /没有列「温度」/u);
	await refused({ x: '方法', calc: 'sum' }, /要用 chart.y 说是哪个数字列/u);
	await refused({ x: '方法', y: '能量' }, /就要写 chart.calc/u);
	await refused({ x: '方法', calc: 'sum', y: '日期' }, /不是数字列/u);
	await refused({ x: '方法', by: 'month' }, /chart.by 不能是 "month"/u);
	await refused({ x: '方法', series: '日期' }, /不能当 chart.series/u);
	await refused({ kind: 'scatter', x: '方法', y: '能量' }, /两个不同的数字列/u);
	await refused({ kind: 'donut', x: '方法', calc: 'average', y: '能量' }, /能用 count、sum/u);
	await refused({ x: '方法', logY: 'yes' }, /chart.logY 不能是 "yes"/u);
	assert.equal(page(database), before);
	// Set whole: what is not said is as in a new one.
	await ops.editDatabase({ database, ops: [{ op: 'update_view', view: '趋势', chart: { x: '标题', calc: 'max', y: '能量' } }, { op: 'rename_column', column: '能量', name: 'E' }, { op: 'update_view', view: '各方法', chart: { x: '日期', by: 'year', series: '方法' } }] });
	assert.deepEqual(settings(page(database)).views.slice(1).map((view) => view.chart), [{ x: '标题', calc: 'max', y: 'E' }, { x: '日期', by: 'year', series: '方法' }, { kind: 'scatter', x: '耗时', y: 'E', logX: true }]);
	await ops.editDatabase({ database, ops: [{ op: 'remove_column', column: 'E' }, { op: 'set_type', column: '日期', type: 'text' }] });
	assert.deepEqual(settings(page(database)).views.slice(1).map((view) => view.chart), [{ x: '标题', calc: 'max' }, { x: '日期', series: '方法' }, { kind: 'scatter', x: '耗时', logX: true }]);
	// A table made one: by the first choices.
	const made = await ops.editDatabase({ database, ops: [{ op: 'update_view', view: '表格', type: 'chart' }] });
	assert.deepEqual(made.views[0].chart, { kind: 'column', x: '方法', calc: 'count' });
});

test('edit_database: a timeline from one date column to another, grouped; its columns renamed, of another kind, taken away', async (t) => {
	const { ops, database, page } = await calculations(t);
	const done = await ops.editDatabase({ database, ops: [
		{ op: 'add_column', name: '截止', type: 'date' },
		{ op: 'add_view', name: '排期', type: 'timeline', endBy: '截止', timelineScale: 'quarter', timelineTitles: false, group: '方法' },
		{ op: 'rename_column', column: '截止', name: '到期' },
	] });
	const said = { type: 'timeline', tableGroup: '方法', calendarBy: '日期', endBy: '到期', timelineScale: 'quarter', timelineTitles: false };
	assert.deepEqual(done.views[1], { id: done.views[1].id, name: '排期', ...said });
	assert.deepEqual((await ops.readDatabase({ database })).views[1], done.views[1]);
	assert.deepEqual(settings(page(database)).views[1].endBy, '到期');
	await ops.editDatabase({ database, ops: [{ op: 'update_view', view: '排期', endBy: null, timelineTitles: true, timelineScale: 'month' }] });
	const { endBy, timelineTitles, timelineScale } = settings(page(database)).views[1];
	assert.deepEqual([endBy, timelineTitles, timelineScale], [undefined, undefined, undefined]);
	await ops.editDatabase({ database, ops: [{ op: 'update_view', view: '排期', endBy: '到期' }, { op: 'set_type', column: '到期', type: 'text' }] });
	assert.ok(!page(database).includes('endBy'));
	await ops.editDatabase({ database, ops: [{ op: 'set_type', column: '到期', type: 'date' }, { op: 'update_view', view: '排期', endBy: '到期' }, { op: 'remove_column', column: '到期' }] });
	assert.ok(!page(database).includes('endBy'));
});

test('edit_database: a view step not right says which and why, not a byte of any page changed', async (t) => {
	const { blog, ops, database } = await calculations(t);
	await ops.editDatabase({ database, ops: [{ op: 'add_view', name: '看板', type: 'board' }, { op: 'add_view', name: '画廊', type: 'gallery' }] });
	const everything = () => Object.fromEntries(readdirSync(blog, { recursive: true }).filter((path) => /\.[a-z]+$/u.test(path)).sort().map((path) => [path, readFileSync(join(blog, path), 'utf8')]));
	const before = everything();
	const add = (settings) => ({ op: 'add_view', name: '新', ...settings });
	const update = (settings) => ({ op: 'update_view', view: '表格', ...settings });
	for (const [step, why] of [
		[{ op: 'add_view' }, /name 不能为空/u],
		[{ op: 'add_view', name: '看板' }, /已经有一个视图叫「看板」/u],
		[add({ type: 'gantt' }), /type 不能是 "gantt"：能用 table、board、gallery、calendar、timeline、list、chart/u],
		[add({ type: 'timeline', endBy: '方法' }), /不能当结束日期/u],
		[add({ type: 'timeline', endBy: '日期' }), /不能是同一列「日期」/u],
		[add({ type: 'timeline', timelineScale: 'day' }), /timelineScale 不能是 "day"/u],
		[add({ type: 'calendar', group: '方法' }), /日历不能分组/u],
		[add({ type: 'calendar', calendarBy: '方法' }), /不是日期列/u],
		[add({ type: 'chart', group: '方法' }), /图表不能分组/u],
		[add({ after: '没有' }), /没有视图「没有」：有 表格、看板、画廊/u],
		[add({ filter: [] }), /不认识的设置 filter：能用 .*where/u],
		[add({ where: {} }), /where 要写成列表/u],
		[add({ where: [{ column: '温度', op: '=', value: 1 }] }), /没有列「温度」/u],
		[add({ where: [{ column: '收敛', op: 'gt', value: 1 }] }), /不能用 gt/u],
		[add({ where: [{ column: '收敛', op: 'checked', value: '是' }] }), /要写 true 或 false/u],
		[add({ where: [{ column: '能量', op: '<', value: '很低' }] }), /「能量」是数字列/u],
		[add({ where: [{ column: '日期', op: 'after', value: '去年' }] }), /「日期」是日期/u],
		[add({ where: [{ column: '能量', op: '<' }] }), /要给 value/u],
		[add({ where: [{ column: '方法', op: 'any', value: ['HF'] }] }), /「方法」没有选项 HF：有 B3LYP、PBE0/u],
		[add({ sort: [{ column: '温度' }] }), /sort 的每一条/u],
		[add({ sort: [{ column: '能量', dir: 'down' }] }), /dir 不能是 "down"/u],
		[add({ sort: [{ column: '能量' }, { column: '能量', dir: 'desc' }] }), /写了两次/u],
		[add({ group: '能量' }), /不能用来分组/u],
		[add({ columns: ['温度'] }), /没有列「温度」/u],
		[add({ columns: ['方法'], hidden: ['能量'] }), /只能给一个/u],
		[add({ hidden: ['标题'] }), /总是显示/u],
		[add({ widths: { 方法: 10 } }), /60 到 1200/u],
		[add({ calcs: { 方法: 'sum' } }), /calcs\.方法 不能是 "sum"/u],
		[add({ openAs: 'window' }), /openAs 不能是/u],
		[add({ cover: { column: '方法' } }), /不是网址列/u],
		[add({ cardSize: 'huge' }), /cardSize 不能是/u],
		[update({}), /要给出改什么/u],
		[update({ name: '画廊' }), /已经有一个视图叫「画廊」/u],
		[update({ view: '没有', name: 'x' }), /没有视图「没有」/u],
		[{ op: 'update_view', view: '看板', group: null }, /看板一定要/u],
		[{ op: 'update_view', view: '画廊', group: '方法' }, /画廊不能分组/u],
		[{ op: 'remove_view', view: '没有' }, /没有视图「没有」/u],
	]) {
		// After steps that would do: they are not done either.
		await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'add_column', name: '备注' }, { op: 'add_view', name: '先加的' }, step] }), (error) => {
			assert.match(error.message, why, JSON.stringify(step));
			assert.match(error.message, new RegExp(`^第 3 步（${step.op}）不行，什么都没改：`, 'u'));
			return true;
		});
	}
	// A column of the batch's own, gone or not there yet.
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'remove_column', column: '能量' }, add({ sort: [{ column: '能量' }] })] }), /第 2 步（add_view）/u);
	await assert.rejects(ops.editDatabase({ database, ops: [add({ group: '状态' }), { op: 'add_column', name: '状态', type: 'select' }] }), /第 1 步（add_view）.*没有列「状态」/u);
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'set_type', column: '方法', type: 'text' }, add({ type: 'board', group: '方法' })] }), /第 2 步（add_view）.*不能用来分组/u);
	assert.deepEqual(everything(), before);
});

test('edit_database: what is written in the settings and not known here is kept, with one view and with several', async (t) => {
	const { blog, ops, database, page } = await calculations(t);
	const write = (config) => writeFileSync(join(blog, database, 'index.md'), page(database).replace(/```database[\s\S]*```/u, `\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\``));
	const written = () => JSON.parse(definitionText(page(database)));
	const columns = [{ name: '方法', type: 'select', options: ['B3LYP'] }];
	write({ columns, view: 'table', later: { a: 1 } });
	await ops.editDatabase({ database, ops: [{ op: 'update_view', view: '表格', sort: [{ column: '方法' }] }] });
	assert.deepEqual(written(), { columns, view: 'table', sorts: [{ column: '方法', dir: 'asc' }], later: { a: 1 } });

	write({ columns, later: { a: 1 }, views: [{ id: 'aaaaaa', name: '全部', type: 'table', rowHeight: 40 }, { id: 'bbbbbb', name: '另一个', type: 'table', frozen: ['方法'] }] });
	await ops.editDatabase({ database, ops: [{ op: 'rename_column', column: '方法', name: '泛函' }, { op: 'update_view', view: 'bbbbbb', type: 'board' }, { op: 'add_view', name: '新' }] });
	const { later, views } = written();
	assert.deepEqual(later, { a: 1 });
	assert.deepEqual(views.slice(0, 2), [{ id: 'aaaaaa', name: '全部', type: 'table', rowHeight: 40 }, { id: 'bbbbbb', name: '另一个', type: 'board', group: '泛函', frozen: ['方法'] }]);
	assert.deepEqual(Object.keys(views[2]).sort(), ['id', 'name', 'type']);

	// Two of a name (the RetainNote lets them): not a guess which.
	write({ columns, views: [{ id: 'aaaaaa', name: '同名', type: 'table' }, { id: 'bbbbbb', name: '同名', type: 'table' }] });
	await assert.rejects(ops.editDatabase({ database, ops: [{ op: 'remove_view', view: '同名' }] }), /有 2 个视图都叫「同名」：用 id 指明（aaaaaa、bbbbbb）/u);
	await ops.editDatabase({ database, ops: [{ op: 'remove_view', view: 'aaaaaa' }] });
	assert.deepEqual(written().views.map((view) => view.id), ['bbbbbb']);
});

test('move_page: rows into another database, as the RetainNote moves them: values by column name, what has no column kept and said; several in their order; none when one cannot be', async (t) => {
	const { ops, database, rows, page } = await calculations(t);
	const { slug: papers } = await ops.createDatabase({ title: '文献', columns: [{ name: '方法', type: 'multi', options: ['综述'] }, { name: '能量', type: 'text' }, { name: '日期', type: 'number' }] });
	const { slug: first } = await ops.createPage({ title: '已有', parent: papers });
	const inside = async () => (await ops.readDatabase({ database: papers })).rows.map((row) => [row.title, row.props]);

	// Of another kind there: made that kind when nothing is lost, else as it is written.
	const one = await ops.movePage({ slug: rows.H2O, parent: papers });
	assert.deepEqual(one, { slug: rows.H2O, parent: papers, without: ['收敛'] });
	assert.deepEqual(await inside(), [['已有', {}], ['H2O', { 方法: ['B3LYP'], 能量: '-76.4', 收敛: true, 日期: '2026-12-01' }]]);
	assert.deepEqual((await ops.readDatabase({ database: papers })).columns[0].options, ['综述', 'B3LYP']);

	// None moved when one cannot be.
	const was = Object.values(rows).map(page);
	await assert.rejects(ops.movePage({ slugs: [rows.CH4, 'nothing-here'], parent: papers }), /没有文件夹名为 nothing-here/u);
	await assert.rejects(ops.movePage({ slugs: [rows.CH4, database], parent: rows.NH3 }), /不能放到它自己或它下面/u);
	await assert.rejects(ops.movePage({ slugs: [rows.CH4], parent: papers, after: rows.NH3 }), /不在那里/u);
	await assert.rejects(ops.movePage({ slugs: [rows.CH4], parent: 'nowhere' }), /上级页面不存在/u);
	await assert.rejects(ops.movePage({ slug: rows.H2O, slugs: [rows.CH4], parent: papers }), /给一个/u);
	await assert.rejects(ops.movePage({ slugs: [], parent: papers }), /给一个/u);
	await assert.rejects(ops.movePage({ parent: papers }), /给一个/u);
	assert.deepEqual(Object.values(rows).map(page), was);

	const several = await ops.movePage({ slugs: [rows.NH3, rows.CH4], parent: papers, after: first });
	assert.deepEqual(several, { slugs: [rows.NH3, rows.CH4], parent: papers, without: { [rows.CH4]: ['标签'] } });
	assert.deepEqual((await inside()).map(([title]) => title), ['已有', 'NH3', 'CH4', 'H2O']);
	assert.deepEqual((await inside())[1][1], { 方法: ['PBE0'], 能量: '-56.5' });
	assert.deepEqual((await ops.readDatabase({ database: papers })).columns[0].options, ['综述', 'B3LYP', 'PBE0']);
	assert.equal((await ops.readDatabase({ database })).total, 0);

	// A column of that name added since: the value kept is its.
	await ops.editDatabase({ database: papers, ops: [{ op: 'add_column', name: '收敛', type: 'checkbox' }] });
	assert.deepEqual((await ops.readDatabase({ database: papers, where: [{ column: '收敛', op: 'checked', value: true }] })).rows.map((row) => row.slug), [rows.H2O]);

	// Out of databases: under a page, its values all in it still; and a page into one, last, not linked in it.
	const { slug: plain } = await ops.createPage({ title: '普通' });
	assert.deepEqual(await ops.movePage({ slug: rows.H2O, parent: plain }), { slug: rows.H2O, parent: plain });
	assert.match(page(rows.H2O), /^props: .*"收敛": true/mu);
	assert.match(page(plain), new RegExp(rows.H2O, 'u'));
	assert.deepEqual(await ops.movePage({ slug: plain, parent: papers }), { slug: plain, parent: papers });
	assert.deepEqual((await inside()).map(([title]) => title), ['已有', 'NH3', 'CH4', '普通']);
	assert.doesNotMatch(page(papers), new RegExp(plain, 'u'));

	// From the command line.
	execFileSync(process.execPath, [join(root, 'bin', 'retainnote.mjs'), 'move-page', '--slugs', `${rows.CH4},${rows.NH3}`, '--parent', database], { env: process.env, encoding: 'utf8' });
	assert.deepEqual((await ops.readDatabase({ database })).rows.map((row) => [row.title, row.props]), [['CH4', { 方法: 'B3LYP', 能量: -40.5, 标签: ['溶剂'] }], ['NH3', { 方法: 'PBE0', 能量: -56.5 }]]);
});

test('conditions with 或: read by, kept in a view, following a column renamed, of another kind, gone', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0'] }, { name: '能量', type: 'number' }, { name: '日期', type: 'date' }], views: [{ id: 'aaaaaa', name: '全部', type: 'table' }, { id: 'bbbbbb', name: '或', type: 'table', filterGroup: { match: 'any', rules: [{ column: '方法', op: 'any', value: ['PBE0'] }, { column: '能量', op: 'gt', value: '0' }] } }] }));
	const rows = [['a', { 方法: 'B3LYP', 能量: 1 }], ['b', { 方法: 'PBE0', 能量: -1 }], ['c', { 方法: 'B3LYP', 能量: -1 }]].map(([slug, props]) => ({ slug, title: slug, icon: '', props }));
	const slugs = (asked) => pickedRows(rows, config, asked).rows.map((row) => row.slug);
	assert.deepEqual(slugs({ view: '或' }), ['a', 'b']);
	assert.deepEqual(slugs({ view: '或', where: [{ column: '方法', op: '=', value: 'B3LYP' }] }), ['a']);
	const either = { match: 'any', rules: [{ column: '标题', op: 'is', value: 'c' }, { match: 'all', rules: [{ column: '方法', op: '=', value: 'B3LYP' }, { column: '能量', op: '>', value: 0 }] }] };
	assert.deepEqual(slugs({ where: [either] }), ['a', 'c']);
	assert.deepEqual(slugs({ view: '或', where: [either] }), ['a']);
	assert.deepEqual(described(config).views[1].filterGroup, config.views[1].filterGroup);
	for (const [where, why] of [[[{ match: 'or', rules: [either] }], /match/u], [[{ match: 'any', rules: [] }], /至少一条/u], [[{ match: 'any', rules: [either, either].map((each) => ({ match: 'all', rules: [each] })) }], /两层/u]]) assert.throws(() => pickedRows(rows, config, { where }), why);

	const edited = (...ops) => plannedEdits(config, rows, ops).config.views[1];
	// What read_database says of a view is what `where` takes; one with no 或 is kept as simple filters are.
	assert.deepEqual(edited({ op: 'update_view', view: 'bbbbbb', where: [config.views[1].filterGroup] }), config.views[1]);
	const plain = edited({ op: 'update_view', view: 'bbbbbb', where: [{ match: 'all', rules: [{ column: '能量', op: 'lt', value: 0 }, { column: '日期', op: 'is', value: 'this-week' }] }] });
	assert.deepEqual([plain.filter, 'filterGroup' in plain], [[{ column: '能量', op: 'lt', value: '0' }, { column: '日期', op: 'is', value: 'this-week' }], false]);
	assert.throws(() => edited({ op: 'update_view', view: 'bbbbbb', where: [{ match: 'any', rules: [{ column: '日期', op: 'is', value: 'someday' }] }] }), /日期/u);
	assert.equal(edited({ op: 'rename_column', column: '方法', name: '泛函' }).filterGroup.rules[0].column, '泛函');
	for (const op of [{ op: 'remove_column', column: '方法' }, { op: 'set_type', column: '方法', type: 'text' }]) assert.deepEqual(edited(op).filterGroup.rules, [config.views[1].filterGroup.rules[1]]);
});
