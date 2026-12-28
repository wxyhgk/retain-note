import assert from 'node:assert/strict';
import test from 'node:test';

import { boardLists, choicesOf, freeColumnName, newView, readConfig, renamedInViews, shown, shownDate, switchView, visibleRows, writeConfig, type Row, passes } from '../config.ts';
import { calendarColumn } from '../calendar.ts';

const rows: Row[] = [
	{ slug: 'a', title: 'TS1', icon: '', props: { 方法: 'B3LYP', 能量: -76.4, 标签: ['opt', 'ts'], 完成: true, 日期: '2026-10-20' } },
	{ slug: 'b', title: 'IM1', icon: '', props: { 方法: 'PBE0', 能量: -76.5, 日期: '2026-10-22' } },
	{ slug: 'c', title: 'TS2', icon: '', props: { 方法: 'B3LYP' } },
];

test('settings read as far as they are right; written back without what a new one has', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0', '', 'PBE0'] }, { name: '能量', type: 'number', width: 140, hidden: true }, { name: '方法', type: 'text' }, { name: '坏的', type: 'formula' }, { name: '标题', type: 'text' }], view: 'board', sort: { column: '能量', dir: 'up' }, group: '能量' }));
	assert.deepEqual(config.columns, [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0'] }, { name: '能量', type: 'number', width: 140, hidden: true }]);
	assert.equal(config.view, 'board');
	assert.deepEqual(config.sorts, []);
	assert.equal(config.group, null);
	const { views, viewIndex, ...broken } = readConfig('not json');
	assert.deepEqual(broken, { id: null, title: '', columns: [], view: 'table', sorts: [], filter: [], group: null, template: null, titleWrap: false, titleWidth: null, openAs: 'peek', tableGroup: null, calcs: {}, cover: 'page', cardSize: 'medium', broken: true });
	assert.equal(views.length, 1);
	assert.equal(viewIndex, 0);
	assert.deepEqual(JSON.parse(writeConfig(readConfig(''))), { columns: [], view: 'table' });
	// The title column's width: kept as dragged, within the least and the most.
	assert.equal(readConfig('{"titleWidth": 412.6}').titleWidth, 413);
	assert.equal(readConfig('{"titleWidth": 20}').titleWidth, null);
	assert.equal(JSON.parse(writeConfig(readConfig('{"titleWidth": 5000}'))).titleWidth, 1200);
	// Its id kept, first; one not an id (a path, too short) not.
	assert.deepEqual(Object.keys(JSON.parse(writeConfig(readConfig('{"title": "计算", "id": "k3f9x2ab"}')))), ['id', 'title', 'columns', 'view']);
	assert.equal(readConfig('{"id": "../x"}').id, null);
	assert.equal(readConfig('{"id": "ab"}').id, null);
	// As written before: one `sort`, a filter without its `op` (words held).
	const before = readConfig(JSON.stringify({ columns: [{ name: '能量', type: 'number' }], sort: { column: '能量', dir: 'asc' }, filter: [{ column: '标题', value: 'TS' }] }));
	assert.deepEqual(before.sorts, [{ column: '能量', dir: 'asc' }]);
	assert.deepEqual(before.filter, [{ column: '标题', op: 'contains', value: 'TS' }]);
});

test('a choice’s colour given by hand: kept for a choice there is, one of the nine; none kept where there is none', () => {
	const read = (column: object) => readConfig(JSON.stringify({ columns: [{ name: '状态', type: 'select', options: ['完成', '进行中'], ...column }] })).columns[0]!;
	assert.deepEqual(read({ colors: { 完成: 'red', 进行中: 'teal', 没有的: 'blue' } }).colors, { 完成: 'red' });
	assert.equal('colors' in read({ colors: {} }), false);
	assert.equal('colors' in read({ colors: 'red' }), false);
	assert.equal('colors' in read({ type: 'text', colors: { 完成: 'red' } }), false);
	const written = writeConfig(readConfig(JSON.stringify({ columns: [{ name: '状态', type: 'select', options: ['完成'], colors: { 完成: 'pink' } }] })));
	assert.deepEqual(JSON.parse(written).columns, [{ name: '状态', type: 'select', options: ['完成'], colors: { 完成: 'pink' } }]);
});

test('rows sorted (a number as one, the empty last, by a second when equal) and filtered by kind', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['PBE0', 'B3LYP'] }, { name: '能量', type: 'number' }, { name: '标签', type: 'multi' }, { name: '完成', type: 'checkbox' }, { name: '日期', type: 'date' }], sorts: [{ column: '能量', dir: 'asc' }] }));
	const slugs = (next: Partial<typeof config>, search = '') => visibleRows(rows, { ...config, ...next }, search).map((row) => row.slug);
	assert.deepEqual(slugs({}), ['b', 'a', 'c']);
	assert.deepEqual(slugs({ sorts: [{ column: '能量', dir: 'desc' }] }), ['a', 'b', 'c']);
	// A choice by the choices' order; then by the title.
	assert.deepEqual(slugs({ sorts: [{ column: '方法', dir: 'asc' }, { column: '标题', dir: 'desc' }] }), ['b', 'c', 'a']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '方法', op: 'any', value: ['B3LYP'] }] }), ['a', 'c']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '方法', op: 'none', value: ['B3LYP'] }] }), ['b']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '标签', op: 'any', value: ['ts'] }] }), ['a']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '标题', op: 'contains', value: 'ts' }] }), ['a', 'c']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '完成', op: 'checked', value: 'true' }] }), ['a']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '完成', op: 'checked', value: 'false' }] }), ['b', 'c']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '能量', op: 'lt', value: '-76.45' }] }), ['b']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '能量', op: 'empty', value: '' }] }), ['c']);
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '日期', op: 'after', value: '2026-10-21' }] }), ['b']);
	// A filter not filled in yet: all through.
	assert.deepEqual(slugs({ sorts: [], filter: [{ column: '方法', op: 'any', value: [] }] }), ['a', 'b', 'c']);
	assert.deepEqual(slugs({ sorts: [] }, 'pbe'), ['b']);
});

