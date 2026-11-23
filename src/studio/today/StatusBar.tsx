import { Cog, Hourglass } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import type { TodayJob } from '../api/today.ts';
import { elapsedText, jobName, jobSince, pageTitle, statusOf } from './today-format.ts';
import { todayHost } from './today-host.ts';
import { useNow, useToday } from './today-store.ts';
import './today.css';

/**
 * The status line under the card: one line, quiet, of what goes on beyond the page — the AI (the conversation waiting on
 * the author first, else the one at work: its title, what it does, how long), the calculations running (hovered, each
 * of them), how many conversations wait, whether QQ is connected. Nothing of the page open (its saving, its words: the
 * address bar's). Each opens what it says. Nothing going on: empty, its height kept.
 */
export function StatusBar() {
	const { light, full } = useToday(false);
	const status = statusOf(full ?? light);
	const now = useNow(Boolean(status.ai || status.jobs.length), 1000);
	const host = todayHost();
	const { ai, jobs } = status;
	// Only one waiting, and it the AI shown: not said twice.
	const waitingMore = status.nextWaiting ? status.waiting : 0;
	return (
		<div data-ui className="today-status" id="status-line">
			<div className="flex h-[26px] items-center gap-1 px-2 text-[12px] leading-none text-muted-foreground select-none" role="status" aria-label={t('状态')}>
				{ai && (
					<button type="button" data-part="ai" data-waiting={ai.waiting ? '' : undefined} className={ITEM} title={t('打开对话「{title}」', { title: ai.title })} onClick={() => host.openChat(ai.id)}>
						<span aria-hidden className="today-dot" data-tone={ai.waiting ? 'waiting' : 'busy'} />
						<span className="max-w-[220px] truncate text-foreground">{ai.title}</span>
						<span className={cn('max-w-[260px] truncate', ai.waiting && 'text-foreground')}>{ai.text}</span>
						{!ai.waiting && <span className="tabular-nums">{elapsedText(now - ai.since)}</span>}
						{status.moreAi > 0 && <span>{t('另有 {n} 个在忙', { n: status.moreAi })}</span>}
					</button>
				)}
				{jobs.length > 0 && <Jobs jobs={jobs} now={now} />}
				{waitingMore > 0 && (
					<button type="button" data-part="waiting" className={ITEM} title={t('在等你回应的对话')} onClick={() => status.nextWaiting && host.openChat(status.nextWaiting)}>
						<Hourglass aria-hidden className="size-3.5" />
						{t('{n} 个在等你', { n: status.waiting })}
					</button>
				)}
				<span className="flex-1" />
				{status.qq && (
					<span data-part="qq" data-state={status.qq} className="inline-flex h-[22px] items-center gap-1.5 px-1.5" title={status.qq === 'connected' ? t('QQ 已连上：不在电脑前时消息会发到 QQ') : t('QQ 没连上：不在电脑前时收不到消息')}>
						<span aria-hidden className="today-dot" data-tone={status.qq === 'connected' ? undefined : 'off'} />
						{status.qq === 'connected' ? t('QQ 已连上') : t('QQ 未连')}
					</span>
				)}
			</div>
		</div>
	);
}

const ITEM = 'inline-flex h-[22px] min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors hover:bg-[var(--studio-fill)] hover:text-foreground focus-visible:bg-[var(--studio-fill)] focus-visible:outline-none';

/** The calculations running: one by its name and how long; several by how many. Hovered (or reached by Tab), each. */
function Jobs({ jobs, now }: { jobs: TodayJob[]; now: number }) {
	const host = todayHost();
	const [first] = jobs;
	const since = (job: TodayJob) => jobSince(job);
	return (
		<div className="group relative" data-part="jobs">
			<button type="button" className={ITEM} aria-haspopup="true" title={jobs.length === 1 ? t('打开《{title}》', { title: pageTitle(first.article) }) : undefined} onClick={() => host.openJob(first.slug, first.id)}>
				<Cog aria-hidden className="size-3.5" />
				{jobs.length === 1 ? (
					<>
						<span className="max-w-[200px] truncate">{jobName(first)}</span>
						{since(first) !== null && <span className="tabular-nums">{elapsedText(now - (since(first) ?? now))}</span>}
					</>
				) : (
					t('{n} 个计算在跑', { n: jobs.length })
				)}
			</button>
			<div className="invisible absolute bottom-full left-0 z-30 pb-1.5 opacity-0 transition-opacity duration-100 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
				<div className="grid w-80 gap-px rounded-lg bg-popover p-1 text-popover-foreground shadow-md" data-part="jobs-list">
					{jobs.map((job) => (
						<button key={`${job.slug}/${job.id}/${job.run}`} type="button" data-job={`${job.slug}/${job.id}`} className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-[var(--studio-fill)] focus-visible:bg-[var(--studio-fill)] focus-visible:outline-none" onClick={() => host.openJob(job.slug, job.id)}>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-foreground">{jobName(job)}</span>
								<span className="mt-0.5 block truncate text-muted-foreground">{t('《{title}》', { title: pageTitle(job.article) })}{job.host ? ` · ${job.host}` : ''}</span>
							</span>
							{since(job) !== null && <span className="shrink-0 text-muted-foreground tabular-nums">{elapsedText(now - (since(job) ?? now))}</span>}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}
