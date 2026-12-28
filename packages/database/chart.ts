/**
 * What a chart (the 图表 view) draws, worked out of the rows shown: its groups and series and each one's value, or a
 * scatter's points; and the scale of an axis. Numbers and words only: how it is laid out is the view's
 * (editor/database/DatabaseChart.tsx).
 *
 * A row with several choices is in each one's group. So the groups' values may add up to more than the rows do:
 * `total` is always of the rows, each once, and `repeated` says when the two differ.
 */

import { t } from '@blog/i18n/index.mjs';
import { dayIn } from './calendar.ts';
import type { Chart, ChartColumn, ChartUnit } from './chart-settings.ts';
import { choicesOf, nothing, numbersIn, shown, workedOut, type Column, type Row } from './config.ts';

/** The most groups along an axis (the rest in one, 其他; days and numbers in wider steps), slices of a ring, series. */
export const GROUPS_MOST = 200;
export const SLICES_MOST = 9;
export const SERIES_MOST = 8;

/** One of the groups, or of the series. `key`: null for the rows with nothing (未填). */
export type ChartGroup = {
	/** Its own among them, whatever the rows are now. */
	id: string;
	label: string;
	/** The choice it is of (its colour); none: not one choice's. */
	option?: string;
	/** What it is, when it is none of the column's values: 未填, 其他. */
	rest?: 'none' | 'other';
	rows: Row[];
};
/** What one group has of one series: `value` null: nothing to work out (no numbers). */
export type ChartCell = { value: number | null; text: string; rows: Row[] };
export type ChartData = {
	groups: ChartGroup[];
	/** One, its label '', when the chart is not split. */
	series: ChartGroup[];
	/** By series, then by group. */
	cells: ChartCell[][];
	/** By group, all its series together (each row once). */
	whole: ChartCell[];
	/** Of all the rows drawn, each once. */
	total: ChartCell;
	/** Some row is in more than one group (or series). */
	repeated: boolean;
	/** The groups are along an axis (days, numbers), not one beside another. */
	ordered: boolean;
	/** How the days or numbers were put together (`by`, or wider when that made too many groups). */
	by: Chart['by'];
	wider: boolean;
	/** The rows with no number in the column worked out. */
	without: Row[];
};
export type ChartPoint = { id: string; x: number; y: number; series: number; rows: Row[] };
export type ChartPoints = { series: ChartGroup[]; points: ChartPoint[]; /** The rows with a number missing, or one a logarithm has none of. */ without: Row[] };

/** How many digits after the point a number is written with (`1e-7`: 7). */
export function places(value: number): number {
	const [, digits = '', power = '0'] = /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/u.exec(shown(value)) ?? [];
	return Math.max(0, digits.length - Number(power));
}

/** A number worked out of `values`, said as finely as they are written (a mean or a middle two digits finer): what adding up leaves at the end cut off, nothing written lost. */
export function said(value: number, calc: Chart['calc'], values: number[]): string {
	if (calc === 'count' || calc === 'min' || calc === 'max') return shown(value);
	const finest = values.reduce((most, each) => Math.max(most, places(each)), 0) + (calc === 'sum' ? 0 : 2);
	return shown(finest > 100 ? value : Number(value.toFixed(finest)));
}

function cellOf(chart: Chart, rows: Row[]): ChartCell {
	if (chart.calc === 'count' || !chart.y) return { value: rows.length, text: String(rows.length), rows };
	const numbers = numbersIn(rows.map((row) => row.props[chart.y!.name]));
	const value = workedOut(chart.calc, numbers);
	return { value, text: value === null ? '' : said(value, chart.calc, numbers), rows };
}

const DAY = 86_400_000;
/** The first day of the unit `day` is in. */
function unitOf(day: string, unit: ChartUnit): string {
	if (unit === 'year') return `${day.slice(0, 4)}-01-01`;
	if (unit === 'month') return `${day.slice(0, 7)}-01`;
	if (unit === 'day') return day;
	const at = Date.parse(day);
	return new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}