test('the board’s lists: the rows with none first, then one for each choice', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0', 'M06'] }, { name: '完成', type: 'checkbox' }], view: 'board', group: '方法' }));
	assert.deepEqual(boardLists(rows, config).map((list) => [list.value, list.rows.map((row) => row.slug)]), [[null, []], ['B3LYP', ['a', 'c']], ['PBE0', ['b']], ['M06', []]]);
	assert.deepEqual(boardLists(rows, { ...config, group: '完成' }).map((list) => [list.value, list.rows.map((row) => row.slug)]), [['false', ['b', 'c']], ['true', ['a']]]);
});

test('the board has a list too for a choice a row has that the column does not (written in its page)', () => {
	const config = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['B3LYP'] }], view: 'board', group: '方法' }));
	assert.deepEqual(boardLists(rows, config).map((list) => [list.value, list.rows.map((row) => row.slug)]), [[null, []], ['B3LYP', ['a', 'c']], ['PBE0', ['b']]]);
});

test('dates as they are shown; a column name not taken', () => {
	assert.equal(shownDate('2026-10-05'), '2026年10月5日');
	assert.equal(shownDate(''), '');
	const config = readConfig(JSON.stringify({ columns: [{ name: '数字', type: 'number' }, { name: '数字 2', type: 'number' }] }));
	assert.equal(freeColumnName(config, '数字'), '数字 3');
	assert.equal(freeColumnName(config, '日期'), '日期');
});

