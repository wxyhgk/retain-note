// From Kettu: src/renderer/src/features/usage/model.ts (adapted)
//
// 用量's arithmetic (UsageSettings.tsx): local days, hours, weeks and months; the trend's bars stacked by AI or model;
// the year's days and their streaks; the hours of the day. All of it summed from the server's hours
// (server/ai/ai-usage.mjs `series`: what was used in each local hour, by AI and model). Pure, so tested without a page
// (tests/usage-charts.test.ts). Kettu sums its host's rows per day; here the hours are the rows.

import type { UsageHour } from '../../../api/ai.ts';

/** What the charts count: tokens, turns (轮), or what was spent in one currency. */
export type Metric = 'tokens' | 'turns' | 'cost';
/** What the trend's bars are stacked by. */
export type GroupBy = 'agent' | 'model';
export type TrendUnit = 'hour' | 'day' | 'week' | 'month';

/** Local days as [from, to): day starts, `to` the day after the last. */
export interface DayRange {
	from: number;
	to: number;
}

export const HEATMAP_WEEKS = 53;
/** Up to this many days the trend has a bar per day unless asked otherwise, beyond it one per week. */
export const DAILY_BARS = 92;
/** Up to this many days, two years, a bar per week, beyond it one per month. */
export const WEEKLY_DAYS = 731;
/** The most bars a unit is offered for: beyond it a bar is thinner than a pixel and a half in the settings' width. */
export const MOST_BARS = 200;
/** The series with a colour of their own; the rest folded into one (`OTHER`). */
export const SERIES_COLORS = 8;
/** The key of the series the rest are folded into. */
export const OTHER = '\u0000other';

const HOUR_MS = 3_600_000;

/** The start of the local day `at` falls in. */
export function dayOf(at: number): number {
	const date = new Date(at);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** `n` local days after `day`, through daylight saving changes. */
export function addDays(day: number, n: number): number {
	const date = new Date(day);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n).getTime();
}

/** The start of the week `day` is in, the week beginning on `firstDay` (0 Sunday, as `Date.getDay`). */
export function weekStartOf(day: number, firstDay: number): number {
	return addDays(day, -((new Date(day).getDay() - firstDay + 7) % 7));
}

export function monthStartOf(day: number): number {
	const date = new Date(day);
	return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

/** The last `days` local days, today the last; `days` null: from the day of `first` (the first hour used), or today. */
export function rangeOf(days: number | null, today: number, first: number | null): DayRange {
	const to = addDays(today, 1);
	if (days === null) return { from: first === null ? today : Math.min(dayOf(first), today), to };
	return { from: addDays(today, 1 - days), to };
}

/** How many local days the range holds. */
export function dayCount(range: DayRange): number {
	return dayStarts(range).length - 1;
}

/** The heatmap's days: 53 week columns, the last one this week's. */
export function heatmapRange(today: number, firstDay: number): DayRange {
	return { from: addDays(weekStartOf(today, firstDay), -(HEATMAP_WEEKS - 1) * 7), to: addDays(today, 1) };
}

/** The day starts of [from, to), and `to` itself: n days take n + 1 values. */
export function dayStarts(range: DayRange): number[] {
	const starts: number[] = [];
	for (let day = range.from; day < range.to; day = addDays(day, 1)) starts.push(day);
	starts.push(range.to);
	return starts;
}

/**
 * The local hour starts of [from, to), and `to` itself, always ascending. An hour the clocks skip is left out and one
 * they repeat is counted twice, so such a day has 23 or 25.
 */
export function hourStarts(range: DayRange): number[] {
	const date = new Date(range.from);
	const starts = [range.from];
	let last = range.from;
	for (let hour = 1; last < range.to; hour++) {
		const local = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour).getTime();
		const next = Math.min(local, range.to);
		// An hour the clocks repeat leaves a gap of more than one, filled with real hours.
		for (; next - last > HOUR_MS; last += HOUR_MS) starts.push(last + HOUR_MS);
		// One they skip lands on the next hour.
		if (next > last) {
			starts.push(next);
			last = next;
		}
	}
	return starts;
}

/** The starts of the range's periods of `unit`, and `to`: the first week or month clipped to the range's first day. */
export function periodStarts(range: DayRange, unit: TrendUnit, firstDay: number): number[] {
	if (unit === 'hour') return hourStarts(range);
	const days = dayStarts(range);
	if (unit === 'day') return days;
	const starts: number[] = [];
	for (const day of days.slice(0, -1)) {
		const start = Math.max(unit === 'week' ? weekStartOf(day, firstDay) : monthStartOf(day), range.from);
		if (starts[starts.length - 1] !== start) starts.push(start);
	}
	starts.push(range.to);
	return starts;
}

/**
 * The units the trend can be drawn in for a range of `days` days: by the hour up to a week, and the others while they
 * make from 2 to `MOST_BARS` bars (a range of one day: its hours and the day).
 */
export function trendUnits(days: number): TrendUnit[] {
	const units: TrendUnit[] = [];
	if (days <= 7) units.push('hour');
	if (days <= MOST_BARS) units.push('day');
	if (days >= 14 && days / 7 <= MOST_BARS) units.push('week');
	if (days >= 60) units.push('month');
	return units;
}

