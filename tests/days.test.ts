import assert from 'node:assert/strict';
import test from 'node:test';

import { dayGroup, dayStart, shortDay } from '../src/retainnote/common/days.ts';

const now = new Date(2026, 11, 26, 10, 30).getTime();
const at = (month: number, day: number, hour = 12, year = 2026) => new Date(year, month - 1, day, hour).getTime();

test('a time is listed under the day it is, by the calendar, not by 24 hours', () => {
	assert.equal(dayStart(now), at(12, 26, 0));
	assert.equal(dayGroup(at(12, 26, 0), now), '今天');
	assert.equal(dayGroup(at(12, 25, 23), now), '昨天');
	assert.equal(dayGroup(at(12, 25, 0), now), '昨天');
	assert.equal(dayGroup(at(12, 24), now), '过去 7 天');
	assert.equal(dayGroup(at(12, 19, 0), now), '过去 7 天');
	assert.equal(dayGroup(at(12, 18), now), '过去 30 天');
	assert.equal(dayGroup(at(11, 25), now), '更早');
});

test('a day at a line’s end is short; another year says which', () => {
	assert.equal(shortDay(at(12, 26, 1), now), '今天');
	assert.equal(shortDay(at(12, 25, 1), now), '昨天');
	assert.equal(shortDay(at(12, 18), now), '12月18日');
	assert.equal(shortDay(at(12, 18, 12, 2025), now), '2025年12月18日');
});