test('what is worked out of a column under the table, by its kind', async () => {
	const { calculate, calcKinds } = await import('../config.ts');
	const rows = [
		{ slug: 'a', title: 'A', icon: '', props: { 能量: -76.4, 日期: '2026-10-01', 收敛: true, 标签: ['opt', 'ts'] } },
		{ slug: 'b', title: 'B', icon: '', props: { 能量: -76.6, 日期: '2026-10-11', 标签: ['ts'] } },
		{ slug: 'c', title: 'C', icon: '', props: { 能量: 0.1 } },
		{ slug: 'd', title: 'D', icon: '', props: {} },
	];
	const number = { name: '能量', type: 'number' as const };
	assert.equal(calculate('sum', rows, number), '-152.9');
	assert.equal(calculate('average', rows, number), '-50.966667');
	assert.equal(calculate('median', rows, number), '-76.4');
	assert.equal(calculate('range', rows, number), '76.7');
	assert.equal(calculate('empty', rows, number), '1');
	assert.equal(calculate('filled-percent', rows, number), '75%');
	assert.equal(calculate('span', rows, { name: '日期', type: 'date' }), '10 天');
	assert.equal(calculate('earliest', rows, { name: '日期', type: 'date' }), '2026年10月1日');
	assert.equal(calculate('checked', rows, { name: '收敛', type: 'checkbox' }), '1');
	assert.equal(calculate('unique', rows, { name: '标签', type: 'multi' }), '2');
	assert.equal(calculate('count', rows, null), '4');
	assert.equal(calculate('sum', [], number), '');
	assert.ok(!calcKinds('text').includes('sum'));
	// Kept in the block only as its column offers it.
	const { readConfig } = await import('../config.ts');
	assert.deepEqual(readConfig(JSON.stringify({ columns: [{ name: '能量', type: 'number' }, { name: '备注', type: 'text' }], calcs: { 能量: 'sum', 备注: 'sum', 标题: 'none', 没有: 'count' } })).calcs, { 能量: 'sum', 标题: 'none' });
});

test("several views: each its own filters, order, groups and hidden columns; the columns the database's", () => {
	const one = readConfig(JSON.stringify({ columns: [{ name: '方法', type: 'select', options: ['B3LYP'] }, { name: '能量', type: 'number', width: 140, hidden: true }], sorts: [{ column: '能量', dir: 'asc' }] }));
	// One view, never named: written as before.
	assert.deepEqual(JSON.parse(writeConfig(one)), { columns: [{ name: '方法', type: 'select', options: ['B3LYP'] }, { name: '能量', type: 'number', width: 140, hidden: true }], view: 'table', sorts: [{ column: '能量', dir: 'asc' }] });
	// A board added and shown: the table's settings kept as they were, the board's its own.
	const board = newView(one, 'board', '按方法');
	assert.equal(board.group, '方法');
	const two = switchView({ ...one, views: [...one.views, board] }, 1);
	assert.equal(two.view, 'board');
	assert.deepEqual(two.sorts, []);
	assert.equal(two.columns[1]!.hidden, undefined);
	const written = JSON.parse(writeConfig({ ...two, filter: [{ column: '方法', op: 'any', value: ['B3LYP'] }] }));
	assert.deepEqual(written.columns, [{ name: '方法', type: 'select', options: ['B3LYP'] }, { name: '能量', type: 'number' }]);
	assert.equal(written.views.length, 2);
	assert.match(written.views[0].id, /^[a-z0-9]{6}$/u);
	assert.deepEqual({ ...written.views[0], id: '' }, { id: '', type: 'table', sorts: [{ column: '能量', dir: 'asc' }], hidden: ['能量'], widths: { 能量: 140 } });
	assert.deepEqual({ ...written.views[1], id: '' }, { id: '', name: '按方法', type: 'board', group: '方法', filter: [{ column: '方法', op: 'any', value: ['B3LYP'] }] });
	// Read again: the first shown, each as written; the ids kept.
	const read = readConfig(JSON.stringify(written));
	assert.equal(read.view, 'table');
	assert.equal(read.columns[1]!.hidden, true);
	assert.deepEqual(read.views.map((view) => view.id), written.views.map((view: { id: string }) => view.id));
	assert.deepEqual(switchView(read, 1).filter, [{ column: '方法', op: 'any', value: ['B3LYP'] }]);
	// Sent whole (the server's PUT): the shown view's fields at the top are that view's.
	const sent = readConfig(JSON.stringify({ ...switchView(read, 1), view: 'table' }));
	assert.deepEqual(sent.views.map((view) => view.type), ['table', 'table']);
	assert.deepEqual(sent.views[1]!.filter, [{ column: '方法', op: 'any', value: ['B3LYP'] }]);
	// A column renamed: in every view; one deleted: gone from every view.
	assert.deepEqual(renamedInViews(read.views, '能量', '总能量')[0]!.hidden, ['总能量']);
	const fewer = JSON.parse(writeConfig(switchView({ ...read, columns: read.columns.filter((column) => column.name !== '方法') }, 0)));
	assert.deepEqual(fewer.views.map((view: { group?: string; filter?: unknown }) => [view.group ?? null, view.filter ?? null]), [[null, null], [null, null]]);
});

