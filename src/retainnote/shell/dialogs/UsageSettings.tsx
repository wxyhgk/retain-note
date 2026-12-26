import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { aiUsage, aiUsageSeries, type UsageHour, type UsageRange, type UsageShown, type UsageTotal } from '../../api/client';
import { showToast } from '../../common/toast';
import { errorText, Status } from './Frame';
import { Activity } from './usage/Activity';
import { downloadUsage, type UsageExportFormat } from './usage/export';
import { dayCount, dayOf, defaultUnit, mainCurrency, OTHER, periodStarts, rangeOf, seriesOrder, trendBars, trendUnits, type GroupBy, type Metric, type TrendUnit } from './usage/model';
import { costText, firstDayOfWeek, tokenCount } from './usage/text';
import { TimeOfDay } from './usage/TimeOfDay';
import { Trend } from './usage/Trend';
import './usage/usage.css';

export { costText, tokenCount };

/** How it changed since the range before: ↑ 12%, ↓ 5%; none when there is nothing to compare. */
function change(now: number, before: number | undefined): string {
	if (before === undefined) return '';
	if (!before) return now ? t('之前没有') : '';
	const percent = Math.round(((now - before) / before) * 100);
	if (!percent) return t('持平');
	return `${percent > 0 ? '↑' : '↓'} ${Math.abs(percent)}%`;
}

const usd = (total: UsageTotal) => total.cost.USD ?? 0;
/** The ranges' days (`all`: since the first hour used). */
const RANGE_DAYS: Record<UsageRange, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };

/** What 用量 counts and where it is kept: said in its ⓘ (ModelsSettings.tsx). */
export const USAGE_COUNTED = () => t('只算 AI 自己报了用量的轮次，没报的不估。花费是 AI 报的：Claude Code 报它算的；pi 按模型的价格算（没有价格的模型不算）；Codex 不报。记录在 RetainNote 的缓存里（.retainnote-cache/ai-usage.jsonl），不进 git。');

/**
 * 设置 › AI › 用量: what the AI panel's conversations used across them all (server/ai/ai-usage.mjs), in the last 7, 30
 * or 90 days or ever: the sums against the range before; the trend, stacked by AI or model, by the hour, day, week or
 * month, in tokens, turns or cost (usage/Trend.tsx); the hours of the day (usage/TimeOfDay.tsx); per model and per AI;
 * and the year's days (usage/Activity.tsx). The charts are drawn from the server's hours (`aiUsageSeries`), the sums
 * and tables from its sums for the range. 导出 downloads the range as CSV or JSON (usage/export.ts). Only what the
 * agents said: a turn of one that says nothing is not counted. After Kettu's usage page (THIRD_PARTY_NOTICES.md).
 */
