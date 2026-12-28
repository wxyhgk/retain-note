/**
 * A timeline (the 时间线 view): from which day to which a row is, by one date column or two, and the lines and words along
 * its top. Days are words as calendar.ts has them, or their number (days since 1970-01-01) where they are reckoned with.
 */

import { dayIn, weekday } from './calendar.ts';
import { shown, type Row, type TimelineScale } from './config.ts';

/**
 * What is not right with a row's days: `none`, neither given; `unread`, no day in what is written and none to go by;
 * `no-start`, an end only (or its start is no day): on its end; `bad-end`, its end is no day; `backwards`, its end is
 * before its start (these two on their start).
 */
export type SpanProblem = 'none' | 'unread' | 'no-start' | 'bad-end' | 'backwards';
/** The days a row is on, its first and last; none (`from` null) or what is not right with them, said. */
export type Span = { from: string; to: string; problem: SpanProblem | null } | { from: null; to: null; problem: 'none' | 'unread' };

/** The days a row is on, by the column it starts on and the one it ends on (null: each on one day). */
export function spanOf(row: Pick<Row, 'props'>, start: string, end: string | null): Span {
	const from = dayIn(row.props[start]);
	const to = end === null ? null : dayIn(row.props[end]);
	const written = (column: string | null) => column !== null && shown(row.props[column]).trim() !== '';
	if (!from && !to) return { from: null, to: null, problem: written(start) || written(end) ? 'unread' : 'none' };
	if (!from) return { from: to!, to: to!, problem: 'no-start' };
	if (!to) return { from, to: from, problem: written(end) ? 'bad-end' : null };
	return to < from ? { from, to: from, problem: 'backwards' } : { from, to, problem: null };
}

const DAY = 86_400_000;
export const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY);
/** The first and last days written as one is (four figures of a year). */
export const FIRST_DAY = dayNumber('0001-01-01');
export const LAST_DAY = dayNumber('9999-12-31');
export const dayAt = (number: number): string => new Date(Math.min(LAST_DAY, Math.max(FIRST_DAY, Math.floor(number))) * DAY).toISOString().slice(0, 10);
/** The day `by` days after `day`. */
export const dayAfter = (day: string, by: number): string => dayAt(dayNumber(day) + by);

/** How wide a day is at each scale (px). */
export const DAY_WIDTH: Record<TimelineScale, number> = { week: 96, month: 36, quarter: 12, year: 4 };

/** A stretch along the top: its first day's number and the first after it. */
export type Stretch = { from: number; to: number };

/**
 * What is written along the top from the day `from` to `to` (numbers, `to` not among them), whole: over, the months (a
 * year's: the years); under them the days, the weeks (a quarter's; each beginning on `first`, 0 Sunday … 6 Saturday), the months (a year's).
 */
export function stretches(scale: TimelineScale, from: number, to: number, first: number): { over: Stretch[]; under: Stretch[] } {
	const months = (step: 1 | 12): Stretch[] => {
		const found: Stretch[] = [];
		const at = new Date(from * DAY);
		at.setUTCDate(1);
		if (step === 12) at.setUTCMonth(0);
		for (;;) {
			const start = Math.round(at.getTime() / DAY);
			if (start >= to) return found;
			at.setUTCMonth(at.getUTCMonth() + step);
			found.push({ from: start, to: Math.round(at.getTime() / DAY) });
		}
	};
	const every = (days: number, start: number): Stretch[] => {
		const found: Stretch[] = [];
		for (let day = start; day < to; day += days) found.push({ from: day, to: day + days });
		return found;
	};
	if (scale === 'year') return { over: months(12), under: months(1) };
	return { over: months(1), under: scale === 'quarter' ? every(7, from - ((weekday(dayAt(from)) - first + 7) % 7)) : every(1, from) };
}

/**
 * The days a bar is on once dragged (or moved with the keys) `by` days: the whole of it, or its first or last day (not past the other), within the days there are.
 */
export function draggedSpan({ from, to }: { from: string; to: string }, part: 'all' | 'from' | 'to', by: number): { from: string; to: string } {
	if (part === 'from') return { from: dayAt(Math.min(dayNumber(from) + by, dayNumber(to))), to };
	if (part === 'to') return { from, to: dayAt(Math.max(dayNumber(to) + by, dayNumber(from))) };
	const within = Math.max(FIRST_DAY - dayNumber(from), Math.min(LAST_DAY - dayNumber(to), by));
	return { from: dayAfter(from, within), to: dayAfter(to, within) };
}

/**
 * What is written in a row's date columns when its bar is dragged so: each day it has moved (so an end before its start
 * stays as far before it), or its first or last day set. Nothing for a column with nothing to move.
 */
export function movedDays(row: Pick<Row, 'props'>, start: string, end: string | null, part: 'all' | 'from' | 'to', by: number): Record<string, string> {
	const span = spanOf(row, start, end);
	if (!span.from) return {};
	if (part === 'from') return { [start]: draggedSpan(span, part, by).from };
	if (part === 'to') return end === null ? {} : { [end]: draggedSpan(span, part, by).to };
	const days = [start, ...(end === null ? [] : [end])].flatMap((name) => {
		const day = dayIn(row.props[name]);
		return day ? [[name, day] as const] : [];
	});
	const all = days.map(([, day]) => day).sort();
	const within = dayNumber(draggedSpan({ from: all[0]!, to: all.at(-1)! }, 'all', by).from) - dayNumber(all[0]!);
	return Object.fromEntries(days.map(([name, day]) => [name, dayAfter(day, within)]));
}