function unitAfter(day: string, unit: ChartUnit): string {
	const next = new Date(Date.parse(day));
	if (unit === 'year') next.setUTCFullYear(next.getUTCFullYear() + 1);
	else if (unit === 'month') next.setUTCMonth(next.getUTCMonth() + 1);
	else next.setUTCDate(next.getUTCDate() + (unit === 'week' ? 7 : 1));
	return next.toISOString().slice(0, 10);
}
const unitLabel = (day: string, unit: ChartUnit) => (unit === 'year' ? day.slice(0, 4) : unit === 'month' ? day.slice(0, 7) : unit === 'day' ? day : t('{day} 起', { day }));
const UNITS: ChartUnit[] = ['day', 'week', 'month', 'year'];

/** A step that reads well (1, 2, 5, 10…), at least `least`. */
export function niceStep(least: number): number {
	if (!(least > 0) || !Number.isFinite(least)) return 1;
	const power = Math.floor(Math.log10(least) + 1e-9);
	const lead = least / 10 ** power;
	const step = lead <= 1 + 1e-9 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10;
	return power < 0 ? Number((step / 10 ** -power).toPrecision(12)) : step * 10 ** power;
}
/** `count` steps, without what multiplying leaves (3 × 0.1). */
const stepped = (count: number, step: number) => Number((count * step).toPrecision(14)) || 0;

type Piles = { groups: ChartGroup[]; ordered: boolean; by: Chart['by']; wider: boolean };

