import assert from 'node:assert/strict';
import test from 'node:test';

import type { UsageHour } from '../src/retainnote/api/ai.ts';
import { csvTextCell, formatUsageCsv, formatUsageJson, usageExportFileName } from '../src/retainnote/shell/dialogs/usage/export.ts';
import {
	OTHER,
	addDays,
	busiestHours,
	busiestWeekday,
	dayStarts,
	dayValues,
	defaultUnit,
	heatLevels,
	heatmapRange,
	hourStarts,
	hourValues,
	legendHidden,
	mainCurrency,
	periodIndex,
	periodStarts,
	quietestHour,
	rangeOf,
	seriesOrder,
	shownSeries,
	streaks,
	trendBars,
	trendUnits,
} from '../src/retainnote/shell/dialogs/usage/model.ts';

// 设置 › AI › 用量's charts (after Kettu's usage model): the server's hours bucketed into the trend's bars, the year's
// days and their streaks, the hours of the day; and the export's CSV and JSON.

function hour(at: Date, agent: string, model: string, counts: Partial<Omit<UsageHour, 'at' | 'agent' | 'model'>> = {}): UsageHour {
	const input = counts.input ?? 0;
	const output = counts.output ?? 0;
	return { at: at.getTime(), agent, agentName: counts.agentName ?? agent, model, turns: counts.turns ?? 1, input, output, cacheRead: 0, cacheWrite: 0, tokens: input + output, cost: counts.cost ?? {} };
}

const day = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);

test('ranges are local days, today the last; all of it from the first hour used', () => {
	const today = day(2026, 12, 7).getTime();
	assert.deepEqual(rangeOf(7, today, null), { from: day(2026, 12, 1).getTime(), to: day(2026, 12, 8).getTime() });
	assert.deepEqual(rangeOf(null, today, day(2026, 11, 20, 15).getTime()), { from: day(2026, 11, 20).getTime(), to: day(2026, 12, 8).getTime() });
	assert.deepEqual(rangeOf(null, today, null), { from: today, to: day(2026, 12, 8).getTime() });
	// The units offered, and the one taken unless another is chosen.
	assert.deepEqual(trendUnits(7), ['hour', 'day']);
	assert.deepEqual(trendUnits(30), ['day', 'week']);
	assert.deepEqual(trendUnits(90), ['day', 'week', 'month']);
	assert.deepEqual(trendUnits(1000), ['week', 'month']);
	assert.equal(defaultUnit(7), 'day');
	assert.equal(defaultUnit(200), 'week');
	assert.equal(defaultUnit(1000), 'month');
});

test('periods: hours of the days, weeks and months clipped to the range, found by where a time falls', () => {
	const range = { from: day(2026, 11, 26).getTime(), to: day(2026, 12, 8).getTime() };
	assert.equal(hourStarts({ from: day(2026, 12, 7).getTime(), to: day(2026, 12, 8).getTime() }).length, 25);
	assert.equal(dayStarts(range).length, 13);
	// Weeks from Monday: Thu 26 Nov (clipped), Mon 30 Nov, Mon 7 Dec.
	assert.deepEqual(periodStarts(range, 'week', 1), [day(2026, 11, 26), day(2026, 11, 30), day(2026, 12, 7), day(2026, 12, 8)].map((at) => at.getTime()));
	assert.deepEqual(periodStarts(range, 'month', 1), [day(2026, 11, 26), day(2026, 12, 1), day(2026, 12, 8)].map((at) => at.getTime()));
	const weeks = periodStarts(range, 'week', 1);
	assert.equal(periodIndex(weeks, day(2026, 11, 26).getTime()), 0);
	assert.equal(periodIndex(weeks, day(2026, 12, 6, 23).getTime()), 1);
	assert.equal(periodIndex(weeks, day(2026, 12, 7, 23).getTime()), 2);
	assert.equal(periodIndex(weeks, day(2026, 12, 8).getTime()), -1);
	assert.equal(periodIndex(weeks, day(2026, 11, 25, 23).getTime()), -1);
});

