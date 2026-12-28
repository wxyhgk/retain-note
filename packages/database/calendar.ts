/**
 * A calendar's days (the 日历 view): the month laid out in whole weeks, and which rows are on which day, by a date
 * column. A day is `2026-12-05`, a month `2026-12`: words, compared and kept as the pages have them, no time zones.
 */

import type { Column, DatabaseConfig, Row } from './config.ts';
import { spanOf } from './timeline.ts';

const pad = (n: number, to = 2) => String(n).padStart(to, '0');
const said = (date: Date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const at = (day: string) => new Date(`${day}T00:00:00Z`);

/** Today, by this computer's clock. */
export function today(now = new Date()): string {
	return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The day a value is; null: none, or not one there is (`去年`, `2026-02-31`). */
export function dayIn(value: unknown): string | null {
	// (A day with no quotes round it in the page's properties is read as midnight of it.)
	const day = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/u.exec(value)?.[1] : undefined;
	if (!day) return null;
	const date = at(day);
	return !Number.isNaN(date.getTime()) && said(date) === day ? day : null;
}

/** The month `by` months after `month`. */
export function monthAfter(month: string, by: number): string {
	const date = at(`${month}-01`);
	date.setUTCMonth(date.getUTCMonth() + by);
	return said(date).slice(0, 7);
}

/** A day's place in the week: 0 Sunday … 6 Saturday. */
export const weekday = (day: string): number => at(day).getUTCDay();

/** The days of `month` in whole weeks, the first of each `first` (0 Sunday … 6 Saturday); so some of the months beside it. */
export function monthDays(month: string, first: number): string[] {
	const start = at(`${month}-01`);
	const before = (start.getUTCDay() - first + 7) % 7;
	const end = new Date(start);
	end.setUTCMonth(end.getUTCMonth() + 1, 0);
	const count = Math.ceil((before + end.getUTCDate()) / 7) * 7;
	return Array.from({ length: count }, (_, index) => {
		const day = new Date(start);
		day.setUTCDate(1 - before + index);
		return said(day);
	});
}

/** The day a week starts with where `locale` is spoken (0 Sunday … 6 Saturday): Monday in Chinese, as a day's picker always had it. */
export function weekStart(locale: string): number {
	if (/^zh\b/iu.test(locale)) return 1;
	try {
		const spoken = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
		const first = (spoken.getWeekInfo?.() ?? spoken.weekInfo)?.firstDay;
		if (first) return first % 7;
	} catch {
		// Not a language's name.
	}
	return /^en\b/iu.test(locale) ? 0 : 1;
}

/** The column a calendar or a timeline is by: the one its view says, else the first there is of days (but its end's); null: none. */
export function calendarColumn(config: Pick<DatabaseConfig, 'columns' | 'calendarBy' | 'endBy'>): Column | null {
	const dates = config.columns.filter((column) => column.type === 'date');
	return dates.find((column) => column.name === config.calendarBy) ?? dates.find((column) => column.name !== config.endBy) ?? dates[0] ?? null;
}

/** The column their rows end on; null: none said (or the one they start on), each row on one day. */
export function endColumn(config: Pick<DatabaseConfig, 'columns' | 'calendarBy' | 'endBy'>): Column | null {
	const column = config.columns.find((each) => each.name === config.endBy && each.type === 'date');
	return column && column.name !== calendarColumn(config)?.name ? column : null;
}

/**
 * The rows on each day of `among` (in order), in the order they are in, and those with no day at all. With a column they
 * end on, a row is on every day from its start to its end.
 */
export function rowsByDay(rows: Row[], column: string, end: string | null, among: string[]): { days: Map<string, Row[]>; none: Row[] } {
	const days = new Map<string, Row[]>();
	const none: Row[] = [];
	for (const row of rows) {
		const span = spanOf(row, column, end);
		if (!span.from) none.push(row);
		else
			for (const day of among) {
				if (day < span.from || day > span.to) continue;
				if (days.has(day)) days.get(day)!.push(row);
				else days.set(day, [row]);
			}
	}
	return { days, none };
}