/** The rows put together by a column: each group with its rows, in the order they are read; those with nothing last. */
function piles(rows: Row[], column: ChartColumn, by: Chart['by'], hideEmpty: boolean, axis: boolean): Piles {
	const found = new Map<string, Row[]>();
	const none: Row[] = [];
	const put = (key: string, row: Row) => void (found.get(key)?.push(row) ?? found.set(key, [row]));
	const valueOf = (row: Row) => (column.type === 'title' ? row.title : row.props[column.name]);
	const ended = (groups: ChartGroup[], rest: Partial<Piles> = {}): Piles => ({
		groups: none.length && !hideEmpty ? [...groups, { id: 'none', label: t('未填'), rest: 'none', rows: none }] : groups,
		ordered: false,
		by: null,
		wider: false,
		...rest,
	});
	const group = (key: string, label: string, option?: string): ChartGroup => ({ id: `=${key}`, label, ...(option === undefined ? {} : { option }), rows: found.get(key) ?? [] });

	if (column.type === 'checkbox') {
		for (const row of rows) put(String(valueOf(row) === true), row);
		return ended(['true', 'false'].filter((key) => found.has(key)).map((key) => group(key, key === 'true' ? t('已勾选') : t('未勾选'))));
	}
	if (column.type === 'date') {
		const days = new Map<Row, string>();
		for (const row of rows) {
			const day = dayIn(valueOf(row));
			if (day) days.set(row, day);
			else none.push(row);
		}
		const all = [...days.values()].sort();
		if (!all.length) return ended([], { ordered: true, by });
		const asked = by as ChartUnit;
		// How many of `unit` from the first day to the last; the narrowest unit, from the one asked for, that is not too many.
		const many = (unit: ChartUnit) => (Date.parse(all.at(-1)!) - Date.parse(all[0]!)) / DAY / { day: 1, week: 7, month: 30, year: 365 }[unit];
		const unit = UNITS.slice(UNITS.indexOf(asked)).find((each) => many(each) < GROUPS_MOST) ?? 'year';
		for (const [row, day] of days) put(unitOf(day, unit), row);
		// Those between with no rows too: the time between two days is as long as it is.
		const last = unitOf(all.at(-1)!, unit);
		const starts: string[] = [];
		if (many(unit) < GROUPS_MOST) for (let day = unitOf(all[0]!, unit); day <= last; day = unitAfter(day, unit)) starts.push(day);
		else starts.push(...[...found.keys()].sort());
		return ended(starts.map((day) => group(day, unitLabel(day, unit))), { ordered: true, by: unit, wider: unit !== asked });
	}
	if (column.type === 'number') {
		const values = new Map<Row, number>();
		for (const row of rows) {
			const [value] = numbersIn([valueOf(row)]);
			if (value === undefined) none.push(row);
			else values.set(row, value);
		}
		const all = [...values.values()];
		if (!all.length) return ended([], { ordered: true, by });
		const each = by === 'value' && new Set(all).size <= GROUPS_MOST;
		if (each) {
			for (const [row, value] of values) put(shown(value), row);
			return ended([...found.keys()].sort((a, b) => Number(a) - Number(b)).map((key) => group(key, key)), { ordered: true, by });
		}
		const [least, most] = [Math.min(...all), Math.max(...all)];
		const fits = typeof by === 'number' && (most - least) / by < GROUPS_MOST;
		const step = fits ? by : niceStep((most - least) / 10 || Math.abs(least) / 10 || 1);
		const at = (value: number) => Math.floor(Number((value / step).toPrecision(12)));
		for (const [row, value] of values) put(String(at(value)), row);
		const steps = Array.from({ length: at(most) - at(least) + 1 }, (_, index) => at(least) + index);
		return ended(steps.map((index) => group(String(index), t('{from} 到 {to}', { from: shown(stepped(index, step)), to: shown(stepped(index + 1, step)) }))), { ordered: true, by: step, wider: by !== null && !fits });
	}
	const choice = column.type === 'select' || column.type === 'multi';
	for (const row of rows) {
		const value = valueOf(row);
		const keys = nothing(value) ? [] : column.type === 'multi' ? choicesOf(value) : [shown(value).trim()].filter(Boolean);
		if (!keys.length) none.push(row);
		for (const key of keys) put(key, row);
	}
	// The choices in their own order, then what the rows have besides; words as the rows are ordered.
	const keys = choice ? [...new Set([...((column as Column).options ?? []), ...found.keys()])].filter((key) => found.has(key)) : [...found.keys()];
	const groups = keys.map((key) => group(key, key, choice ? key : undefined));
	return ended(axis ? folded(groups, GROUPS_MOST) : groups);
}

/** Every row of these groups, once. */
const rowsOf = (groups: ChartGroup[]) => [...new Set(groups.flatMap((group) => group.rows))];

/** At most `most` groups: those after (or, `weight` said, the lightest) in one, 其他. */
function folded(groups: ChartGroup[], most: number, weight?: (group: ChartGroup) => number): ChartGroup[] {
	const real = groups.filter((group) => !group.rest);
	const others = groups.filter((group) => group.rest === 'none');
	const room = most - others.length;
	if (real.length <= room) return groups;
	const kept = new Set((weight ? [...real].sort((a, b) => weight(b) - weight(a)) : real).slice(0, room - 1));
	const gone = real.filter((group) => !kept.has(group));
	return [...real.filter((group) => kept.has(group)), { id: 'other', label: t('其他（{count} 类）', { count: gone.length }), rest: 'other', rows: rowsOf(gone) }, ...others];
}

const ONE = (rows: Row[]): ChartGroup => ({ id: 'all', label: '', rows });
const split = (rows: Row[], chart: Chart) => (chart.series ? folded(piles(rows, chart.series, null, chart.hideEmpty, false).groups, SERIES_MOST, (group) => group.rows.length) : [ONE(rows)]);

