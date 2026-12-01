import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { aiUsage, type UsageRange, type UsageShown, type UsageTotal } from '../../api/client';
import { errorText, Status } from './Frame';
import { Hint } from './settings-parts';

/** Tokens as a Chinese reader counts them: 8,400; 12.3 万; 1.2 亿. */
export function tokenCount(count: number): string {
	if (count >= 1e8) return t('{count} 亿', { count: (count / 1e8).toFixed(1) });
	if (count >= 1e4) return t('{count} 万', { count: (count / 1e4).toFixed(1) });
	return count.toLocaleString('en-US');
}

/** What it cost, each currency (US dollars as $); a dash when no agent said. */
export function costText(cost: Record<string, number>): string {
	const said = Object.entries(cost).filter(([, amount]) => amount > 0);
	if (!said.length) return '—';
	return said
		.map(([currency, amount]) => {
			const shown = amount < 0.01 ? '< 0.01' : amount.toFixed(2);
			return currency === 'USD' ? (amount < 0.01 ? '< $0.01' : `$${shown}`) : `${shown} ${currency}`;
		})
		.join(' + ');
}

/** How it changed since the range before: ↑ 12%, ↓ 5%; none when there is nothing to compare. */
function change(now: number, before: number | undefined): string {
	if (before === undefined) return '';
	if (!before) return now ? t('之前没有') : '';
	const percent = Math.round(((now - before) / before) * 100);
	if (!percent) return t('持平');
	return `${percent > 0 ? '↑' : '↓'} ${Math.abs(percent)}%`;
}

const usd = (total: UsageTotal) => total.cost.USD ?? 0;
const DAYS = () => [t('一'), t('二'), t('三'), t('四'), t('五'), t('六'), t('日')];

/** What 用量 counts and where it is kept: said in its ⓘ (ModelsSettings.tsx). */
export const USAGE_COUNTED = () => t('只算 AI 自己报了用量的轮次，没报的不估。花费是 AI 报的：Claude Code 报它算的；pi 按模型的价格算（没有价格的模型不算）；Codex 不报。记录在 RetainNote 的缓存里（.retainnote-cache/ai-usage.jsonl），不进 git。');

/**
 * 设置 › AI › 用量: what the AI panel's conversations used across them all (server/ai/ai-usage.mjs), in the last 7 or
 * 30 days or ever: the sums against the range before, per model and per AI, and when in the week the AI is asked.
 * Only what the agents said: a turn of one that says nothing is not counted.
 */
export function UsageSettings() {
	const [range, setRange] = useState<UsageRange>('7d');
	const [shown, setShown] = useState<UsageShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	useEffect(() => {
		let current = true;
		aiUsage(range).then(
			(usage) => current && setShown(usage),
			(error: unknown) => current && setStatus({ text: errorText(error, t('读不到用量')), error: true }),
		);
		return () => {
			current = false;
		};
	}, [range]);
	const ranges: Array<{ id: UsageRange; label: string }> = [
		{ id: '7d', label: t('7 天') },
		{ id: '30d', label: t('30 天') },
		{ id: 'all', label: t('全部') },
	];
	const before = shown?.previous ?? null;
	const most = shown ? Math.max(1, ...shown.hours.flat()) : 1;
	return (
		<div id="usage-settings" className="flex flex-col gap-6">
			<div className="flex gap-1.5" role="radiogroup" aria-label={t('范围')}>
				{ranges.map((each) => (
					<button
						key={each.id}
						type="button"
						role="radio"
						data-range={each.id}
						aria-checked={range === each.id}
						className={cn('h-8 min-w-16 rounded-md border border-input px-3 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors hover:bg-(--retainnote-hover)', range === each.id && 'border-foreground font-medium text-foreground')}
						onClick={() => setRange(each.id)}
					>
						{each.label}
					</button>
				))}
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
					<UsageTable
						id="usage-models"
						title={t('按模型')}
						column={t('模型')}
						rows={shown.models.map((each) => ({ key: `${each.agent}/${each.name}`, name: each.name, note: each.agent, total: each }))}
					/>
					<UsageTable id="usage-agents" title={t('按 AI')} column="AI" rows={shown.agents.map((each) => ({ key: each.name, name: each.name, note: '', total: each }))} />
					<section className="flex flex-col gap-2">
						<h3 className="flex items-center gap-1 text-(length:--retainnote-fs-ui) font-medium text-foreground">
							{t('什么时候用')}
							<Hint text={t('每格一小时，颜色越深轮数越多')} />
						</h3>
						<div id="usage-hours" className="grid grid-cols-[1.25rem_repeat(24,minmax(0,1fr))] gap-[2px] text-(length:--retainnote-fs-caption) text-muted-foreground">
							<span />
							{Array.from({ length: 24 }, (_, hour) => (
								<span key={hour} className="text-center whitespace-nowrap tabular-nums">
									{hour % 6 === 0 ? hour : ''}
								</span>
							))}
							{shown.hours.map((row, day) => [
								<span key={`day-${day}`} className="leading-[14px]">
									{DAYS()[day]}
								</span>,
								...row.map((count, hour) => (
									<span
										key={`${day}-${hour}`}
										data-count={count}
										className="h-3.5 rounded-xs text-foreground"
										title={t('周{day} {hour} 时：{count} 轮', { day: DAYS()[day], hour, count })}
										style={{ background: count ? `color-mix(in srgb, currentColor ${Math.round(15 + (85 * count) / most)}%, transparent)` : 'var(--retainnote-hover)' }}
									/>
								)),
							])}
						</div>
					</section>
				</>
			)}
			<Status id="usage-status" {...status} />
		</div>
	);
}

function UsageTable({ id, title, column, rows }: { id: string; title: string; column: string; rows: Array<{ key: string; name: string; note: string; total: UsageTotal }> }) {
	return (
		<section className="flex flex-col gap-2">
			<h3 className="text-(length:--retainnote-fs-ui) font-medium text-foreground">{title}</h3>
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
