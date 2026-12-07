// From Kettu: src/renderer/src/features/usage/text.ts (adapted)
//
// How 用量 says its amounts, days, hours and periods: tokens as a Chinese reader counts them, cost in its currency, the
// axis's dates short and the tooltip's long, in the RetainNote's language (Intl, with i18n's locale).

import { locale, t } from '@blog/i18n/index.mjs';
import { addDays, wholeMonth, type Metric, type TrendBar, type TrendUnit } from './model';

/** Tokens as a Chinese reader counts them: 8,400; 12.3 万; 1.2 亿. */
export function tokenCount(count: number): string {
	if (count >= 1e8) return t('{count} 亿', { count: (count / 1e8).toFixed(1) });
	if (count >= 1e4) return t('{count} 万', { count: (count / 1e4).toFixed(1) });
	return Math.round(count).toLocaleString('en-US');
}

/** An amount of one currency: $0.42 (< $0.01 for less), 1.20 CNY. */
export function moneyText(amount: number, currency: string): string {
	if (currency === 'USD') return amount > 0 && amount < 0.01 ? '< $0.01' : `$${amount.toFixed(2)}`;
	return `${amount > 0 && amount < 0.01 ? '< 0.01' : amount.toFixed(2)} ${currency}`;
}

/** What it cost, each currency (US dollars as $); a dash when no agent said. */
export function costText(cost: Record<string, number>): string {
	const said = Object.entries(cost).filter(([, amount]) => amount > 0);
	if (!said.length) return '—';
	return said.map(([currency, amount]) => moneyText(amount, currency)).join(' + ');
}

/** A number with no more than three digits that mean something, and no trailing zeros: 2.5, 0.125, 1200. */
function plain(value: number): string {
	return String(Number(value.toPrecision(3)));
}

/** An amount in the metric, as the tooltips and the legend say it. */
export function metricText(metric: Metric, currency: string): (value: number) => string {
	if (metric === 'tokens') return tokenCount;
	// An average of turns may be a fraction: one place after the point at most.
	if (metric === 'turns') return (value) => t('{count} 轮', { count: Number(value.toFixed(1)).toLocaleString('en-US') });
	return (value) => moneyText(value, currency);
}

/** An amount on the axis: short (5 万, not 5.0 万; $0.25). */
export function axisText(metric: Metric, currency: string): (value: number) => string {
	if (metric === 'tokens') return (value) => (value >= 1e8 ? t('{count} 亿', { count: plain(value / 1e8) }) : value >= 1e4 ? t('{count} 万', { count: plain(value / 1e4) }) : plain(value));
	if (metric === 'turns') return plain;
	return (value) => (currency === 'USD' ? `$${plain(value)}` : plain(value));
}

/** "12月7日周一", with the year when it is not this one. */
export function dayText(day: number): string {
	const thisYear = new Date(day).getFullYear() === new Date().getFullYear();
	return new Intl.DateTimeFormat(locale(), { ...(thisYear ? {} : { year: 'numeric' }), month: 'short', day: 'numeric', weekday: 'short' }).format(day);
}

/** "11月2日至12月7日" for the days [from, to), or one day alone. */
export function rangeText(from: number, to: number): string {
	const last = addDays(to, -1);
	const sameYear = new Date(from).getFullYear() === new Date(last).getFullYear();
	const thisYear = new Date(last).getFullYear() === new Date().getFullYear();
	const format = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', ...(sameYear && thisYear ? {} : { year: 'numeric' }) });
	return last === from ? format.format(from) : format.formatRange(from, last);
}

/** An hour of the day: "15时". */
export function hourOfDay(hour: number): string {
	return new Intl.DateTimeFormat(locale(), { hour: 'numeric' }).format(new Date(2026, 0, 1, hour));
}

/** "15:00–16:00" for an hour (not formatRange, which adds both dates to the day's last hour). */
function hourText(from: number, to: number): string {
	const time = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
	return `${time.format(from)}–${time.format(to)}`;
}

/** Whether the bar starting at `froms[index]` names its year: across a new year, the first and the first of each year do. */
export function namesYear(froms: readonly number[], index: number, previous: number | null): boolean {
	const year = (at: number) => new Date(at).getFullYear();
	if (froms.length === 0 || year(froms[0]!) === year(froms[froms.length - 1]!)) return false;
	return previous === null || year(froms[previous]!) !== year(froms[index]!);
}

/**
 * Each period's labels: short for the axis ("15时", "12月7日", with the year where the periods cross one) and long for
 * the tooltip (the hour with its day, the day, the week's days or the month).
 */
export function periodText(unit: TrendUnit, bars: readonly Pick<TrendBar, 'from' | 'to'>[]): { short: string[]; long: string[] } {
	const froms = bars.map((bar) => bar.from);
	if (unit === 'hour') {
		const time = new Intl.DateTimeFormat(locale(), { hour: 'numeric' });
		return { short: froms.map((from) => time.format(from)), long: bars.map((bar) => `${dayText(bar.from)} ${hourText(bar.from, bar.to)}`) };
	}
	const date: Intl.DateTimeFormatOptions = unit === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' };
	const plainDate = new Intl.DateTimeFormat(locale(), date);
	const dated = new Intl.DateTimeFormat(locale(), { ...date, year: 'numeric' });
	const monthYear = new Intl.DateTimeFormat(locale(), { month: 'short', year: 'numeric' });
	return {
		short: froms.map((from, i) => (namesYear(froms, i, i > 0 ? i - 1 : null) ? dated : plainDate).format(from)),
		long: bars.map((bar) => (unit === 'day' ? dayText(bar.from) : unit === 'month' && wholeMonth(bar) ? monthYear.format(bar.from) : rangeText(bar.from, bar.to))),
	};
}

/** A share as a whole percentage: "21%". */
export function wholePercent(share: number): string {
	return new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 0 }).format(share);
}

/** The language's first day of the week, 0 for Sunday as in `Date.getDay` (Monday for Chinese, as the ISO week). */
export function firstDayOfWeek(language = locale()): number {
	try {
		const info = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
		const firstDay = (info.getWeekInfo?.() ?? info.weekInfo)?.firstDay;
		if (typeof firstDay === 'number') return firstDay % 7;
	} catch {
		// An engine without week info: Monday.
	}
	return 1;
}