export function UsageSettings() {
	const [range, setRange] = useState<UsageRange>('7d');
	const [shown, setShown] = useState<UsageShown | null>(null);
	const [hours, setHours] = useState<UsageHour[] | null>(null);
	const [metric, setMetric] = useState<Metric>('tokens');
	const [groupBy, setGroupBy] = useState<GroupBy>('agent');
	const [chosenUnit, setChosenUnit] = useState<TrendUnit | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	useEffect(() => {
		let current = true;
		const failed = (error: unknown) => current && setStatus({ text: errorText(error, t('读不到用量')), error: true });
		aiUsage(range).then((usage) => current && setShown(usage), failed);
		// Again with the range: what was said since it was opened is in.
		aiUsageSeries().then((series) => current && setHours(series.hours), failed);
		return () => {
			current = false;
		};
	}, [range]);

	const now = Date.now();
	const today = dayOf(now);
	const firstDay = firstDayOfWeek();
	const dayRange = useMemo(() => rangeOf(RANGE_DAYS[range], today, hours?.[0]?.at ?? null), [range, today, hours]);
	const units = trendUnits(dayCount(dayRange));
	const unit = chosenUnit && units.includes(chosenUnit) ? chosenUnit : units.includes(defaultUnit(dayCount(dayRange))) ? defaultUnit(dayCount(dayRange)) : units[0]!;
	const currency = useMemo(() => mainCurrency(hours ?? []), [hours]);
	const order = useMemo(() => seriesOrder(hours ?? [], groupBy), [hours, groupBy]);
	const bars = useMemo(() => trendBars(hours ?? [], periodStarts(dayRange, unit, firstDay), metric, currency, order.of), [hours, dayRange, unit, firstDay, metric, currency, order]);
	const colorOf = (key: string) => (key === OTHER ? 'var(--retainnote-series-other)' : `var(--retainnote-series-${order.keys.indexOf(key) + 1})`);
	const nameOf = (key: string) => (key === OTHER ? t('其他') : groupBy === 'agent' ? (order.names.get(key) ?? key) || '?' : key || t('（没说模型）'));
	const exportAs = (format: UsageExportFormat) => {
		if (!hours) return;
		const name = downloadUsage(format, { hours, range: dayRange, unit, firstDay, unknownModel: t('（没说模型）') });
		showToast(t('已导出 {name}，放在「下载」文件夹里', { name }));
	};

	const ranges: Array<{ id: UsageRange; label: string }> = [
		{ id: '7d', label: t('7 天') },
		{ id: '30d', label: t('30 天') },
		{ id: '90d', label: t('90 天') },
		{ id: 'all', label: t('全部') },
	];
	const metrics: Array<{ id: Metric; label: string }> = [
		{ id: 'tokens', label: 'Tokens' },
		{ id: 'turns', label: t('轮') },
		{ id: 'cost', label: t('花费') },
	];
	const unitNames: Record<TrendUnit, string> = { hour: t('时'), day: t('日'), week: t('周'), month: t('月') };
	const before = shown?.previous ?? null;
	return (
		<div id="usage-settings" className="flex flex-col gap-6">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<div className="flex gap-1.5" role="radiogroup" aria-label={t('范围')}>
					{ranges.map((each) => (
						<button
							key={each.id}
							type="button"
							role="radio"
							data-range={each.id}
							aria-checked={range === each.id}
							className={cn('h-8 min-w-14 rounded-md border border-input px-3 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors hover:bg-(--retainnote-hover)', range === each.id && 'border-foreground font-medium text-foreground')}
							onClick={() => setRange(each.id)}
						>
							{each.label}
						</button>
					))}
				</div>
				<div className="ml-auto flex items-center gap-2">
					<Choice<Metric> label={t('图里算什么')} name="metric" choices={metrics} chosen={metric} onChoose={setMetric} />
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button type="button" variant="outline" size="sm" id="usage-export" disabled={!hours}>
								<Download aria-hidden />
								{t('导出')}
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="min-w-44">
							<DropdownMenuItem data-export="csv" onSelect={() => exportAs('csv')}>
								{t('导出 CSV（表格）')}
							</DropdownMenuItem>
							<DropdownMenuItem data-export="json" onSelect={() => exportAs('json')}>
								{t('导出 JSON（完整统计）')}
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>
			{shown && (
				<>
					<dl id="usage-total" className="grid grid-cols-4 gap-2">
						{[
							{ key: 'turns', label: t('轮'), value: shown.total.turns.toLocaleString('en-US'), change: change(shown.total.turns, before?.turns) },
							{ key: 'conversations', label: t('对话'), value: shown.total.conversations.toLocaleString('en-US'), change: change(shown.total.conversations, before?.conversations) },
							{ key: 'tokens', label: 'Tokens', value: tokenCount(shown.total.tokens), change: change(shown.total.tokens, before?.tokens) },
							{ key: 'cost', label: t('花费'), value: costText(shown.total.cost), change: change(usd(shown.total), before ? usd(before) : undefined) },
						].map((each) => (
							<div key={each.key} data-total={each.key} className="grid gap-0.5 rounded-lg border border-border px-3 py-2.5">
								<dt className="text-(length:--retainnote-fs-caption) text-muted-foreground">{each.label}</dt>
								<dd className="text-(length:--retainnote-fs-title) font-semibold text-accent-foreground tabular-nums">{each.value}</dd>
								<dd className="min-h-4 text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums" title={before ? t('和之前同样长的一段比') : undefined}>
									{each.change}
								</dd>
							</div>
						))}
					</dl>
					{shown.total.tokens > 0 && (
						<p className="-mt-3 text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">
							{t('输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite}', { input: tokenCount(shown.total.input), output: tokenCount(shown.total.output), cacheRead: tokenCount(shown.total.cacheRead), cacheWrite: tokenCount(shown.total.cacheWrite) })}
						</p>
					)}
				</>
			)}
			{hours && (
				<>
					<Trend
						unit={unit}
						bars={bars}
						order={order.keys}
						nameOf={nameOf}
						colorOf={colorOf}
						metric={metric}
						currency={currency}
						now={now}
						firstDay={firstDay}
						controls={
							<>
								<Choice<GroupBy>
									label={t('按什么分')}
									name="group"
									choices={[
										{ id: 'agent', label: t('按 AI') },
										{ id: 'model', label: t('按模型') },
									]}
									chosen={groupBy}
									onChoose={setGroupBy}
								/>
								<Choice<TrendUnit> label={t('每根柱子')} name="unit" choices={units.map((id) => ({ id, label: unitNames[id] }))} chosen={unit} onChoose={setChosenUnit} />
							</>
						}
					/>
					<TimeOfDay hours={hours} metric={metric} currency={currency} range={dayRange} />
				</>
			)}
			{shown && (
				<>
					<UsageTable
						id="usage-models"
						title={t('按模型')}
						column={t('模型')}
						rows={shown.models.map((each) => ({ key: `${each.agent}/${each.name}`, name: each.name, note: each.agent, total: each }))}
					/>
					{shown.folders && (
						<UsageTable
							id="usage-folders"
							title={t('按对话文件夹')}
							hint={t('按当前文件夹统计。移动对话后，过去的用量也会归到新位置。')}
							column={t('文件夹')}
							rows={shown.folders.map(each => ({ key: each.id ?? '', name: each.name, note: t('{count} 个对话', { count: each.conversations }), total: each }))}
						/>
					)}
					<UsageTable id="usage-agents" title={t('按 AI')} column="AI" rows={shown.agents.map((each) => ({ key: each.name, name: each.name, note: '', total: each }))} />
				</>
			)}
			{hours && <Activity hours={hours} metric={metric} currency={currency} range={dayRange} today={today} firstDay={firstDay} />}
			<Status id="usage-status" {...status} />
		</div>
	);
}