test('a gallery: its cover (the page’s picture, a 网址 column’s, none) and card size kept; old views read as before', () => {
	const columns = [{ name: '图', type: 'url' }, { name: '方法', type: 'text' }];
	// One view, a gallery: written at the top as before there were several.
	const one = readConfig(JSON.stringify({ columns, view: 'gallery', cover: { column: '图' }, cardSize: 'large' }));
	assert.equal(one.view, 'gallery');
	assert.deepEqual(one.cover, { column: '图' });
	assert.equal(one.cardSize, 'large');
	assert.deepEqual(JSON.parse(writeConfig(one)), { columns, view: 'gallery', cover: { column: '图' }, cardSize: 'large' });
	// A cover column that is not a 网址 one, or not there; a size not known: as a new gallery.
	assert.equal(readConfig(JSON.stringify({ columns, view: 'gallery', cover: { column: '方法' }, cardSize: 'huge' })).cover, 'page');
	assert.equal(readConfig(JSON.stringify({ columns, view: 'gallery', cover: { column: '没有' } })).cover, 'page');
	assert.equal(readConfig(JSON.stringify({ columns, view: 'gallery', cardSize: 'huge' })).cardSize, 'medium');
	assert.equal(readConfig(JSON.stringify({ columns, view: 'gallery', cover: 'none' })).cover, 'none');
	// What a new one has: not written.
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify({ columns, view: 'gallery' })))), { columns, view: 'gallery' });
	// A layout not known: a table.
	assert.equal(readConfig(JSON.stringify({ view: 'timeline' })).view, 'table');
	// Several views: the gallery's own settings in it, the table's untouched.
	const table = readConfig(JSON.stringify({ columns }));
	const gallery = { ...newView(table, 'gallery', '画廊'), cover: 'none' as const, cardSize: 'small' as const };
	const written = JSON.parse(writeConfig({ ...table, views: [table.views[0]!, gallery] }));
	assert.deepEqual(written.views[1], { id: gallery.id, name: '画廊', type: 'gallery', cover: 'none', cardSize: 'small' });
	assert.equal(written.views[0].cover, undefined);
	const again = switchView(readConfig(JSON.stringify(written)), 1);
	assert.equal(again.view, 'gallery');
	assert.equal(again.cover, 'none');
	assert.equal(again.cardSize, 'small');
	// Its cover column renamed with the column.
	assert.deepEqual(renamedInViews([{ ...gallery, cover: { column: '图' } }], '图', '结构图')[0]!.cover, { column: '结构图' });
});

test('a calendar and a list: the calendar’s date column kept, renamed with it, gone with it; other views say nothing of it', () => {
	const columns = [{ name: '开始', type: 'date' }, { name: '截止', type: 'date' }, { name: '备注', type: 'text' }];
	const one = { columns, view: 'calendar', calendarBy: '截止' };
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify(one)))), one);
	assert.equal(calendarColumn(readConfig(JSON.stringify(one)))!.name, '截止');
	// None said, or not one of days: the first there is; none: none.
	assert.equal(calendarColumn(readConfig(JSON.stringify({ columns, view: 'calendar', calendarBy: '备注' })))!.name, '开始');
	assert.equal(calendarColumn(readConfig(JSON.stringify({ columns: [], view: 'calendar' }))), null);
	const table = readConfig(JSON.stringify({ columns }));
	const views = [table.views[0]!, newView(table, 'calendar', '日历'), newView(table, 'list', '列表')];
	const written = JSON.parse(writeConfig({ ...table, views }));
	assert.deepEqual(written.views.map(({ id: _, ...view }: { id: string }) => view), [{ type: 'table' }, { name: '日历', type: 'calendar', calendarBy: '开始' }, { name: '列表', type: 'list' }]);
	assert.deepEqual(renamedInViews(views, '开始', '起').map((view) => view.calendarBy), [undefined, '起', undefined]);
	const fewer = readConfig(JSON.stringify({ ...written, columns: columns.slice(1) }));
	assert.deepEqual(fewer.views.map((view) => view.calendarBy), [undefined, undefined, undefined]);
	// Shown, and sent whole as the table sends it.
	const shown = switchView(readConfig(JSON.stringify(written)), 1);
	assert.equal(shown.calendarBy, '开始');
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify(shown)))), written);
});

