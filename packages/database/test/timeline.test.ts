import { strict as assert } from 'node:assert';
import test from 'node:test';

import { calendarColumn, endColumn } from '../calendar.ts';
import { newView, readConfig, renamedInViews, switchView, viewName, writeConfig } from '../config.ts';
import { dayAfter, dayAt, dayNumber, draggedSpan, LAST_DAY, movedDays, spanOf, stretches } from '../timeline.ts';

const row = (from?: unknown, to?: unknown) => ({ props: { 始: from, 止: to } });

test('the days a row is on, and what is not right with them', () => {
	const span = (from: unknown, to: unknown, end: string | null = '止') => { const { from: a, to: b, problem } = spanOf(row(from, to), '始', end); return [a, b, problem]; };
	assert.deepEqual(span('2026-12-30', '2027-01-02'), ['2026-12-30', '2027-01-02', null]);
	assert.deepEqual(span('2026-12-30', undefined), ['2026-12-30', '2026-12-30', null]);
	assert.deepEqual(span('2026-12-30', '下周'), ['2026-12-30', '2026-12-30', 'bad-end']);
	assert.deepEqual(span('2026-12-30', '2026-12-01'), ['2026-12-30', '2026-12-30', 'backwards']);
	assert.deepEqual(span('去年', '2026-12-01'), ['2026-12-01', '2026-12-01', 'no-start']);
	assert.deepEqual(span(null, ''), [null, null, 'none']);
	assert.deepEqual(span('2026-02-31', undefined), [null, null, 'unread']);
	// With no column for the ends, what is in it has no say.
	assert.deepEqual(span('2026-12-30', '2026-12-01', null), ['2026-12-30', '2026-12-30', null]);
});

test('dragged: whole, both days; by an end, that one, not past the other; months of any length; within the days there are', () => {
	assert.deepEqual(movedDays(row('2028-02-27', '2028-03-01'), '始', '止', 'all', 2), { 始: '2028-02-29', 止: '2028-03-03' });
	assert.deepEqual(movedDays(row('2026-12-30'), '始', '止', 'all', 3), { 始: '2027-01-02' });
	assert.deepEqual(movedDays(row('2026-12-30'), '始', '止', 'to', 3), { 止: '2027-01-02' });
	assert.deepEqual(movedDays(row('2026-12-03', '2026-12-05'), '始', '止', 'from', 9), { 始: '2026-12-05' });
	assert.deepEqual(movedDays(row('2026-12-03', '2026-12-05'), '始', '止', 'to', -9), { 止: '2026-12-03' });
	// An end before its start stays as far before it; its last day dragged puts it right.
	assert.deepEqual(movedDays(row('2026-12-05', '2026-12-01'), '始', '止', 'all', 1), { 始: '2026-12-06', 止: '2026-12-02' });
	assert.deepEqual(movedDays(row('2026-12-05', '2026-12-01'), '始', '止', 'to', 2), { 止: '2026-12-07' });
	assert.deepEqual(movedDays(row('去年', '2026-12-01'), '始', '止', 'all', 1), { 止: '2026-12-02' });
	assert.deepEqual(movedDays(row('2026-12-05', '下周'), '始', '止', 'all', 1), { 始: '2026-12-06' });
	assert.deepEqual(movedDays(row(), '始', '止', 'all', 1), {});
	assert.deepEqual(movedDays(row('2026-12-05'), '始', null, 'to', 1), {});
	assert.deepEqual(draggedSpan({ from: '9999-12-30', to: '9999-12-31' }, 'all', 5), { from: '9999-12-30', to: '9999-12-31' });
	assert.equal(dayAt(LAST_DAY + 10), '9999-12-31');
	assert.equal(dayAfter('0001-01-01', -1), '0001-01-01');
	assert.equal(dayAt(dayNumber('1969-12-31')), '1969-12-31');
});

test('along the top: days, weeks and months, whole, over a year’s end', () => {
	const at = (day: string) => dayNumber(day);
	const said = (list: Array<{ from: number; to: number }>) => list.map(({ from, to }) => [dayAt(from), to - from]);
	const month = stretches('month', at('2026-12-30'), at('2027-01-02'), 1);
	assert.deepEqual(said(month.over), [['2026-12-01', 31], ['2027-01-01', 31]]);
	assert.deepEqual(said(month.under), [['2026-12-30', 1], ['2026-12-31', 1], ['2027-01-01', 1]]);
	assert.deepEqual(said(stretches('quarter', at('2026-12-30'), at('2027-01-05'), 1).under), [['2026-12-28', 7], ['2027-01-04', 7]]);
	assert.deepEqual(said(stretches('quarter', at('2026-12-30'), at('2027-01-02'), 0).under), [['2026-12-27', 7]]);
	const year = stretches('year', at('2028-02-10'), at('2028-03-02'), 1);
	assert.deepEqual(said(year.over), [['2028-01-01', 366]]);
	assert.deepEqual(said(year.under), [['2028-02-01', 29], ['2028-03-01', 31]]);
});

test('a timeline’s settings kept: what is as a new one has it left out, what is not right dropped, following the columns', () => {
	const columns = [{ name: '始', type: 'date' }, { name: '止', type: 'date' }, { name: '注', type: 'text' }];
	const written = JSON.stringify({ columns, view: 'timeline', calendarBy: '始', endBy: '止', timelineScale: 'year', timelineTitles: false }, null, 2);
	assert.equal(writeConfig(readConfig(written)), written);
	assert.equal(writeConfig({ ...readConfig(written), timelineScale: 'month', timelineTitles: undefined, endBy: undefined }), JSON.stringify({ columns, view: 'timeline', calendarBy: '始' }, null, 2));
	const wrong = readConfig(JSON.stringify({ columns, view: 'timeline', endBy: '注', timelineScale: 'decade', timelineTitles: 'no' }));
	assert.deepEqual([wrong.endBy, wrong.timelineScale, wrong.timelineTitles], [undefined, undefined, undefined]);
	// The end chosen alone: they start on the other; one column for both is a start.
	assert.deepEqual([calendarColumn({ ...wrong, endBy: '始' })?.name, endColumn({ ...wrong, endBy: '始' })?.name], ['止', '始']);
	assert.equal(endColumn({ ...wrong, calendarBy: '始', endBy: '始' }), null);
	const config = readConfig(written);
	assert.equal(renamedInViews(config.views, '止', '到期')[0]!.endBy, '到期');
	const view = newView(config, 'timeline', '');
	assert.deepEqual([view.type, view.calendarBy, viewName(view)], ['timeline', '始', '时间线']);
	const both = { ...config, views: [...config.views, view] };
	assert.equal(switchView(switchView(both, 1), 0).endBy, '止');
	assert.equal(switchView(both, 1).endBy, undefined);
});

test('a view added by a RetainNote from before timelines: what it left of the first one’s at the top is that one’s again', () => {
	const columns = [{ name: '始', type: 'date' }, { name: '止', type: 'date' }];
	const config = readConfig(JSON.stringify({ columns, views: [{ id: 'aaaaaa', type: 'table', calendarBy: '始' }, { id: 'bbbbbb', name: '二', type: 'table' }], endBy: '止', timelineScale: 'week' }));
	assert.deepEqual(config.views.map((view) => [view.endBy, view.timelineScale]), [['止', 'week'], [undefined, undefined]]);
	assert.deepEqual(Object.keys(JSON.parse(writeConfig(config))), ['columns', 'views']);
});