/** A few choices side by side, one chosen (a radio group): what the charts count, what the bars are stacked by and per. */
function Choice<T extends string>({ label, name, choices, chosen, onChoose }: { label: string; name: string; choices: Array<{ id: T; label: ReactNode }>; chosen: T; onChoose(id: T): void }) {
	return (
		<div role="radiogroup" aria-label={label} data-choice={name} className="inline-flex h-7 items-center gap-0.5 rounded-md border border-input p-0.5">
			{choices.map((each) => (
				<button
					key={each.id}
					type="button"
					role="radio"
					data-value={each.id}
					aria-checked={chosen === each.id}
					className={cn('h-full min-w-8 rounded-sm px-2 text-(length:--retainnote-fs-caption) whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground', chosen === each.id && 'bg-(--retainnote-selected) font-medium text-foreground')}
					onClick={() => onChoose(each.id)}
				>
					{each.label}
				</button>
			))}
		</div>
	);
}

function UsageTable({ id, title, hint, column, rows }: { id: string; title: string; hint?: string; column: string; rows: Array<{ key: string; name: string; note: string; total: UsageTotal }> }) {
	return (
		<section className="flex flex-col gap-2">
			<h3 className="text-(length:--retainnote-fs-ui) font-medium text-foreground">{title}</h3>
			{hint && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{hint}</p>}
			{rows.length ? (
				<table id={id} className="w-full table-fixed border-collapse text-(length:--retainnote-fs-ui)">
					<thead>
						<tr className="border-b border-border text-left text-(length:--retainnote-fs-caption) text-muted-foreground">
							<th className="py-1.5 pr-2 font-normal">{column}</th>
							<th className="w-14 py-1.5 pr-2 text-right font-normal">{t('轮')}</th>
							<th className="w-24 py-1.5 pr-2 text-right font-normal">Tokens</th>
							<th className="w-24 py-1.5 text-right font-normal">{t('花费')}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.key} className="border-b border-border last:border-b-0" data-row={row.name}>
								<td className="truncate py-1.5 pr-2" title={row.name}>
									{row.name}
									{row.note && <span className="ml-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{row.note}</span>}
								</td>
								<td className="py-1.5 pr-2 text-right tabular-nums">{row.total.turns}</td>
								<td className="py-1.5 pr-2 text-right tabular-nums" title={t('输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite}', { input: tokenCount(row.total.input), output: tokenCount(row.total.output), cacheRead: tokenCount(row.total.cacheRead), cacheWrite: tokenCount(row.total.cacheWrite) })}>
									{tokenCount(row.total.tokens)}
								</td>
								<td className="py-1.5 text-right tabular-nums">{costText(row.total.cost)}</td>
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('这段时间没有记下用量')}</p>
			)}
		</section>
	);
}