/** The unit the trend takes unless another is chosen: by the day up to `DAILY_BARS` days, by the week up to two years. */
export function defaultUnit(days: number): TrendUnit {
	return days > WEEKLY_DAYS ? 'month' : days > DAILY_BARS ? 'week' : 'day';
}

/** The currency the cost is counted in: the one most was spent in, US dollars when nothing was. */
export function mainCurrency(hours: readonly UsageHour[]): string {
	const sums = new Map<string, number>();
	for (const hour of hours) for (const [currency, amount] of Object.entries(hour.cost)) sums.set(currency, (sums.get(currency) ?? 0) + amount);
	let best = 'USD';
	for (const [currency, amount] of sums) if (amount > (sums.get(best) ?? 0)) best = currency;
	return best;
}

/** An hour's amount in the metric; cost only in `currency` (another currency's is not added to it). */
export function metricValue(hour: Pick<UsageHour, 'tokens' | 'turns' | 'cost'>, metric: Metric, currency: string): number {
	if (metric === 'tokens') return hour.tokens;
	if (metric === 'turns') return hour.turns;
	return hour.cost[currency] ?? 0;
}

/** The index of the period `at` falls in, from the starts `periodStarts` gives; -1 outside them. */
export function periodIndex(starts: readonly number[], at: number): number {
	if (starts.length < 2 || at < starts[0]! || at >= starts[starts.length - 1]!) return -1;
	let low = 0;
	let high = starts.length - 1;
	while (high - low > 1) {
		const middle = (low + high) >> 1;
		if (starts[middle]! <= at) low = middle;
		else high = middle;
	}
	return low;
}

/** The series an hour is in when stacked by `groupBy`: its AI, or its model ('' when it said none). */
export function seriesKey(hour: Pick<UsageHour, 'agent' | 'model'>, groupBy: GroupBy): string {
	return groupBy === 'agent' ? hour.agent : hour.model;
}

/**
 * The series, the most tokens ever first, and what each hour's series is drawn as. Over everything ever used, not the
 * range, so that a colour follows its AI or model whatever the range, the metric or the unit; past `SERIES_COLORS`, the
 * rest folded into one (`OTHER`).
 */
export function seriesOrder(hours: readonly UsageHour[], groupBy: GroupBy, most = SERIES_COLORS): { keys: string[]; names: Map<string, string>; of: (hour: UsageHour) => string } {
	const sums = new Map<string, { tokens: number; turns: number }>();
	const names = new Map<string, string>();
	for (const hour of hours) {
		const key = seriesKey(hour, groupBy);
		const sum = sums.get(key) ?? { tokens: 0, turns: 0 };
		sum.tokens += hour.tokens;
		sum.turns += hour.turns;
		sums.set(key, sum);
		if (groupBy === 'agent' && !names.has(key)) names.set(key, hour.agentName || key);
	}
	const all = [...sums.entries()].sort(([a, x], [b, y]) => y.tokens - x.tokens || y.turns - x.turns || a.localeCompare(b)).map(([key]) => key);
	const kept = all.length > most ? all.slice(0, most - 1) : all;
	const own = new Set(kept);
	const keys = all.length > most ? [...kept, OTHER] : kept;
	return { keys, names, of: (hour) => (own.has(seriesKey(hour, groupBy)) ? seriesKey(hour, groupBy) : OTHER) };
}

export interface TrendBar {
	/** The bar's start and the next one's. */
	from: number;
	to: number;
	total: number;
	bySeries: Record<string, number>;
}

/** A bar per period of `starts` (`periodStarts`), each series' part of it in the metric. */
export function trendBars(hours: readonly UsageHour[], starts: readonly number[], metric: Metric, currency: string, of: (hour: UsageHour) => string): TrendBar[] {
	const bars: TrendBar[] = starts.slice(0, -1).map((from, i) => ({ from, to: starts[i + 1]!, total: 0, bySeries: {} }));
	for (const hour of hours) {
		const bar = bars[periodIndex(starts, hour.at)];
		const value = metricValue(hour, metric, currency);
		if (!bar || value <= 0) continue;
		const key = of(hour);
		bar.total += value;
		bar.bySeries[key] = (bar.bySeries[key] ?? 0) + value;
	}
	return bars;
}

/** The series with any in the bars, in the given order: the trend's, bottom first. */
export function seriesOf(bars: readonly TrendBar[], order: readonly string[]): string[] {
	return order.filter((key) => bars.some((bar) => (bar.bySeries[key] ?? 0) > 0));
}

/** The series the legend leaves shown; all of them when it would leave none. */
export function shownSeries(series: readonly string[], hidden: readonly string[]): string[] {
	const shown = series.filter((key) => !hidden.includes(key));
	return shown.length > 0 ? shown : [...series];
}

/** What the legend hides once `chosen` are the series pressed: the others, unless that is all of them (the last one shown stays). */
export function legendHidden(series: readonly string[], chosen: readonly string[], hidden: readonly string[]): readonly string[] {
	const next = series.filter((key) => !chosen.includes(key));
	return next.length < series.length ? next : hidden;
}

