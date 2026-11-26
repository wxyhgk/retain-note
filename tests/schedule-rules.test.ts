import assert from 'node:assert/strict';
import test from 'node:test';

import { applyPreset, describeRule, inferPreset, type ScheduleRule } from '../src/retainnote/ai/automations/schedule-rules.ts';

const daily: ScheduleRule = { unit: 'daily', interval: 1, hour: 8, minute: 5, weekdays: null, monthDays: null };

test('定时任务: a rule said in words', () => {
	assert.equal(describeRule({ ...daily, unit: 'minute', interval: 30 }), '每 30 分钟');
	assert.equal(describeRule({ ...daily, unit: 'hourly' }), '每小时的第 5 分');
	assert.equal(describeRule(daily), '每天 08:05');
	assert.equal(describeRule({ ...daily, unit: 'weekly', weekdays: [1, 2, 3, 4, 5] }), '工作日 08:05');
	// Monday first, Sunday last.
	assert.equal(describeRule({ ...daily, unit: 'weekly', weekdays: [0, 3, 1] }), '每周一、三、日 08:05');
	assert.equal(describeRule({ ...daily, unit: 'monthly', monthDays: [1, 31] }), '每月 1 日、31 日 08:05');
});

test('定时任务: a preset applied keeps the time; the preset a rule is', () => {
	const weekdays = applyPreset('weekdays', daily);
	assert.deepEqual(weekdays, { ...daily, unit: 'weekly', weekdays: [1, 2, 3, 4, 5] });
	assert.equal(inferPreset(weekdays), 'weekdays');
	// 每周 from 工作日: one day, Monday.
	assert.deepEqual(applyPreset('weekly', weekdays).weekdays, [1]);
	assert.deepEqual(applyPreset('weekly', { ...daily, unit: 'weekly', weekdays: [2, 4] }).weekdays, [2, 4]);
	assert.deepEqual(applyPreset('monthly', daily).monthDays, [1]);
	assert.equal(applyPreset('minutes', daily).interval, 30);
	assert.equal(applyPreset('hourly', daily).minute, 5);
	assert.equal(inferPreset({ ...daily, unit: 'minute', interval: 5 }), 'minutes');
});
