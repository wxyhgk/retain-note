// From Kettu: src/renderer/src/features/usage/activity.tsx (adapted)
//
// 用量's year: the last 53 weeks day by day, a week to a column, shaded by quartile among the days used (so a few big
// days do not wash out the rest); the days outside the chosen range in gray steps of the same shades; then what those
// weeks add up to: the days used, the average of those, the streak under way and the longest, the busiest weekday.

import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

import { locale, t } from '@blog/i18n/index.mjs';
import type { UsageHour } from '../../../api/ai';
import { ChartTip, TipRow } from './chart';
import { activeDays, addDays, busiestWeekday, dayStarts, dayValues, heatLevels, heatmapRange, streaks, type DayRange, type Metric } from './model';
import { dayText, metricText, rangeText, wholePercent } from './text';

/** Jan 4, 2026 was a Sunday, so the days after it name each weekday. */
const A_SUNDAY = new Date(2026, 0, 4).getTime();
/** The weekdays the rows are named by: Monday, Wednesday and Friday. */
const NAMED_DAYS = [1, 3, 5];
/** A month's name needs this many week columns clear before the next one. */
const MONTH_COLUMNS = 3;

export function Activity({ hours, metric, currency, range, today, firstDay }: { hours: readonly UsageHour[]; metric: Metric; currency: string; range: DayRange; today: number; firstDay: number }) {
	const format = metricText(metric, currency);
	const year = useMemo(() => heatmapRange(today, firstDay), [today, firstDay]);
	const starts = useMemo(() => dayStarts(year), [year]);
	const days = useMemo(() => starts.slice(0, -1), [starts]);
	const values = useMemo(() => dayValues(hours, starts, metric, currency), [hours, starts, metric, currency]);
	const inRange = (day: number) => day >= range.from && day < range.to;
	const grayed = days.some((day, i) => values[i]! > 0 && !inRange(day));
	const used = activeDays(values);
	const runs = streaks(days, values, today);
	const weekday = busiestWeekday(days, values, firstDay);
	const weekdayName = (day: number, style: 'long' | 'short') => new Intl.DateTimeFormat(locale(), { weekday: style }).format(addDays(A_SUNDAY, day));
	const none = t('无');
	const stats: Array<{ key: string; label: string; value: string; tail?: string | null }> = [
		{ key: 'active', label: t('用过的天'), value: String(used.active), tail: t('/ {count} 天', { count: used.days }) },
		{ key: 'average', label: t('平均每天'), value: used.average === null ? none : format(used.average), tail: used.average === null ? null : t('按用过的天') },
		{ key: 'current', label: t('连着用了'), value: runs.current > 0 ? t('{count} 天', { count: runs.current }) : none },
		{
			key: 'longest',
			label: t('最长连续'),
			value: runs.longest ? t('{count} 天', { count: runs.longest.days }) : none,
			tail: runs.longest ? (runs.longest.days === 1 ? rangeText(runs.longest.from, addDays(runs.longest.from, 1)) : rangeText(runs.longest.from, addDays(runs.longest.to, 1))) : null,
		},
		{ key: 'weekday', label: t('用得最多的一天'), value: weekday ? weekdayName(weekday.weekday, 'long') : none, tail: weekday && wholePercent(weekday.share) },
	];

	return (
		<section id="usage-activity" className="rn-usage-card" aria-labelledby="usage-activity-title">
			<header className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h3 id="usage-activity-title" className="text-(length:--retainnote-fs-ui) font-medium text-foreground">
					{t('这一年')}
				</h3>
				<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{grayed ? t('近 53 周 · 所选范围以外的日子是灰色') : t('近 53 周')}</span>
				<span aria-hidden className="rn-usage-heat-legend">
					{t('少')}
					{[0, 1, 2, 3, 4].map((level) => (
						<i key={level} data-v={level} />
					))}
					{t('多')}
				</span>
			</header>
			<Heatmap days={days} values={values} today={today} firstDay={firstDay} inRange={inRange} weekday={(day) => weekdayName(day, 'short')} tip={(i) => (values[i]! > 0 ? format(values[i]!) : t('没有用量'))} />
			<dl className="rn-usage-stats">
				{stats.map((stat) => (
					<div key={stat.key} data-stat={stat.key}>
						<dt>{stat.label}</dt>
						<dd>
							{stat.value}
							{stat.tail && <small>{stat.tail}</small>}
						</dd>
					</div>
				))}
			</dl>
		</section>
	);
}

