import assert from 'node:assert/strict';
import test from 'node:test';

import { agoCompact, chatDay, dayBreaks, dayLabel, durationCompact, localDayStart } from '../src/retainnote/shell/chat-days.ts';
import { activityOf } from '../src/retainnote/shell/chat-status.ts';

const TODAY = localDayStart(new Date(2026, 11, 8, 15).getTime());
const at = (month: number, day: number, hour = 12, year = 2026) => new Date(year, month - 1, day, hour).getTime();

test('the day headings of 最近 (OpenChamber’s list by time): 今天, 昨天, the date, the year once it is not this one', () => {
	assert.equal(chatDay(at(12, 8, 1), TODAY)?.relation, 'today');
	assert.equal(chatDay(at(12, 9), TODAY)?.relation, 'today', 'a time to come counts as today');
	assert.equal(chatDay(at(12, 7, 23), TODAY)?.relation, 'yesterday');
	assert.equal(chatDay(at(12, 3), TODAY)?.dayKey, '2026-12-03');
	assert.equal(chatDay(0, TODAY), null);
	assert.equal(dayLabel(chatDay(at(12, 8), TODAY)!), '今天');
	assert.equal(dayLabel(chatDay(at(12, 7), TODAY)!), '昨天');
	assert.equal(dayLabel(chatDay(at(12, 3), TODAY)!, 'zh-CN'), '12月3日');
	assert.match(dayLabel(chatDay(at(12, 31, 12, 2025), TODAY)!, 'zh-CN'), /2025/u);
});

test('a heading where each older day begins; a row with no time joins the day above it; days only go down', () => {
	const breaks = dayBreaks([at(12, 8, 14), at(12, 8, 9), 0, at(12, 7), at(12, 3), at(12, 3, 1)], TODAY);
	assert.deepEqual(breaks.map(({ at: index, day }) => [index, day.relation]), [[0, 'today'], [3, 'yesterday'], [4, 'date']]);
	assert.deepEqual(dayBreaks([], TODAY), []);
});

test('how long ago and how long a turn ran, compact (OpenChamber’s row times)', () => {
	const now = at(12, 8, 15);
	assert.equal(agoCompact(now - 20_000, now), '1分钟');
	assert.equal(agoCompact(now - 3 * 3_600_000, now), '3小时');
	assert.equal(agoCompact(now - 2 * 86_400_000, now), '2天');
	assert.equal(agoCompact(now - 15 * 86_400_000, now), '2周');
	assert.equal(agoCompact(now - 70 * 86_400_000, now), '2个月');
	assert.equal(agoCompact(0, now), '');
	assert.equal(durationCompact(12_400), '12秒');
	assert.equal(durationCompact(185_000), '3分5秒');
	assert.equal(durationCompact(4_800_000), '1小时20分');
});

test('what a folded group shows: the most urgent of what it hides (a permission, a question, at work, failed, unseen)', () => {
	assert.equal(activityOf(['unseen', 'working', null]), 'working');
	assert.equal(activityOf(['failed', 'input', 'approval']), 'approval');
	assert.equal(activityOf(['unseen', 'failed']), 'failed');
	assert.equal(activityOf([null, null]), null);
});
