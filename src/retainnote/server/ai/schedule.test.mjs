import assert from 'node:assert/strict';
import test from 'node:test';

import { nextRun, previewSchedule, ruleOf } from './schedule.mjs';

/** A time on this machine's clock, as the rules count it. */
const at = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();
const next = (rule, after) => nextRun(ruleOf(rule), after);

test('a preview uses the scheduling clock, including short months, one-off and event rules', () => {
	for (const year of [2027, 2028]) {
		const now = at(year, 1, 1);
		const rule = { unit: 'monthly', monthDays: [31], hour: 8, minute: 15 };
		assert.deepEqual(previewSchedule(rule, now), {
			now, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			runs: [at(year, 1, 31, 8, 15), at(year, 2, year === 2028 ? 29 : 28, 8, 15), at(year, 3, 31, 8, 15)],
		});
		assert.deepEqual(previewSchedule({ unit: 'watch' }, now).runs, []);
		assert.deepEqual(previewSchedule({ unit: 'once', at: now }, now).runs, []);
		assert.deepEqual(previewSchedule({ unit: 'once', at: now + 1 }, now).runs, [now + 1]);
	}
	assert.throws(() => previewSchedule({ unit: 'weekly', weekdays: [] }));
});

test('every N minutes: the next mark counted from 0:00, past the last one of the day the next 0:00', () => {
	assert.equal(next({ unit: 'minute', interval: 30 }, at(2026, 11, 22, 9, 0)), at(2026, 11, 22, 9, 30));
	assert.equal(next({ unit: 'minute', interval: 30 }, at(2026, 11, 22, 9, 29) + 59_000), at(2026, 11, 22, 9, 30));
	assert.equal(next({ unit: 'minute', interval: 1 }, at(2026, 11, 22, 9, 0) + 1), at(2026, 11, 22, 9, 1));
	assert.equal(next({ unit: 'minute', interval: 7 }, at(2026, 11, 22, 23, 55)), at(2026, 11, 23, 0, 0));
});

test('minute previews keep elapsed intervals across both clock changes and reset at local midnight', () => {
	const zone = process.env.TZ;
	try {
		process.env.TZ = 'America/New_York';
		const rule = { unit: 'minute', interval: 15 };
		for (const start of ['2027-03-14T01:45:00-05:00', '2027-03-14T03:45:00-04:00', '2027-11-07T01:45:00-04:00', '2027-11-07T01:00:00-05:00']) {
			const now = Date.parse(start);
			const preview = previewSchedule(rule, now);
			assert.deepEqual(preview.runs, [15, 30, 45].map(minutes => now + minutes * 60_000));
		}
		assert.equal(next({ unit: 'minute', interval: 7 }, at(2027, 3, 14, 23, 59)), at(2027, 3, 15));
		assert.equal(next(rule, at(2027, 11, 7, 23, 15)), at(2027, 11, 7, 23, 30));
		assert.equal(next({ unit: 'daily', hour: 8 }, at(2027, 3, 13, 10)), at(2027, 3, 14, 8));
	} finally {
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	}
});

test('hourly: at its minute, this hour if still to come, else the next', () => {
	assert.equal(next({ unit: 'hourly', minute: 15 }, at(2026, 11, 22, 9, 10)), at(2026, 11, 22, 9, 15));
	assert.equal(next({ unit: 'hourly', minute: 15 }, at(2026, 11, 22, 9, 15)), at(2026, 11, 22, 10, 15));
	assert.equal(next({ unit: 'hourly', minute: 0 }, at(2026, 12, 31, 23, 30)), at(2027, 1, 1, 0, 0));
});

test('daily: today if its time is still to come, else tomorrow (the year turning)', () => {
	assert.equal(next({ unit: 'daily', hour: 8, minute: 0 }, at(2026, 11, 22, 7, 59)), at(2026, 11, 22, 8, 0));
	assert.equal(next({ unit: 'daily', hour: 8, minute: 0 }, at(2026, 11, 22, 8, 0)), at(2026, 11, 23, 8, 0));
	assert.equal(next({ unit: 'daily', hour: 8, minute: 0 }, at(2026, 12, 31, 9, 0)), at(2027, 1, 1, 8, 0));
});

test('weekly: the next of its days at its time; today past its time, a week on', () => {
	// 2026-11-22 is a Sunday.
	assert.equal(new Date(at(2026, 11, 22)).getDay(), 0);
	const weekdays = { unit: 'weekly', hour: 8, minute: 30, weekdays: [1, 2, 3, 4, 5] };
	// Sunday: Monday's.
	assert.equal(next(weekdays, at(2026, 11, 22, 12, 0)), at(2026, 11, 23, 8, 30));
	// Friday past its time: Monday's, over the weekend.
	assert.equal(next(weekdays, at(2026, 11, 27, 9, 0)), at(2026, 11, 30, 8, 30));
	// Friday before it: that Friday's.
	assert.equal(next(weekdays, at(2026, 11, 27, 8, 0)), at(2026, 11, 27, 8, 30));
	// One day only, today, past its time: a week on.
	assert.equal(next({ unit: 'weekly', hour: 8, minute: 30, weekdays: [0] }, at(2026, 11, 22, 9, 0)), at(2026, 11, 29, 8, 30));
	// Days given twice and out of order are the same days.
	assert.deepEqual(ruleOf({ unit: 'weekly', hour: 8, minute: 30, weekdays: [5, 1, 1] }).weekdays, [1, 5]);
});

test('monthly: its day at its time; a day the month has not is its last (February, April, a leap year)', () => {
	const on31 = { unit: 'monthly', hour: 9, minute: 0, monthDays: [31] };
	assert.equal(next(on31, at(2026, 1, 31, 10, 0)), at(2026, 2, 28, 9, 0));
	assert.equal(next(on31, at(2026, 2, 28, 10, 0)), at(2026, 3, 31, 9, 0));
	assert.equal(next(on31, at(2026, 3, 31, 10, 0)), at(2026, 4, 30, 9, 0));
	assert.equal(next(on31, at(2028, 2, 1)), at(2028, 2, 29, 9, 0));
	const on15 = { unit: 'monthly', hour: 9, minute: 0, monthDays: [15] };
	assert.equal(next(on15, at(2026, 11, 15, 8, 59)), at(2026, 11, 15, 9, 0));
	assert.equal(next(on15, at(2026, 12, 15, 9, 0)), at(2027, 1, 15, 9, 0));
	// Two days: the nearer one to come.
	assert.equal(next({ unit: 'monthly', hour: 9, minute: 0, monthDays: [1, 15] }, at(2026, 11, 2)), at(2026, 11, 15, 9, 0));
});

test('a rule that cannot be run is refused', () => {
	for (const rule of [null, { unit: 'yearly' }, { unit: 'minute', interval: 0 }, { unit: 'daily', hour: 24 }, { unit: 'weekly', weekdays: [] }, { unit: 'monthly', monthDays: [32] }]) {
		assert.throws(() => ruleOf(rule), (error) => error.statusCode === 400, JSON.stringify(rule));
	}
});
