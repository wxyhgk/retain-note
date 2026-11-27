import assert from 'node:assert/strict';
import test from 'node:test';

import { dayOf, mentionDates } from '../src/retainnote/editor/mention-dates.ts';

const now = new Date(2026, 10, 30, 23, 30);

test('@ dates: found by pinyin initials, pinyin, English or the Chinese name; written as the day it is', () => {
	assert.deepEqual(mentionDates(now, 'jt'), [{ label: '今天', date: '2026-11-30' }]);
	assert.deepEqual(mentionDates(now, 'ming'), [{ label: '明天', date: '2026-12-01' }]);
	assert.deepEqual(mentionDates(now, 'yes'), [{ label: '昨天', date: '2026-11-29' }]);
	assert.deepEqual(mentionDates(now, '今'), [{ label: '今天', date: '2026-11-30' }]);
	assert.deepEqual(mentionDates(now, 'to').map((day) => day.label), ['今天', '明天']);
});

test('@ dates: nothing until something meaning one is typed (the files and pages come first)', () => {
	assert.deepEqual(mentionDates(now, ''), []);
	assert.deepEqual(mentionDates(now, 'j'), []);
	assert.deepEqual(mentionDates(now, 'opt'), []);
	assert.equal(dayOf(new Date(2026, 0, 1), -1), '2025-12-31');
});
