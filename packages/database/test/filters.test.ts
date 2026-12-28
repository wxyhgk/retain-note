import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

import { askedFor, foldedFilters, passes, readConfig, relativeDays, renamedChoice, renamedInViews, switchView, visibleRows, withMade, withoutFiltersOn, writeConfig, type DatabaseConfig, type Filter, type FilterGroup, type Row } from '../config.ts';

const COLUMNS = [
	{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0'] },
	{ name: '能量', type: 'number' },
	{ name: '完成', type: 'checkbox' },
	{ name: '日期', type: 'date' },
	{ name: '标签', type: 'multi', options: ['ts', 'opt'] },
];
const rows: Row[] = [
	{ slug: 'a', title: 'TS1', icon: '', props: { 方法: 'B3LYP', 能量: -76.4, 完成: true, 日期: '2026-10-20' } },
	{ slug: 'b', title: 'IM1', icon: '', props: { 方法: 'PBE0', 能量: -76.5, 日期: '2026-10-22' } },
	{ slug: 'c', title: 'TS2', icon: '', props: { 方法: 'B3LYP' } },
	{ slug: 'd', title: 'IM2', icon: '', props: {} },
];
const read = (settings: object) => readConfig(JSON.stringify({ columns: COLUMNS, ...settings }));
const slugs = (settings: object, search = '') => visibleRows(rows, read(settings), search).map((row) => row.slug).join('');
const is = (method: string): Filter => ({ column: '方法', op: 'any', value: [method] });
const done: Filter = { column: '完成', op: 'checked', value: 'true' };
const low: Filter = { column: '能量', op: 'lt', value: '-76.45' };
const any = (...rules: FilterGroup['rules']): FilterGroup => ({ match: 'any', rules });
const all = (...rules: FilterGroup['rules']): FilterGroup => ({ match: 'all', rules });

test('或, 且, a group in a group; the simple filters and the words searched for must hold besides', () => {
	assert.equal(slugs({ filterGroup: any(done, low) }), 'ab');
	assert.equal(slugs({ filterGroup: all(is('B3LYP'), done) }), 'a');
	assert.equal(slugs({ filterGroup: any(low, all(is('B3LYP'), { column: '能量', op: 'empty', value: '' })) }), 'bc');
	assert.equal(slugs({ filterGroup: all(is('B3LYP'), any(done, low)) }), 'a');
	assert.equal(slugs({ filter: [is('PBE0')], filterGroup: any(done, low) }), 'b');
	assert.equal(slugs({ filterGroup: any(done, low) }, 'im'), 'b');
});

test('a condition not filled in yet has no say, in 或 too', () => {
	const blank: Filter = { column: '标题', op: 'contains', value: '' };
	const none: Filter = { column: '方法', op: 'any', value: [] };
	assert.equal(slugs({ filterGroup: any(done, blank, none) }), 'a');
	assert.equal(slugs({ filterGroup: any(done, all(blank, none)) }), 'a');
	assert.equal(slugs({ filterGroup: any(blank, none) }), 'abcd');
	assert.equal(slugs({ filterGroup: all(done, any(blank)) }), 'a');
});

test('settings with simple filters written back letter for letter, one view or several; a group only when there is one', () => {
	const one = JSON.stringify({ columns: COLUMNS, view: 'table', sorts: [{ column: '能量', dir: 'asc' }], filter: [is('B3LYP'), low], group: '方法' }, null, 2);
	assert.equal(writeConfig(readConfig(one)), one);
	const several = JSON.stringify({ columns: COLUMNS, views: [{ id: 'aaaaaa', name: '全部', type: 'table', filter: [low] }, { id: 'bbbbbb', type: 'board', group: '方法' }] }, null, 2);
	assert.equal(writeConfig(readConfig(several)), several);
	const grouped = JSON.stringify({ columns: COLUMNS, view: 'table', filter: [low], filterGroup: any(done, all(is('B3LYP'), low)) }, null, 2);
	assert.equal(writeConfig(readConfig(grouped)), grouped);
	const inView = JSON.stringify({ columns: COLUMNS, views: [{ id: 'aaaaaa', type: 'table' }, { id: 'bbbbbb', type: 'table', filterGroup: any(done, low) }] }, null, 2);
	assert.equal(writeConfig(readConfig(inView)), inView);
	// Another view shown, then the first again; sent whole (the server's PUT).
	const shown = switchView(readConfig(inView), 1);
	assert.deepEqual(shown.filterGroup, any(done, low));
	assert.equal(writeConfig(switchView(shown, 0)), inView);
	assert.equal(writeConfig(readConfig(JSON.stringify(shown))), inView);
	assert.equal(readConfig(JSON.stringify({ ...shown, filterGroup: undefined })).views[1]!.filterGroup, undefined);
});

test('a group written by hand: what is not right taken out; one left at the top by an older RetainNote is the first view’s', () => {
	const group = read({ filterGroup: { match: 'either', rules: [done, null, { column: '没有的', op: 'is', value: 'x' }, { match: 'any', rules: [] }, { match: 'any', rules: [{ column: '标题' }] }] } }).filterGroup;
	assert.deepEqual(group, all(done, any({ column: '标题', op: 'contains', value: '' })));
	for (const wrong of [null, 'x', [], {}, { match: 'any' }, { match: 'any', rules: 'x' }]) assert.equal(read({ filterGroup: wrong }).filterGroup, undefined);
	const left = read({ views: [{ id: 'aaaaaa', type: 'table' }, { id: 'bbbbbb', type: 'table' }], filterGroup: any(done, low) });
	assert.deepEqual(left.views.map((view) => view.filterGroup), [any(done, low), undefined]);
	assert.equal('filterGroup' in JSON.parse(writeConfig(left)), false);
});

test('a column renamed or gone, a choice renamed or gone: in the groups too', () => {
	const config = read({ filter: [is('PBE0')], filterGroup: any(done, all(is('B3LYP'), low)) });
	const renamed = renamedInViews(config.views, '方法', '泛函')[0]!;
	assert.deepEqual([renamed.filter[0]!.column, renamed.filterGroup], ['泛函', any(done, all({ ...is('B3LYP'), column: '泛函' }, low))]);
	assert.deepEqual(withoutFiltersOn(config, '方法'), { filter: [], filterGroup: any(done, all(low)) });
	assert.deepEqual(withoutFiltersOn({ filter: [], filterGroup: all(any(low)) }, '能量').filterGroup, undefined);
	assert.deepEqual(renamedChoice(config, '方法', 'B3LYP', 'B3LYP-D3').filterGroup, any(done, all(is('B3LYP-D3'), low)));
	assert.deepEqual(renamedChoice(config, '方法', 'B3LYP', null).filterGroup, any(done, all({ ...is(''), value: [] }, low)));
	// Written without the column (each view against the columns there are): gone from every view's groups.
	const gone = JSON.parse(writeConfig({ ...config, columns: config.columns.filter((column) => column.name !== '能量'), ...withoutFiltersOn(config, '能量') }));
	assert.deepEqual(gone.filterGroup, any(done, all(is('B3LYP'))));
});

test('a group that says no more than the simple filters is put among them', () => {
	assert.deepEqual(foldedFilters({ filter: [low], filterGroup: all(done) }), { filter: [low, done], filterGroup: undefined });
	assert.deepEqual(foldedFilters({ filter: [], filterGroup: any(done) }), { filter: [done], filterGroup: undefined });
	const kept = { filter: [low], filterGroup: any(done, is('PBE0')) };
	assert.deepEqual(foldedFilters(kept), kept);
	assert.deepEqual(foldedFilters({ filter: [], filterGroup: all(any(done, low)) }).filterGroup, all(any(done, low)));
});

test('a new row gets what must hold; of what any will do, nothing', () => {
	const asked = (settings: Partial<DatabaseConfig>) => askedFor(read(settings));
	assert.deepEqual(asked({ filter: [is('B3LYP'), done] }), { 方法: 'B3LYP', 完成: true });
	assert.deepEqual(asked({ filterGroup: any(is('B3LYP'), done) }), {});
	assert.deepEqual(asked({ filter: [done], filterGroup: all({ column: '标签', op: 'any', value: ['ts'] }, any(is('B3LYP'), low)) }), { 完成: true, 标签: ['ts'] });
	// Of any one filled in: that one.
	assert.deepEqual(asked({ filterGroup: any(is('B3LYP'), { column: '标题', op: 'contains', value: '' }) }), { 方法: 'B3LYP' });
});

test('a row just made is shown where it would be, though it does not pass', () => {
	const config = read({ filterGroup: any(done, low), sorts: [{ column: '标题', dir: 'desc' }] });
	const shown = visibleRows(rows, config);
	assert.equal(withMade(shown, rows, config, new Set(['a'])), shown);
	assert.deepEqual(withMade(shown, rows, config, new Set(['c'])).map((row) => row.slug), ['c', 'a', 'b']);
	assert.equal(withMade(shown, rows, config, new Set(['gone'])), shown);
});

test('a day by a word: what it is today, by the clock here', (context) => {
	const at = (year: number, month: number, date: number, hour = 12) => new Date(year, month - 1, date, hour);
	assert.deepEqual(relativeDays('today', at(2026, 10, 21, 0)), { from: '2026-10-21', to: '2026-10-21' });
	assert.deepEqual(relativeDays('today', at(2026, 10, 21, 23)), { from: '2026-10-21', to: '2026-10-21' });
	assert.deepEqual(relativeDays('yesterday', at(2027, 1, 1)), { from: '2026-12-31', to: '2026-12-31' });
	assert.deepEqual(relativeDays('tomorrow', at(2028, 2, 28)), { from: '2028-02-29', to: '2028-02-29' });
	assert.deepEqual(relativeDays('past-7-days', at(2026, 3, 3)), { from: '2026-02-25', to: '2026-03-03' });
	assert.deepEqual(relativeDays('next-7-days', at(2026, 12, 28)), { from: '2026-12-28', to: '2027-01-03' });
	// 2026-10-19 is a Monday, 2026-10-25 a Sunday.
	for (const date of [19, 21, 25]) assert.deepEqual(relativeDays('this-week', at(2026, 10, date)), { from: '2026-10-19', to: '2026-10-25' });
	assert.deepEqual(relativeDays('this-month', at(2026, 2, 10)), { from: '2026-02-01', to: '2026-02-28' });

	mock.timers.enable({ apis: ['Date'], now: at(2026, 10, 21) });
	context.after(() => mock.timers.reset());
	const on = (op: Filter['op'], value: string) => slugs({ filter: [{ column: '日期', op, value }] });
	assert.equal(on('is', 'this-week'), 'ab');
	assert.equal(on('is', 'yesterday'), 'a');
	assert.equal(on('is', 'next-7-days'), 'b');
	assert.equal(on('before', 'today'), 'a');
	assert.equal(on('after', 'today'), 'b');
	assert.equal(on('after', 'this-week'), '');
	assert.equal(on('is', '2026-10-20'), 'a');
	// The word is what is kept; the next day it is another.
	assert.equal(JSON.parse(writeConfig(read({ filter: [{ column: '日期', op: 'is', value: 'yesterday' }] }))).filter[0].value, 'yesterday');
	assert.deepEqual(askedFor(read({ filter: [{ column: '日期', op: 'is', value: 'this-week' }] })), { 日期: '2026-10-21' });
	assert.deepEqual(askedFor(read({ filter: [{ column: '日期', op: 'is', value: 'tomorrow' }] })), { 日期: '2026-10-22' });
	mock.timers.setTime(at(2026, 10, 23).getTime());
	assert.equal(on('is', 'yesterday'), 'b');
	// A day written with no quotes (read as midnight) is its day; a word in a column of words is a word.
	assert.equal(passes('2026-10-23T00:00:00.000Z', { column: '日期', op: 'is', value: 'today' }, 'date'), true);
	assert.equal(passes('today', { column: '备注', op: 'is', value: 'today' }, 'text'), true);
});