/** The groups and series of a chart (not a scatter: chartPoints), and what each has. */
export function chartData(rows: Row[], chart: Chart): ChartData {
	const { groups: found, ...rest } = piles(rows, chart.x!, chart.by, chart.hideEmpty, chart.kind !== 'donut');
	const groups = chart.kind === 'donut' ? folded(found, SLICES_MOST, (group) => cellOf(chart, group.rows).value ?? 0) : found;
	const drawn = rowsOf(groups);
	const series = split(drawn, chart);
	const inSeries = series.map((each) => new Set(each.rows));
	const cells = inSeries.map((has) => groups.map((group) => cellOf(chart, chart.series ? group.rows.filter((row) => has.has(row)) : group.rows)));
	const kept = chart.series ? rowsOf(series) : drawn;
	const whole = chart.series ? groups.map((group, index) => cellOf(chart, [...new Set(cells.flatMap((line) => line[index]!.rows))])) : cells[0]!;
	const times = cells.reduce((sum, line) => sum + line.reduce((count, cell) => count + cell.rows.length, 0), 0);
	const { y } = chart;
	return { ...rest, groups, series, cells, whole, total: cellOf(chart, kept), repeated: times > kept.length, without: y ? kept.filter((row) => !numbersIn([row.props[y.name]]).length) : [] };
}

/** A scatter's points, one for all the rows of a series at the same place, in the order of `x`. */
export function chartPoints(rows: Row[], chart: Chart): ChartPoints {
	const without: Row[] = [];
	const placed: Array<{ row: Row; x: number; y: number }> = [];
	for (const row of rows) {
		const [x] = numbersIn([row.props[chart.x?.name ?? '']]);
		const [y] = numbersIn([row.props[chart.y?.name ?? '']]);
		if (x === undefined || y === undefined || (chart.logX && x <= 0) || (chart.logY && y <= 0)) without.push(row);
		else placed.push({ row, x, y });
	}
	const series = split(placed.map(({ row }) => row), chart);
	const of = new Map(series.flatMap((each, index) => each.rows.map((row) => [row, index] as const)));
	const points = new Map<string, ChartPoint>();
	for (const { row, x, y } of placed) {
		const at = of.get(row);
		if (at === undefined) continue;
		const id = `${series[at]!.id}\u001f${x}\u001f${y}`;
		const point = points.get(id);
		if (point) point.rows.push(row);
		else points.set(id, { id, x, y, series: at, rows: [row] });
	}
	return { series, points: [...points.values()].sort((a, b) => a.x - b.x || a.y - b.y), without };
}

export type Scale = {
	from: number;
	to: number;
	ticks: Array<{ at: number; text: string }>;
	/** Where a value is along the axis, 0 to 1; null: nowhere (none of a logarithm's). */
	place(value: number): number | null;
};

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const tenTo = (power: number) => `10${power < 0 ? '⁻' : ''}${[...String(Math.abs(power))].map((digit) => RAISED[Number(digit)]).join('')}`;
/** A tick's number: as it is; very large or small, by a power of ten. */
export function tickText(value: number, step = value): string {
	const size = Math.max(Math.abs(value), Math.abs(step));
	if (value === 0 || (size < 1e6 && Math.abs(step) >= 1e-4)) return shown(value);
	const power = Math.floor(Math.log10(Math.abs(value)) + 1e-9);
	// Two ticks closer than what is left of them would read the same: whole, then.
	if (Math.abs(step) < Math.abs(value) / 1e4) return shown(value);
	const lead = shown(Number((value / 10 ** power).toPrecision(5)));
	return lead === '1' ? tenTo(power) : `${lead}×${tenTo(power)}`;
}

/**
 * An axis for `values`, its ticks on round numbers: `zero`: from 0 (a bar's length is its value); else fitted to them
 * (0 too, when it is near). `whole`: only whole ticks (how many rows). `log`: by powers of ten, over the positive ones.
 */
