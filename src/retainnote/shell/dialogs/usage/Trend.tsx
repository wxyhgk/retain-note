// From Kettu: src/renderer/src/features/usage/trend.tsx (adapted)
//
// 用量's trend: the range over time, a bar per hour, day, week or month, stacked by AI or by model, in tokens, turns or
// cost. Over it a dashed line at the average of the periods that have any; days shaded on weekends; by the hour, a line
// at now and the hours still to come left empty. The legend's series show their totals, and hide or show their part.
// A bar is read on hover, or with the arrow keys once the plot has focus. Hand-written SVG: no chart library.

import { useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { locale, t } from '@blog/i18n/index.mjs';
import { ChartTip, TipRow, TipTitle } from './chart';
import { activeAverage, legendHidden, seriesOf, shownSeries, type Metric, type TrendBar, type TrendUnit } from './model';
import { niceStep, rectIn, topRounded, useSize } from './plot';
import { axisText, metricText, periodText } from './text';

const PAD_LEFT = 44;
const PAD_TOP = 22;
const PAD_BOTTOM = 20;
/** The least room between two of the axis's dates ("12月31日" at 12px is about 56 wide). */
const LABEL_GAP = 64;
/** How far apart the segments of a stacked bar sit (the surface showing between them). */
const SEGMENT_GAP = 1.5;

const UNIT_WORDS = () => ({ hour: t('小时'), day: t('天'), week: t('周'), month: t('个月') }) satisfies Record<TrendUnit, string>;

export function Trend({
	unit,
	bars,
	order,
	nameOf,
	colorOf,
	metric,
	currency,
	now,
	firstDay,
	controls,
}: {
	unit: TrendUnit;
	bars: TrendBar[];
	/** The series in the order they stack, bottom first (their colours follow it). */
	order: readonly string[];
	nameOf: (key: string) => string;
	colorOf: (key: string) => string;
	metric: Metric;
	currency: string;
	now: number;
	firstDay: number;
	/** What is chosen in the card's head: stacked by what, a bar per what. */
	controls: ReactNode;
}) {
	const format = metricText(metric, currency);
	const axis = axisText(metric, currency);
	const labels = useMemo(() => periodText(unit, bars), [unit, bars]);
	const [plot, size] = useSize<HTMLDivElement>();
	const series = useMemo(() => seriesOf(bars, order), [bars, order]);
	// What the legend hides, until the series drawn change.
	const drawn = series.join('\n');
	const [legend, setLegend] = useState<{ drawn: string; hidden: readonly string[] }>({ drawn, hidden: [] });
	const hidden = legend.drawn === drawn ? legend.hidden : [];
	const shown = shownSeries(series, hidden);
	const [chosen, setChosen] = useState<number | null>(null);
	const [tip, setTip] = useState<DOMRect | null>(null);

	// By the hour, those still to come are empty.
	const later = (bar: TrendBar) => unit === 'hour' && bar.from > now;
	const past = bars.filter((bar) => !later(bar));
	const totals = useMemo(() => {
		const sums: Record<string, number> = {};
		for (const bar of bars) for (const [key, value] of Object.entries(bar.bySeries)) sums[key] = (sums[key] ?? 0) + value;
		return sums;
	}, [bars]);
	const stackTop = (bar: TrendBar) => shown.reduce((sum, key) => sum + (bar.bySeries[key] ?? 0), 0);
	const average = activeAverage(past.map(stackTop));
	const busiest = past.reduce<TrendBar | null>((best, bar) => (stackTop(bar) > 0 && (!best || stackTop(bar) > stackTop(best)) ? bar : best), null);
	const active = past.filter((bar) => stackTop(bar) > 0).length;
	const empty = !past.some((bar) => bar.total > 0);

	// The scale holds every series' part, so hiding one moves nothing else.
	const { width, height } = size;
	const plotW = Math.max(0, width - PAD_LEFT);
	const plotH = Math.max(0, height - PAD_TOP - PAD_BOTTOM);
	const top = Math.max(...bars.map((bar) => bar.total), 0);
	// Turns are whole: no step of half a turn.
	const step = metric === 'turns' ? Math.max(1, niceStep(top / 2)) : niceStep(top / 2);
	const yMax = top > 0 ? Math.ceil(top / step) * step : 1;
	const y = (value: number) => PAD_TOP + plotH - (value / yMax) * plotH;
	const n = bars.length;
	const slot = n > 0 ? plotW / n : 0;
	const barW = Math.max(1, Math.min(22, slot * (unit === 'hour' ? 0.64 : 0.7)));
	const xOf = (i: number) => PAD_LEFT + slot * i;

	const point = (index: number, target: SVGSVGElement | null) => {
		setChosen(index);
		if (!target || index < 0) return setTip(null);
		const bar = bars[index]!;
		setTip(rectIn(target, xOf(index) + slot / 2, y(later(bar) ? 0 : stackTop(bar)) - 2));
	};
	const svgOf = () => plot.current?.querySelector('svg') ?? null;
	const leave = () => {
		setChosen(null);
		setTip(null);
	};
	const onPointer = (event: PointerEvent<SVGSVGElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const index = Math.floor((event.clientX - box.left - PAD_LEFT) / slot);
		if (index < 0 || index >= n) return leave();
		if (index !== chosen) point(index, event.currentTarget);
	};
	const onKey = (event: KeyboardEvent) => {
		if (n === 0) return;
		const from = chosen ?? n - 1;
		const next = event.key === 'ArrowLeft' ? from - 1 : event.key === 'ArrowRight' ? from + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : null;
		if (next === null) return;
		event.preventDefault();
		point(Math.min(n - 1, Math.max(0, next)), svgOf());
	};

	const ticks: number[] = [];
	for (let value = 0; value <= yMax + step / 1000; value += step) ticks.push(value);
	const axisAt = axisLabels(unit, bars, labels.short, slot, firstDay);
	const nowIndex = unit === 'hour' ? bars.findIndex((bar) => bar.from <= now && now < bar.to) : -1;
	const nowX = nowIndex < 0 ? null : xOf(nowIndex) + slot * ((now - bars[nowIndex]!.from) / (bars[nowIndex]!.to - bars[nowIndex]!.from));
	const peak = busiest ? bars.indexOf(busiest) : -1;
	const chosenBar = chosen === null ? null : bars[chosen];
	const chosenParts = chosenBar ? shown.filter((key) => (chosenBar.bySeries[key] ?? 0) > 0) : [];
	const words = UNIT_WORDS();

	return (
		<section id="usage-trend" className="rn-usage-card" aria-label={t('趋势')} data-unit={unit} data-metric={metric}>
			<header className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<h3 className="text-(length:--retainnote-fs-ui) font-medium text-foreground">{t('趋势')}</h3>
				<div className="ml-auto flex flex-wrap items-center gap-2">{controls}</div>
			</header>
			{series.length > 0 && (
				<div role="group" aria-label={t('图里画的')} className="rn-usage-legend">
					{series.map((key) => {
						const on = shown.includes(key);
						const item = (
							<>
								<i aria-hidden style={{ background: colorOf(key) }} />
								<span className="truncate">{nameOf(key)}</span>
								<b>{format(totals[key] ?? 0)}</b>
							</>
						);
						return series.length > 1 ? (
							<button
								key={key}
								type="button"
								aria-pressed={on}
								data-series={nameOf(key)}
								title={on && shown.length === 1 ? t('图里至少留一个') : undefined}
								className="rn-usage-legend-item"
								onClick={() => setLegend({ drawn, hidden: legendHidden(series, on ? shown.filter((other) => other !== key) : [...shown, key], hidden) })}
							>
								{item}
							</button>
						) : (
							<span key={key} data-series={nameOf(key)} className="rn-usage-legend-item">
								{item}
							</span>
						);
					})}
					{!empty && average !== null && (
						<span className="rn-usage-legend-average">
							<i aria-hidden />
							{t('平均每{unit}', { unit: words[unit] })}
						</span>
					)}
				</div>
			)}
			<div
				ref={plot}
				className="rn-usage-plot"
				tabIndex={empty ? undefined : 0}
				aria-label={empty ? undefined : t('趋势图，用方向键逐个查看')}
				onKeyDown={onKey}
				onFocus={(event) => {
					if (event.target.matches(':focus-visible') && n > 0) point(peak >= 0 ? peak : n - 1, svgOf());
				}}
				onBlur={leave}
			>
				{empty ? (
					<p className="rn-usage-empty">{metric === 'cost' ? t('这段时间没有记下花费') : t('这段时间没有记下用量')}</p>
				) : (
					width > 0 &&
					height > 0 && (
						<svg aria-hidden width={width} height={height} onPointerMove={onPointer} onPointerLeave={leave}>
							{unit === 'day' &&
								bars.map((bar, i) => {
									const weekday = new Date(bar.from).getDay();
									return weekday === 0 || weekday === 6 ? <rect key={`w${i}`} className="rn-usage-weekend" x={xOf(i)} y={PAD_TOP - 4} width={slot} height={plotH + 4} /> : null;
								})}
							{ticks.map((value) => (
								<g key={value}>
									<line className={value === 0 ? 'rn-usage-base' : 'rn-usage-grid'} x1={PAD_LEFT} x2={width} y1={y(value)} y2={y(value)} />
									<text className="rn-usage-label" x={PAD_LEFT - 8} y={y(value) + 4} textAnchor="end">
										{value === 0 ? '0' : axis(value)}
									</text>
								</g>
							))}
							{chosen !== null && <rect className="rn-usage-hover" x={xOf(chosen)} y={PAD_TOP - 4} width={slot} height={plotH + 4} />}
							{bars.map((bar, i) => {
								if (later(bar)) return null;
								const x = xOf(i) + (slot - barW) / 2;
								const parts = shown.map((key) => ({ key, value: bar.bySeries[key] ?? 0 })).filter((part) => part.value > 0);
								let sum = 0;
								return parts.map((part, k) => {
									const y0 = y(sum);
									sum += part.value;
									const y1 = y(sum);
									const h = Math.max(y0 - y1 - (k > 0 ? SEGMENT_GAP : 0), 0.8);
									return k === parts.length - 1 ? (
										<path key={`${i}-${part.key}`} data-bar={i} d={topRounded(x, y1, barW, h, Math.min(3, barW / 2))} fill={colorOf(part.key)} />
									) : (
										<rect key={`${i}-${part.key}`} data-bar={i} x={x} y={y1} width={barW} height={h} fill={colorOf(part.key)} />
									);
								});
							})}
							{average !== null && <line className="rn-usage-average" x1={PAD_LEFT} x2={width} y1={y(average)} y2={y(average)} />}
							{nowX !== null && (
								<g className="rn-usage-now">
									<line x1={nowX} x2={nowX} y1={PAD_TOP - 4} y2={y(0)} />
									<text x={nowX - 5} y={PAD_TOP + 2} textAnchor="end">
										{t('现在')}
									</text>
								</g>
							)}
							{peak >= 0 && (
								<text className="rn-usage-peak" x={xOf(peak) + slot / 2} y={y(stackTop(bars[peak]!)) - 7} textAnchor="middle">
									{axis(stackTop(bars[peak]!))}
								</text>
							)}
							{axisAt.map(({ index, text }) => (
								<text key={index} className="rn-usage-label" x={xOf(index) + slot / 2} y={height - 4} textAnchor="middle">
									{text}
								</text>
							))}
						</svg>
					)
				)}
				<ChartTip at={tip}>
					{chosenBar && (
						<>
							<TipTitle>{labels.long[chosen!]}</TipTitle>
							{later(chosenBar) ? (
								<TipRow label={t('还没到')} value="" />
							) : chosenParts.length ? (
								<>
									{chosenParts.map((key) => (
										<TipRow key={key} color={colorOf(key)} label={nameOf(key)} value={format(chosenBar.bySeries[key]!)} />
									))}
									{chosenParts.length > 1 && <TipRow label={t('合计')} value={format(stackTop(chosenBar))} strong />}
								</>
							) : (
								<TipRow label={t('没有用量')} value="" />
							)}
						</>
					)}
				</ChartTip>
				<span role="status" className="sr-only">
					{chosenBar ? t('{when}：{value}', { when: labels.long[chosen!]!, value: format(stackTop(chosenBar)) }) : ''}
				</span>
			</div>
			{!empty && (
				<footer className="rn-usage-foot">
					{busiest && (
						<span>
							{t('最多')} <b>{labels.long[peak]}</b> · {format(stackTop(busiest))}
						</span>
					)}
					<span>{t('{count} {unit}里有 {active} {unit}用过', { count: past.length, active, unit: words[unit] })}</span>
					{average !== null && (
						<span>
							{t('平均每{unit}', { unit: words[unit] })} <b>{format(average)}</b>
						</span>
					)}
					{unit === 'day' && (
						<span className="ml-auto inline-flex items-center gap-1.5">
							<i aria-hidden className="rn-usage-swatch" data-weekend="" />
							{t('周末')}
						</span>
					)}
				</footer>
			)}
		</section>
	);
}

/**
 * The axis's dates: every third or sixth hour; for days, each week's first, or every day when there is room; for weeks
 * the first of each month; for months each. Any that would crowd the one before is left out.
 */
function axisLabels(unit: TrendUnit, bars: readonly TrendBar[], short: readonly string[], slot: number, firstDay: number): { index: number; text: string }[] {
	const day = (i: number) => new Date(bars[i]!.from);
	const candidates: number[] = [];
	for (let i = 0; i < bars.length; i++) {
		const at = day(i);
		if (unit === 'hour') {
			if (at.getHours() % (slot * 3 >= LABEL_GAP ? 3 : slot * 6 >= LABEL_GAP ? 6 : 24) === 0 && at.getMinutes() === 0) candidates.push(i);
		} else if (unit === 'day') {
			if (slot >= LABEL_GAP || at.getDay() === firstDay || i === 0) candidates.push(i);
		} else if (unit === 'week') {
			if (i === 0 || at.getMonth() !== day(i - 1).getMonth()) candidates.push(i);
		} else candidates.push(i);
	}
	const out: { index: number; text: string }[] = [];
	let at = -Infinity;
	for (const index of candidates) {
		const x = index * slot + slot / 2;
		if (x - at < LABEL_GAP) continue;
		// By the hour over days, midnight names its day.
		out.push({ index, text: unit === 'hour' && day(index).getHours() === 0 && bars.length > 24 ? new Intl.DateTimeFormat(locale(), { month: 'numeric', day: 'numeric' }).format(bars[index]!.from) : short[index]! });
		at = x;
	}
	return out;
}
