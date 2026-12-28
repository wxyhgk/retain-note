import { strict as assert } from 'node:assert';
import test from 'node:test';

import { dayIn, monthAfter, monthDays, rowsByDay, today, weekday, weekStart } from '../calendar.ts';

test('a month in whole weeks, from the day a week starts with', () => {
	const december = monthDays('2026-12', 1);
	assert.deepEqual([december[0], december.at(-1), december.length], ['2026-11-30', '2027-01-03', 35]);
	const sunday = monthDays('2026-12', 0);
	assert.deepEqual([sunday[0], sunday.at(-1), sunday.length], ['2026-11-29', '2027-01-02', 35]);
	// Four weeks to the day; six.
	assert.equal(monthDays('2027-02', 1).length, 28);
	assert.equal(monthDays('2026-08', 1).length, 42);
	assert.ok(monthDays('2028-02', 1).includes('2028-02-29'));
	for (const first of [0, 1, 6]) assert.equal(weekday(monthDays('2026-10', first)[0]!), first);
	assert.deepEqual([monthAfter('2026-12', 1), monthAfter('2026-01', -1), monthAfter('2026-03', -1)], ['2027-01', '2025-12', '2026-02']);
	assert.equal(today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('a week starts as the language has it', () => {
	assert.deepEqual(['zh-CN', 'zh', 'en-US', 'en', 'de'].map(weekStart), [1, 1, 0, 0, 1]);
	assert.equal(weekStart('not a language'), 1);
});

test('rows on their days in their order; what is no day there is, among those with none', () => {
	assert.deepEqual(['2026-12-05', '2026-12-05T00:00:00.000Z', '2026-02-31', '去年', '', null, 2026, ['2026-12-05']].map(dayIn), ['2026-12-05', '2026-12-05', null, null, null, null, null, null]);
	const row = (slug: string, day: unknown) => ({ slug, title: slug, icon: '', props: { 日期: day } });
	const { days, none } = rowsByDay([row('b', '2026-12-05'), row('x', '去年'), row('a', '2026-12-05'), row('c', '2026-12-06'), row('y', undefined)], '日期', null, monthDays('2026-12', 1));
	assert.deepEqual([...days].map(([day, rows]) => [day, rows.map((each) => each.slug)]), [['2026-12-05', ['b', 'a']], ['2026-12-06', ['c']]]);
	assert.deepEqual(none.map((each) => each.slug), ['x', 'y']);
});

test('rows from a day to another are on each, over the weeks’ and the months’ ends', () => {
	const row = (slug: string, from: unknown, to: unknown) => ({ slug, title: slug, icon: '', props: { 始: from, 止: to } });
	const { days, none } = rowsByDay([row('a', '2026-11-20', '2026-12-01'), row('b', '2026-12-05', '2026-12-08'), row('c', '2026-12-09', '2026-12-01'), row('d', null, null), row('e', '0001-01-01', '9999-12-31')], '始', '止', monthDays('2026-12', 1));
	assert.deepEqual([...days].filter(([, rows]) => rows.some((each) => each.slug === 'a')).map(([day]) => day), ['2026-11-30', '2026-12-01']);
	assert.deepEqual([...days].filter(([, rows]) => rows.some((each) => each.slug === 'b')).map(([day]) => day), ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']);
	assert.deepEqual(days.get('2026-12-09')!.map((each) => each.slug), ['c', 'e']);
	assert.deepEqual(none.map((each) => each.slug), ['d']);
	assert.equal(days.size, 35);
});