test('the trend: bars per period, each series its part in the metric; the hours outside the range left out', () => {
	const hours = [
		hour(day(2026, 12, 1, 9), 'claude', 'sonnet', { input: 100, output: 50, cost: { USD: 0.5 } }),
		hour(day(2026, 12, 1, 15), 'pi', 'deepseek', { input: 10, cost: { USD: 0.01, CNY: 3 } }),
		hour(day(2026, 12, 3, 10), 'pi', 'deepseek', { input: 20, turns: 2 }),
		// The day before the range.
		hour(day(2026, 11, 30, 23), 'pi', 'deepseek', { input: 1000 }),
	];
	const range = rangeOf(7, day(2026, 12, 7).getTime(), null);
	const order = seriesOrder(hours, 'agent');
	// The most tokens ever first: pi (1030) under Claude (150).
	assert.deepEqual(order.keys, ['pi', 'claude']);
	const days = trendBars(hours, periodStarts(range, 'day', 1), 'tokens', 'USD', order.of);
	assert.equal(days.length, 7);
	assert.deepEqual(days[0], { from: day(2026, 12, 1).getTime(), to: day(2026, 12, 2).getTime(), total: 160, bySeries: { claude: 150, pi: 10 } });
	assert.deepEqual(days[2]!.bySeries, { pi: 20 });
	assert.equal(days[1]!.total, 0);
	assert.deepEqual(trendBars(hours, periodStarts(range, 'day', 1), 'turns', 'USD', order.of)[2]!.bySeries, { pi: 2 });
	// Cost in the currency counted only: the CNY of pi's is not added to dollars.
	assert.deepEqual(trendBars(hours, periodStarts(range, 'day', 1), 'cost', 'USD', order.of)[0]!.bySeries, { claude: 0.5, pi: 0.01 });
	assert.equal(mainCurrency(hours), 'CNY');
	// By the hour: 7 × 24 bars, the 9 o'clock of the first day Claude's.
	const byHour = trendBars(hours, periodStarts(range, 'hour', 1), 'tokens', 'USD', order.of);
	assert.equal(byHour.length, 168);
	assert.deepEqual(byHour[9]!.bySeries, { claude: 150 });
	// By model.
	assert.deepEqual(seriesOrder(hours, 'model').keys, ['deepseek', 'sonnet']);
});

test('past eight series, the rest folded into one; the legend never hides them all', () => {
	const hours = Array.from({ length: 10 }, (_, i) => hour(day(2026, 12, 1, i), `ai${i}`, 'm', { input: 100 - i }));
	const order = seriesOrder(hours, 'agent');
	assert.equal(order.keys.length, 8);
	assert.deepEqual(order.keys.slice(0, 7), ['ai0', 'ai1', 'ai2', 'ai3', 'ai4', 'ai5', 'ai6']);
	assert.equal(order.keys[7], OTHER);
	assert.equal(order.of(hours[9]!), OTHER);
	assert.equal(order.of(hours[3]!), 'ai3');
	const bars = trendBars(hours, dayStarts({ from: day(2026, 12, 1).getTime(), to: day(2026, 12, 2).getTime() }), 'tokens', 'USD', order.of);
	assert.equal(bars[0]!.bySeries[OTHER], 93 + 92 + 91);
	// The legend: pressing the only one shown left does nothing; hiding all is showing all.
	assert.deepEqual(shownSeries(['a', 'b'], ['a', 'b']), ['a', 'b']);
	assert.deepEqual(legendHidden(['a', 'b'], ['b'], []), ['a']);
	assert.deepEqual(legendHidden(['a', 'b'], [], ['a']), ['a']);
});

test('the year: 53 weeks from the week’s first day, days by quartile, the streak under way and the longest', () => {
	const today = day(2026, 12, 7).getTime();
	const year = heatmapRange(today, 1);
	// Monday 7 Dec is the last column's first day.
	assert.equal(year.from, addDays(today, -52 * 7));
	assert.equal(dayStarts(year).length - 1, 52 * 7 + 1);

	const days = [0, 1, 2, 3, 4, 5, 6].map((n) => day(2026, 12, 1 + n).getTime());
	// Used 1, 2, then 4, 5, 6; not today (the 7th) yet.
	const values = [3, 1, 0, 2, 5, 4, 0];
	assert.deepEqual(streaks(days, values, today), { current: 3, longest: { days: 3, from: days[3], to: days[5] } });
	// Today used: the streak takes it in.
	assert.equal(streaks(days, [...values.slice(0, 6), 1], today).current, 4);
	// A day missed before today ends it.
	assert.equal(streaks(days, [1, 1, 1, 1, 1, 0, 0], today).current, 0);
	assert.deepEqual(streaks(days, [0, 0, 0, 0, 0, 0, 0], today), { current: 0, longest: null });

	assert.deepEqual(heatLevels([0, 1, 2, 3, 4, 100]), [0, 1, 1, 2, 3, 4]);
	assert.deepEqual(heatLevels([0, 0]), [0, 0]);
	// Saturday the 5th has the most (5 of 15).
	assert.deepEqual(busiestWeekday(days, values, 1), { weekday: 6, share: 5 / 15 });

	const hours = [hour(day(2026, 12, 2, 9), 'pi', 'm', { input: 7 }), hour(day(2026, 12, 2, 22), 'pi', 'm', { input: 3 })];
	assert.deepEqual(dayValues(hours, dayStarts({ from: days[0]!, to: addDays(days[6]!, 1) }), 'tokens', 'USD'), [0, 10, 0, 0, 0, 0, 0]);
});