/** The average over the periods that have any; null when none has. */
export function activeAverage(values: readonly number[]): number | null {
	const used = values.filter((value) => value > 0);
	return used.length > 0 ? used.reduce((sum, value) => sum + value, 0) / used.length : null;
}

/** Each day's amount in the metric over the days `starts` (`dayStarts`) give. */
export function dayValues(hours: readonly UsageHour[], starts: readonly number[], metric: Metric, currency: string): number[] {
	const values = new Array<number>(Math.max(0, starts.length - 1)).fill(0);
	for (const hour of hours) {
		const index = periodIndex(starts, hour.at);
		if (index >= 0) values[index]! += metricValue(hour, metric, currency);
	}
	return values;
}

/** A day's shade, 0 for none and 1 to 4 for its quartile among the days with any, so a few peak days do not wash out the rest. */
export function heatLevels(totals: readonly number[]): number[] {
	const used = totals.filter((total) => total > 0).sort((a, b) => a - b);
	if (used.length === 0) return totals.map(() => 0);
	const at = (p: number) => used[Math.min(used.length - 1, Math.floor(used.length * p))]!;
	const [q1, q2, q3] = [at(0.25), at(0.5), at(0.75)];
	return totals.map((total) => (total <= 0 ? 0 : total <= q1 ? 1 : total <= q2 ? 2 : total <= q3 ? 3 : 4));
}

export interface Streaks {
	/** Days used in a row up to the last day, or the day before while today has none yet. */
	current: number;
	/** The longest run of days used, the first of equals; null with none. */
	longest: { days: number; from: number; to: number } | null;
}

/** Runs of days used, over consecutive days (`days`, their `values`). */
export function streaks(days: readonly number[], values: readonly number[], today: number): Streaks {
	let longest: Streaks['longest'] = null;
	let run = 0;
	let start = 0;
	days.forEach((day, i) => {
		if ((values[i] ?? 0) <= 0) {
			run = 0;
			return;
		}
		if (run === 0) start = day;
		run++;
		if (!longest || run > longest.days) longest = { days: run, from: start, to: day };
	});
	let last = days.length - 1;
	// Today may still bring some, so a streak through yesterday holds until it ends.
	if (last >= 0 && days[last] === today && (values[last] ?? 0) <= 0) last--;
	let current = 0;
	while (last >= 0 && (values[last] ?? 0) > 0) {
		current++;
		last--;
	}
	return { current, longest };
}

/** How many of the days were used, and the average over those; null with none. */
export function activeDays(values: readonly number[]): { days: number; active: number; average: number | null } {
	return { days: values.length, active: values.filter((value) => value > 0).length, average: activeAverage(values) };
}

/** The weekday (as `Date.getDay`) with the most, and its share; among equals the first from `firstDay`. Null when no day has any. */
export function busiestWeekday(days: readonly number[], values: readonly number[], firstDay: number): { weekday: number; share: number } | null {
	const sums = [0, 0, 0, 0, 0, 0, 0];
	let total = 0;
	days.forEach((day, i) => {
		sums[new Date(day).getDay()]! += values[i] ?? 0;
		total += values[i] ?? 0;
	});
	if (total <= 0) return null;
	let best = firstDay % 7;
	for (let i = 1; i < 7; i++) {
		const weekday = (firstDay + i) % 7;
		if (sums[weekday]! > sums[best]!) best = weekday;
	}
	return { weekday: best, share: sums[best]! / total };
}

/** The range's amounts in the metric for each local hour of the day, 0 to 23. */
export function hourValues(hours: readonly UsageHour[], range: DayRange, metric: Metric, currency: string): number[] {
	const values = new Array<number>(24).fill(0);
	for (const hour of hours) {
		if (hour.at < range.from || hour.at >= range.to) continue;
		values[new Date(hour.at).getHours()]! += metricValue(hour, metric, currency);
	}
	return values;
}

/** The `length` hours in a row, across midnight too, that hold the most, and their share of the day; null when nothing was used. Ties go to the earliest start. */
export function busiestHours(values: readonly number[], length = 9): { from: number; share: number } | null {
	const total = values.reduce((sum, value) => sum + value, 0);
	if (total <= 0) return null;
	let best = { from: 0, sum: -1 };
	for (let from = 0; from < values.length; from++) {
		let sum = 0;
		for (let k = 0; k < length; k++) sum += values[(from + k) % values.length]!;
		if (sum > best.sum) best = { from, sum };
	}
	return { from: best.from, share: best.sum / total };
}

/** The hour with the least, the earliest of equals; null when nothing was used. */
export function quietestHour(values: readonly number[]): number | null {
	if (!values.some((value) => value > 0)) return null;
	let best = 0;
	for (let hour = 1; hour < values.length; hour++) if (values[hour]! < values[best]!) best = hour;
	return best;
}

/** Whether a month's bar holds the whole month, so it reads as the month's name, not dates. */
export function wholeMonth(bar: { from: number; to: number }): boolean {
	return bar.from === monthStartOf(bar.from) && bar.to === monthStartOf(bar.to);
}