/** Where the arrow keys, Home and End take a day: left and right a week, up and down a day. */
function moveDay(key: string, index: number, count: number): number | null {
	const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
	const next = key === 'Home' ? 0 : key === 'End' ? count - 1 : key in steps ? index + steps[key]! : null;
	return next === null ? null : Math.min(count - 1, Math.max(0, next));
}

/**
 * A week to a column, the first day of the week on top, the months named above and three weekdays beside; today
 * outlined and the days after it left empty. A day is read on hover, or with the arrow keys once the grid has focus.
 */
function Heatmap({ days, values, today, firstDay, inRange, weekday, tip }: { days: readonly number[]; values: readonly number[]; today: number; firstDay: number; inRange: (day: number) => boolean; weekday: (day: number) => string; tip: (index: number) => string }) {
	const grid = useRef<HTMLDivElement>(null);
	const [chosen, setChosen] = useState<number | null>(null);
	const [at, setAt] = useState<DOMRect | null>(null);
	const levels = useMemo(() => heatLevels(values), [values]);
	const busiest = useMemo(() => values.reduce((best, value, i) => (value > (values[best] ?? 0) ? i : best), days.length - 1), [values, days.length]);
	const future = (7 - (days.length % 7)) % 7;
	const columns = Math.ceil(days.length / 7);
	const months = useMemo(() => {
		const format = new Intl.DateTimeFormat(locale(), { month: 'short' });
		const out: { column: number; text: string }[] = [];
		for (let column = 0; column < columns; column++) {
			const first = days[column * 7];
			// Not in the last two columns: the name would run past the grid's edge.
			if (first === undefined || new Date(first).getDate() > 7 || column > columns - 3) continue;
			const last = out[out.length - 1];
			if (last && column - last.column < MONTH_COLUMNS) continue;
			out.push({ column, text: format.format(first) });
		}
		// The first column's month gives way to the next one's when they would crowd.
		if (out.length > 1 && out[1]!.column - out[0]!.column < MONTH_COLUMNS) out.shift();
		return out;
	}, [days, columns]);

	const choose = (index: number | null) => {
		setChosen(index);
		const cell = index === null ? null : grid.current?.querySelector<HTMLElement>(`[data-i="${index}"]`);
		setAt(cell ? cell.getBoundingClientRect() : null);
	};
	const pick = (event: PointerEvent) => {
		const index = (event.target as HTMLElement).dataset.i;
		if (index !== undefined && Number(index) !== chosen) choose(Number(index));
	};

	return (
		<div id="usage-heatmap" className="rn-usage-heat" style={{ '--weeks': columns } as CSSProperties}>
			<span aria-hidden className="rn-usage-heat-months">
				{months.map((month) => (
					<span key={month.column} style={{ gridColumnStart: month.column + 1 }}>
						{month.text}
					</span>
				))}
			</span>
			<span aria-hidden className="rn-usage-heat-days">
				{Array.from({ length: 7 }, (_, row) => {
					const day = (firstDay + row) % 7;
					return <span key={row}>{NAMED_DAYS.includes(day) ? weekday(day) : ''}</span>;
				})}
			</span>
			<div
				ref={grid}
				role="group"
				tabIndex={0}
				aria-label={t('近 53 周每天的用量；用方向键在日子之间移动')}
				className="rn-usage-heat-grid"
				onPointerOver={pick}
				onPointerLeave={() => choose(null)}
				onFocus={(event) => {
					if (event.target.matches(':focus-visible') && days.length > 0) choose(busiest);
				}}
				onBlur={() => choose(null)}
				onKeyDown={(event) => {
					const next = moveDay(event.key, chosen ?? busiest, days.length);
					if (next === null) return;
					event.preventDefault();
					choose(next);
				}}
			>
				{levels.map((level, i) => (
					<i key={i} data-i={i} data-v={level} data-day={days[i]} data-out={(level > 0 && !inRange(days[i]!)) || undefined} data-today={days[i] === today || undefined} data-on={chosen === i || undefined} />
				))}
				{Array.from({ length: future }, (_, i) => (
					<i key={`f${i}`} data-later="" />
				))}
			</div>
			<ChartTip at={at}>{chosen !== null && <TipRow label={dayText(days[chosen]!)} value={tip(chosen)} />}</ChartTip>
			<span role="status" className="sr-only">
				{chosen !== null ? t('{when}：{value}', { when: dayText(days[chosen]!), value: tip(chosen) }) : ''}
			</span>
		</div>
	);
}
