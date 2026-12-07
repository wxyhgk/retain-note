// From Kettu: src/renderer/src/features/usage/time-of-day.tsx (adapted)
//
// 用量's hours of the day: the chosen range by the hour of the day it was used in, the busiest hour in the first series
// colour, the busiest nine hours in a row (a working day's) shaded behind the bars. It takes the place of the week's
// grid of before (weekday × hour): the year's heatmap has the weekdays, this the hours, each read more easily alone.

import { useMemo, useState, type PointerEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { UsageHour } from '../../../api/ai';
import { ChartTip, TipRow } from './chart';
import { busiestHours, hourValues, quietestHour, type DayRange, type Metric } from './model';
import { hourOfDay, metricText, wholePercent } from './text';

/** The hours in a row the band behind the bars sums: a working day's. */
const SPAN = 9;
/** The hours the axis names. */
const LABELED = [0, 6, 12, 18];

export function TimeOfDay({ hours, metric, currency, range }: { hours: readonly UsageHour[]; metric: Metric; currency: string; range: DayRange }) {
	const format = metricText(metric, currency);
	const [tip, setTip] = useState<{ hour: number; at: DOMRect } | null>(null);
	const values = useMemo(() => hourValues(hours, range, metric, currency), [hours, range, metric, currency]);
	const max = Math.max(0, ...values);
	const peak = max > 0 ? values.indexOf(max) : null;
	const span = busiestHours(values, SPAN);
	const quiet = quietestHour(values);
	const hourSpan = (from: number) => `${hourOfDay(from)}–${hourOfDay((from + 1) % 24)}`;
	// The band may run across midnight, as two pieces.
	const bands = span ? (span.from + SPAN <= 24 ? [[span.from, span.from + SPAN]] : [[span.from, 24], [0, span.from + SPAN - 24]]) : [];
	const point = (event: PointerEvent<HTMLDivElement>) => {
		const target = (event.target as HTMLElement).closest<HTMLElement>('[data-hour]');
		if (!target) return;
		const hour = Number(target.dataset.hour);
		if (tip?.hour === hour) return;
		const bar = target.firstElementChild?.getBoundingClientRect();
		setTip({ hour, at: bar && bar.height > 0 ? bar : target.getBoundingClientRect() });
	};
	return (
		<section id="usage-hours" className="rn-usage-card" aria-labelledby="usage-hours-title">
			<header className="flex items-center gap-3">
				<h3 id="usage-hours-title" className="text-(length:--retainnote-fs-ui) font-medium text-foreground">
					{t('一天里什么时候用')}
				</h3>
			</header>
			{peak === null ? (
				<p className="rn-usage-empty">{metric === 'cost' ? t('这段时间没有记下花费') : t('这段时间没有记下用量')}</p>
			) : (
				<>
					<div className="rn-usage-hours">
						<div role="img" aria-label={t('一天里各小时的用量，最多的是 {hour}', { hour: hourSpan(peak) })} className="rn-usage-hours-bars" onPointerMove={point} onPointerLeave={() => setTip(null)}>
							{bands.map(([from, to]) => (
								<span key={from} aria-hidden className="rn-usage-hours-band" style={{ left: `${(from! / 24) * 100}%`, width: `${((to! - from!) / 24) * 100}%` }} />
							))}
							{values.map((value, hour) => (
								<span key={hour} data-hour={hour} data-value={value} className="rn-usage-hours-bar" data-peak={hour === peak || undefined} data-on={tip?.hour === hour || undefined}>
									<i style={{ height: `${value > 0 ? Math.max(2, (value / max) * 100) : 0}%` }} />
								</span>
							))}
						</div>
						<span aria-hidden className="rn-usage-hours-axis">
							{LABELED.map((hour) => (
								<span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
									{hourOfDay(hour)}
								</span>
							))}
						</span>
					</div>
					<footer className="rn-usage-foot">
						<span>
							{t('最多')} <b>{hourOfDay(peak)}</b>
						</span>
						{span && (
							<span className="inline-flex items-center gap-1.5">
								<i aria-hidden className="rn-usage-swatch" data-band="" />
								<span>
									<b>
										{hourOfDay(span.from)}–{hourOfDay((span.from + SPAN) % 24)}
									</b>{' '}
									{t('占 {share}', { share: wholePercent(span.share) })}
								</span>
							</span>
						)}
						{quiet !== null && (
							<span>
								{t('最少')} <b>{hourOfDay(quiet)}</b>
							</span>
						)}
					</footer>
				</>
			)}
			<ChartTip at={tip?.at ?? null}>{tip && <TipRow label={hourSpan(tip.hour)} value={values[tip.hour]! > 0 ? format(values[tip.hour]!) : t('没有用量')} />}</ChartTip>
		</section>
	);
}