test('an AI column keeps its instruction and 自动更新 (the database’s, in one view or several); other kinds have none', () => {
	const one = readConfig(JSON.stringify({ columns: [{ name: '结论', type: 'ai', prompt: '  用一句话总结  ', auto: true, width: 300 }, { name: '备注', type: 'text', prompt: '不算', auto: true }, { name: '空的', type: 'ai', prompt: ' ', auto: 'yes' }] }));
	assert.deepEqual(one.columns, [{ name: '结论', type: 'ai', prompt: '用一句话总结', auto: true, width: 300 }, { name: '备注', type: 'text' }, { name: '空的', type: 'ai' }]);
	const again = readConfig(writeConfig(one));
	assert.deepEqual(again.columns, one.columns);
	// Several views: the instruction kept with the column, the width with its view.
	const two = readConfig(writeConfig({ ...one, views: [...one.views, newView(one, 'gallery', '画廊')] }));
	assert.equal(two.views.length, 2);
	assert.deepEqual(two.columns[0], { name: '结论', type: 'ai', prompt: '用一句话总结', auto: true, width: 300 });
	assert.deepEqual(switchView(two, 1).columns[0], { name: '结论', type: 'ai', prompt: '用一句话总结', auto: true });
	assert.ok(readConfig(JSON.stringify({ columns: [{ name: 'x', type: 'ai', prompt: 'a'.repeat(3000) }] })).columns[0]!.prompt!.length === 2000);
});

test('a value no column has is shown as it is written, a sum without its tail, a choice written as a number as a choice', () => {
	assert.equal(shown({ a: 1 }), '{"a":1}');
	assert.equal(shown([null, 1, 'x']), '1, x');
	assert.equal(shown(0.1 + 0.2), '0.3');
	assert.equal(shown(-1234.56789012345), '-1234.56789012345');
	assert.equal(shown(1e21), '1e+21');
	assert.deepEqual(choicesOf(2024), ['2024']);
	assert.deepEqual(choicesOf(['a', null, 'a', 3]), ['a', '3']);
	assert.deepEqual(choicesOf(null), []);
	assert.deepEqual(choicesOf(true), []);
	assert.equal(shownDate('2026-10-20T00:00:00.000Z'), shownDate('2026-10-20'));
});

test('settings that do not read are said to be broken; none written yet are not', () => {
	assert.equal(readConfig('{"columns": [').broken, true);
	assert.equal(readConfig('[]').broken, true);
	assert.equal('broken' in readConfig(''), false);
	assert.equal('broken' in readConfig('{}'), false);
});

test('a number is shown with every digit it has, but for what a sum leaves at its end', () => {
	for (const [value, text] of [[0.1 + 0.2, '0.3'], [1.1 * 3, '3.3'], [1.2345678901234567, '1.2345678901234567'], [-76.42698765432101, '-76.42698765432101'], [1 / 3, '0.3333333333333333'], [1e21, '1e+21'], [1e-7, '1e-7'], [2024, '2024']] as const) assert.equal(shown(value), text);
});

test('a choice filter finds a row by its value as shown', () => {
	const by = (op: 'any' | 'none', value: string[]) => ({ column: 'n', op, value });
	assert.ok(passes(0.1 + 0.2, by('any', ['0.3'])) && passes([0.1 + 0.2, 'a'], by('any', ['0.3'])));
	assert.ok(!passes(0.1 + 0.2, by('none', ['0.3'])));
	assert.ok(!passes([], by('any', ['0.3'])) && passes(null, by('none', ['0.3'])));
});

test('settings not known here, of the database and of a view: handed around and written back as they are, whichever view is shown', () => {
	const one = { columns: [], view: 'table', later: [1] };
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify(one)))), one);
	const several = { columns: [], later: [1], views: [{ id: 'aaaaaa', name: '甲', type: 'table', rowHeight: 40 }, { id: 'bbbbbb', name: '乙', type: 'gallery', frozen: true }] };
	const config = readConfig(JSON.stringify(several));
	assert.deepEqual(JSON.parse(writeConfig(config)), several);
	// The second shown, sent whole as the table sends it (Databases.setConfig reads it again).
	const sent = readConfig(JSON.stringify(switchView(config, 1)));
	assert.deepEqual(JSON.parse(writeConfig(sent)), several);
});