test('the hours of the day: the range’s, the busiest nine in a row across midnight, the quietest', () => {
	const hours = [hour(day(2026, 12, 2, 23), 'pi', 'm', { input: 5 }), hour(day(2026, 12, 3, 1), 'pi', 'm', { input: 5 }), hour(day(2026, 12, 3, 12), 'pi', 'm', { input: 1 }), hour(day(2026, 11, 1, 12), 'pi', 'm', { input: 99 })];
	const values = hourValues(hours, { from: day(2026, 12, 1).getTime(), to: day(2026, 12, 8).getTime() }, 'tokens', 'USD');
	assert.equal(values[23], 5);
	assert.equal(values[1], 5);
	assert.equal(values[12], 1);
	const span = busiestHours(values, 9)!;
	// 17:00 to 02:00 holds the 10 of 11 (the first of equal starts).
	assert.equal(span.from, 17);
	assert.equal(span.share, 10 / 11);
	assert.equal(quietestHour(values), 0);
	assert.equal(busiestHours(new Array(24).fill(0)), null);
	assert.equal(quietestHour(new Array(24).fill(0)), null);
});

test('CSV cells: commas, quotes and line breaks quoted; what a spreadsheet would take for a formula made text', () => {
	assert.equal(csvTextCell('plain'), 'plain');
	assert.equal(csvTextCell('a,b'), '"a,b"');
	assert.equal(csvTextCell('say "hi"'), '"say ""hi"""');
	assert.equal(csvTextCell('two\nlines'), '"two\nlines"');
	assert.equal(csvTextCell('=SUM(A1)'), "'=SUM(A1)");
	assert.equal(csvTextCell('-1'), "'-1");
	assert.equal(csvTextCell('@cmd'), "'@cmd");
	assert.equal(csvTextCell('+x,y'), `"'+x,y"`);
});

test('the export: the sum, each model and AI, each period; JSON with the hours of the day', () => {
	const hours = [
		hour(day(2026, 12, 1, 9), 'claude', 'sonnet', { agentName: 'Claude', input: 100, output: 50, cost: { USD: 0.5 } }),
		hour(day(2026, 12, 3, 10), 'pi', '', { input: 50, turns: 2 }),
		hour(day(2026, 11, 1, 10), 'pi', 'old', { input: 1 }),
	];
	const range = rangeOf(7, day(2026, 12, 7).getTime(), null);
	const input = { hours, range, unit: 'day' as const, firstDay: 1, unknownModel: '(none)', exportedAt: Date.UTC(2026, 11, 7), timezone: 'Asia/Shanghai' };
	assert.equal(usageExportFileName(range), 'retainnote-usage-2026-12-01-to-2026-12-07');
	const csv = formatUsageCsv(input);
	assert.ok(csv.startsWith('﻿'));
	const lines = csv.slice(1).trimEnd().split('\r\n');
	assert.equal(lines[0], 'section,name,key,agents,total_tokens,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,turns,cost_usd,share_percent');
	assert.equal(lines[1], 'summary,RetainNote,2026-12-01..2026-12-07,Claude; pi,200,150,50,0,0,3,0.5,100');
	assert.deepEqual(
		lines.slice(2).map((line) => line.split(',').slice(0, 3).join(',')),
		['model,sonnet,sonnet', 'model,(none),', 'agent,Claude,claude', 'agent,pi,pi', 'daily,2026-12-01,2026-12-01', 'daily,2026-12-03,2026-12-03'],
	);
	assert.equal(lines[2], 'model,sonnet,sonnet,Claude,150,100,50,0,0,1,0.5,75');
	const json = JSON.parse(formatUsageJson(input));
	assert.equal(json.schemaVersion, 1);
	assert.deepEqual(json.range, { from: '2026-12-01', to: '2026-12-07' });
	assert.equal(json.timezone, 'Asia/Shanghai');
	assert.deepEqual(json.totals, { tokens: 200, input: 150, output: 50, cacheRead: 0, cacheWrite: 0, turns: 3, cost: { USD: 0.5 } });
	assert.deepEqual(json.breakdowns.agents.map((row: { key: string; share: number }) => [row.key, row.share]), [['claude', 0.75], ['pi', 0.25]]);
	assert.deepEqual(json.series.points.map((point: { at: string; tokens: number }) => [point.at, point.tokens]), [['2026-12-01', 150], ['2026-12-03', 50]]);
	assert.equal(json.timeOfDay.length, 24);
	assert.equal(json.timeOfDay[9].tokens, 150);
	assert.equal(json.timeOfDay[10].turns, 2);
});