export function scaleOf(values: number[], { zero = false, log = false, whole = false, ticks: wanted = 5 }: { zero?: boolean; log?: boolean; whole?: boolean; ticks?: number } = {}): Scale {
	let low = Infinity;
	let high = -Infinity;
	for (const value of values) {
		if (log && value <= 0) continue;
		low = Math.min(low, value);
		high = Math.max(high, value);
	}
	if (log) {
		if (low > high) [low, high] = [1, 10];
		// (A bar at the foot of the axis would have no height: a power more under it.)
		let first = Math.floor(Math.log10(low) + 1e-9);
		if (zero && Math.log10(low) - first < 1e-9) first -= 1;
		const last = Math.max(first + 1, Math.ceil(Math.log10(high) - 1e-9));
		const every = Math.ceil((last - first) / Math.max(2, wanted + 1));
		const marks = Array.from({ length: Math.floor((last - first) / every) + 1 }, (_, index) => first + index * every);
		// (Points: no emptier at its ends than they need, as long as two ticks are left.)
		let [start, end] = [first, last];
		if (!zero) {
			const [near, far] = [Math.max(first, Math.log10(low) - 0.15), Math.min(last, Math.log10(high) + 0.15)];
			if (marks.filter((power) => power >= near && power <= far).length > 1) [start, end] = [near, far];
		}
		const plain = first >= -4 && last <= 5;
		return {
			from: 10 ** start,
			to: 10 ** end,
			ticks: marks.filter((power) => power >= start && power <= end).map((power) => ({ at: Number(`1e${power}`), text: plain ? shown(Number(`1e${power}`)) : tenTo(power) })),
			place: (value) => (value > 0 ? (Math.log10(value) - start) / (end - start) : null),
		};
	}
	if (low > high) [low, high] = [0, 0];
	if (zero || (low > 0 && low < high / 2)) low = Math.min(low, 0);
	if (zero || (high < 0 && high > low / 2)) high = Math.max(high, 0);
	if (low === high) {
		// One value (or all the same): it in the middle; all 0, from 0.
		const around = low === 0 ? 0 : Math.abs(low) / 10;
		[low, high] = low === 0 ? [0, 1] : [low - around, high + around];
	}
	const step = Math.max(niceStep((high - low) / wanted), whole ? 1 : 0);
	const first = Math.floor(low / step + 1e-9);
	const last = Math.ceil(high / step - 1e-9);
	const [from, to] = [stepped(first, step), stepped(last, step)];
	return {
		from,
		to,
		ticks: Array.from({ length: last - first + 1 }, (_, index) => stepped(first + index, step)).map((at) => ({ at, text: tickText(at, step) })),
		place: (value) => (value - from) / (to - from),
	};
}

/** About how wide words are (a Chinese character as wide as the type is high, the rest a little over half). */
export function wordsWidth(text: string, size: number): number {
	let wide = 0;
	for (const char of text) wide += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\u{1f300}-\u{1faff}]/u.test(char) ? 1 : /[A-Z@%mw]/u.test(char) ? 0.8 : /[ .,:;'!|()ilj]/u.test(char) ? 0.4 : 0.65;
	return wide * size;
}

/** Words cut to what fits (…at their end), on up to `lines` lines. */
export function fitted(text: string, width: number, size: number, lines = 1): string[] {
	const out: string[] = [];
	let rest = text;
	while (rest) {
		if (wordsWidth(rest, size) <= width) return [...out, rest];
		const last = out.length === lines - 1;
		const room = width - (last ? size * 0.9 : 0);
		let kept = '';
		for (const char of rest) {
			if (wordsWidth(kept + char, size) > room) break;
			kept += char;
		}
		if (!kept) kept = [...rest][0]!;
		if (last) return [...out, `${kept.trimEnd()}…`];
		// At a space or a hyphen, if there is one not far back.
		const space = Math.max(kept.lastIndexOf(' '), kept.lastIndexOf('-') + 1, kept.lastIndexOf('/') + 1);
		if (space > kept.length / 2) kept = kept.slice(0, space);
		out.push(kept.trimEnd());
		rest = rest.slice(kept.length).trimStart();
	}
	return out.length ? out : [''];
}
