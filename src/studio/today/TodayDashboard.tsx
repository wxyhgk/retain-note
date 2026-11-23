import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { AlarmClock, Brain, ChevronRight, CircleAlert, CircleCheck, ExternalLink, FileText, FlaskConical, Hourglass, MessageSquareText, Newspaper, Plus, Sparkles, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import type { TodayJob, TodayShown } from '../api/today.ts';
import { timeAgo } from '../common/time-ago.ts';
import { briefLines, chatTitle, clockText, dateLine, doingText, elapsedText, greeting, jobName, jobSince, jobState, pageTitle, waitText } from './today-format.ts';
import { todayHost } from './today-host.ts';
import { refreshToday, useNow, useToday } from './today-store.ts';
import './today.css';

/**
 * 今天: what there is for the author today, on one calm page (in the white card; and when no page is open). Only the
 * parts that have something, in this order: the conversations waiting on the author, what is at work (AI turns,
 * calculations), the calculations over today, today's brief, the papers found, the memory's proposals, the pages
 * written in last, today's scheduled tasks. Nothing at all going on: a quiet line and what to begin. Each thing opens
 * where it is (today-host.ts); drawn again as it changes (today-store.ts).
 */
export function TodayDashboard() {
	const { full, failed } = useToday(true);
	const ticking = Boolean(full && (full.running.length || full.jobs.running.length));
	const now = useNow(ticking, 1000);
	const clock = full ? Math.max(now, full.now) : now;
	return (
		<div data-ui className="today-dashboard" id="today-dashboard">
			<div className="mx-auto w-full max-w-[820px] px-8 pt-14 pb-24 max-sm:px-5">
				<header className="mb-9">
					<p className="text-[13px] text-muted-foreground" id="today-date">
						{dateLine(clock)}
					</p>
					<h1 className="mt-1 text-[30px] leading-tight font-semibold text-foreground">{greeting(clock)}</h1>
					<p className="mt-2 min-h-[22px] text-[14px] text-muted-foreground" id="today-summary">
						{full ? summaryOf(full) : ''}
					</p>
				</header>
				{full ? <Sections today={full} now={clock} /> : failed ? <Failed why={failed} /> : <Skeleton />}
			</div>
		</div>
	);
}

/** The line under the greeting: what waits, what is at work, in a few words. */
function summaryOf(today: TodayShown): string {
	const parts: string[] = [];
	if (today.waiting.length) parts.push(t('{n} 个对话在等你', { n: today.waiting.length }));
	const busy = today.running.filter((entry) => !today.waiting.some((waiting) => waiting.id === entry.id)).length;
	if (busy) parts.push(t('AI 在忙 {n} 件事', { n: busy }));
	if (today.jobs.running.length) parts.push(t('{n} 个计算在跑', { n: today.jobs.running.length }));
	if (today.jobs.failed.length) parts.push(t('{n} 个计算失败了', { n: today.jobs.failed.length }));
	return parts.length ? `${parts.join(t('，'))}${t('。')}` : quietDay(today) ? t('今天很安静：没有在等你的对话，也没有在跑的计算。') : t('没有在等你的事。');
}

/** Nothing going on: no conversation waiting or at work, no calculation, no brief, papers, proposals or tasks. */
function quietDay(today: TodayShown): boolean {
	return !today.waiting.length && !today.running.length && !today.jobs.running.length && !today.jobs.done.length && !today.jobs.failed.length && !today.brief && !today.found && !today.memory.proposals && !today.scheduled.length;
}

function Sections({ today, now }: { today: TodayShown; now: number }) {
	const host = todayHost();
	const waitingIds = new Set(today.waiting.map((entry) => entry.id));
	const running = today.running.filter((entry) => !waitingIds.has(entry.id));
	const over = [...today.jobs.failed, ...today.jobs.done];
	const quiet = quietDay(today);
	return (
		<div className="grid gap-9">
			{quiet && <Quiet />}
			{today.waiting.length > 0 && (
				<Section kind="waiting" title={t('在等你')} count={today.waiting.length}>
					<Group>
						{today.waiting.map((entry) => (
							<Row key={entry.id} icon={Hourglass} strong data-id={entry.id} title={chatTitle(entry.title)} detail={entry.what} onClick={() => host.openChat(entry.id)} aside={<span className="text-[12px] text-muted-foreground tabular-nums">{timeAgo(entry.since, now)}</span>}>
								<span className="shrink-0 rounded-full border border-[var(--studio-hairline)] bg-background px-2 py-0.5 text-[12px] text-foreground">{waitText(entry)}</span>
							</Row>
						))}
					</Group>
				</Section>
			)}
			{(running.length > 0 || today.jobs.running.length > 0) && (
				<Section kind="running" title={t('正在跑')} count={running.length + today.jobs.running.length}>
					<Group>
						{running.map((entry) => (
							<Row key={entry.id} icon={Sparkles} data-id={entry.id} title={chatTitle(entry.title)} detail={doingText(entry.doing)} onClick={() => host.openChat(entry.id)} aside={<Elapsed ms={now - entry.since} />} progress />
						))}
						{today.jobs.running.map((job) => (
							<Row
								key={`${job.slug}/${job.id}/${job.run}`}
								icon={FlaskConical}
								data-job={`${job.slug}/${job.id}`}
								title={jobName(job)}
								detail={jobDetail(job)}
								onClick={() => host.openJob(job.slug, job.id)}
								aside={jobSince(job) !== null ? <Elapsed ms={now - (jobSince(job) ?? now)} /> : null}
								progress
							/>
						))}
					</Group>
				</Section>
			)}
			{over.length > 0 && (
				<Section kind="done" title={t('今天算完的')} count={over.length}>
					<Group>
						{over.map((job) => (
							<Row
								key={`${job.slug}/${job.id}/${job.run}`}
								icon={job.state === 'done' ? CircleCheck : CircleAlert}
								failed={job.state !== 'done'}
								data-job={`${job.slug}/${job.id}`}
								title={jobName(job)}
								detail={job.state === 'done' ? jobDetail(job) : `${jobState(job.state)}${job.error ? t('：{error}', { error: job.error }) : ''}`}
								onClick={() => host.openJob(job.slug, job.id)}
								aside={job.finished ? <span className="text-[12px] text-muted-foreground tabular-nums">{clockText(job.finished)}</span> : null}
							/>
						))}
					</Group>
				</Section>
			)}
			{today.brief && (
				<Section kind="brief" title={t('今日简报')}>
					<Brief brief={today.brief} />
				</Section>
			)}
			{today.found && (
				<Section kind="found" title={t('为你找到')} count={today.found.count}>
					<Group>
						{today.found.papers.map((paper) => (
							<a key={paper.url} href={paper.url} target="_blank" rel="noreferrer" className={ROW}>
								<Icon icon={Newspaper} />
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[14px] text-foreground">{paper.title}</span>
									{paper.meta && <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{paper.meta}</span>}
								</span>
								<ExternalLink aria-hidden className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
							</a>
						))}
					</Group>
				</Section>
			)}
			{today.memory.proposals > 0 && (
				<Section kind="memory" title={t('记忆整理')}>
					<Group>
						<Row icon={Brain} title={t('{n} 条建议等你看', { n: today.memory.proposals })} detail={t('AI 整理记忆时提的改动，你同意了才会改')} onClick={() => host.openMemory()} aside={<ChevronRight aria-hidden className="size-4 text-muted-foreground" />} />
					</Group>
				</Section>
			)}
			{today.recent.length > 0 && (
				<Section kind="recent" title={t('最近在写')}>
					<div className="grid grid-cols-3 gap-2.5 max-sm:grid-cols-2">
						{today.recent.map((page) => (
							<button
								key={page.slug}
								type="button"
								data-slug={page.slug}
								className="group flex min-h-[92px] flex-col items-start gap-2 rounded-xl border border-[var(--studio-hairline)] bg-background p-3 text-left transition-colors hover:bg-[var(--studio-fill)] focus-visible:bg-[var(--studio-fill)] focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
								onClick={() => host.openPage(page.slug)}
							>
								<span className="grid size-6 place-items-center text-[18px] leading-none">{page.icon || <FileText aria-hidden className="size-5 text-muted-foreground" />}</span>
								<span className="line-clamp-2 w-full text-[14px] leading-snug font-medium text-foreground">{pageTitle(page.title)}</span>
								<span className="mt-auto text-[12px] text-muted-foreground">{timeAgo(page.modified, now)}</span>
							</button>
						))}
					</div>
				</Section>
			)}
			{today.scheduled.length > 0 && (
				<Section kind="scheduled" title={t('今天的定时任务')} count={today.scheduled.length}>
					<Group>
						{today.scheduled.map((task) => (
							<div key={task.id} data-id={task.id} className="flex items-center gap-3 px-3.5 py-2.5">
								<Icon icon={AlarmClock} />
								<span className="w-12 shrink-0 text-[13px] text-muted-foreground tabular-nums">{clockText(task.at)}</span>
								<span className="min-w-0 flex-1 truncate text-[14px] text-foreground">{task.name}</span>
							</div>
						))}
					</Group>
				</Section>
			)}
		</div>
	);
}

/** Where a calculation is: its page, its machine, how it is going. */
function jobDetail(job: TodayJob): string {
	return [t('《{title}》', { title: pageTitle(job.article) }), job.host, jobState(job.state)].filter(Boolean).join(' · ');
}

function Section({ kind, title, count, children }: { kind: string; title: string; count?: number; children: ReactNode }) {
	const id = useId();
	return (
		<section aria-labelledby={id} data-section={kind}>
			<h2 id={id} className="mb-2.5 flex items-baseline gap-1.5 px-0.5 text-[13px] font-medium text-muted-foreground">
				{title}
				{count !== undefined && count > 1 && <span className="text-[12px] font-normal tabular-nums">{count}</span>}
			</h2>
			{children}
		</section>
	);
}

function Group({ children }: { children: ReactNode }) {
	return <div className="divide-y divide-[var(--studio-hairline)] overflow-hidden rounded-xl border border-[var(--studio-hairline)] bg-background">{children}</div>;
}

const ROW = 'group relative flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--studio-fill)] focus-visible:bg-[var(--studio-fill)] focus-visible:outline-none';

function Icon({ icon: Glyph, failed = false }: { icon: LucideIcon; failed?: boolean }) {
	return (
		<span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--studio-fill)]">
			<Glyph aria-hidden className={cn('size-4', failed ? 'text-destructive' : 'text-muted-foreground')} />
		</span>
	);
}

/**
 * A line of a group: its icon, title and the words under it, what is at its end (`aside`), what goes before that
 * (children); `progress`, a thin line at its foot that runs while it does; `strong`, its title heavier (waiting on the author).
 */
function Row({ icon, title, detail, aside, progress = false, strong = false, failed = false, children, ...props }: { icon: LucideIcon; title: string; detail?: string; aside?: ReactNode; progress?: boolean; strong?: boolean; failed?: boolean; children?: ReactNode } & Omit<ComponentProps<'button'>, 'title'>) {
	return (
		<button type="button" className={ROW} {...props}>
			<Icon icon={icon} failed={failed} />
			<span className="min-w-0 flex-1">
				<span className={cn('block truncate text-[14px] text-foreground', strong && 'font-medium')}>{title}</span>
				{detail && <span className={cn('mt-0.5 block truncate text-[13px]', failed ? 'text-destructive' : 'text-muted-foreground')}>{detail}</span>}
			</span>
			{children}
			{aside && <span className="shrink-0">{aside}</span>}
			{progress && <span aria-hidden className="today-progress" />}
		</button>
	);
}

function Elapsed({ ms }: { ms: number }) {
	return <span className="text-[12px] text-muted-foreground tabular-nums">{elapsedText(ms)}</span>;
}

/** Today's brief: its first lines; 展开, all of it in place. */
function Brief({ brief }: { brief: NonNullable<TodayShown['brief']> }) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const lines = briefLines(open ? brief.text : brief.lines.join('\n'));
	return (
		<div className="rounded-xl border border-[var(--studio-hairline)] bg-background px-4 py-3.5">
			<div id={id} className="grid gap-1 text-[14px] leading-relaxed text-foreground" data-open={open ? '' : undefined}>
				{lines.map((line, at) => (
					<p key={at} className={cn(line.kind === 'heading' && 'mt-1.5 text-[13px] font-medium text-muted-foreground first:mt-0', line.kind === 'item' && 'relative pl-4')}>
						{line.kind === 'item' && <span aria-hidden className="absolute top-[0.7em] left-1 size-1 rounded-full bg-muted-foreground" />}
						{line.parts.map((part, index) => (part.bold && line.kind !== 'heading' ? <strong key={index} className="font-semibold">{part.text}</strong> : <span key={index}>{part.text}</span>))}
					</p>
				))}
			</div>
			{(brief.more || open) && (
				<button type="button" aria-expanded={open} aria-controls={id} className="mt-2 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none" onClick={() => setOpen(!open)}>
					{open ? t('收起') : t('展开')}
				</button>
			)}
		</div>
	);
}

/** Nothing going on today (said in the line under the greeting): what to begin. */
function Quiet() {
	const host = todayHost();
	const action = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--studio-hairline)] bg-background px-3 text-[13px] text-foreground transition-colors hover:bg-[var(--studio-fill)] focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none';
	return (
		<div data-section="quiet" className="-mt-3">
			<div className="flex flex-wrap gap-2">
				<button type="button" id="today-new-page" className={action} onClick={() => host.newPage()}>
					<Plus aria-hidden className="size-3.5 text-muted-foreground" />
					{t('新建页面')}
				</button>
				<button type="button" id="today-ask-ai" className={action} onClick={() => host.askAi()}>
					<MessageSquareText aria-hidden className="size-3.5 text-muted-foreground" />
					{t('问 AI')}
				</button>
			</div>
		</div>
	);
}

/** Before the first answer: the shape of what will come, no words. */
function Skeleton() {
	return (
		<div aria-busy="true" aria-label={t('正在读取今天的情况')} className="grid gap-9" id="today-skeleton">
			{[2, 3].map((rows, at) => (
				<div key={at}>
					<div className="mb-2.5 h-4 w-16 rounded bg-[var(--studio-fill)]" />
					<div className="divide-y divide-[var(--studio-hairline)] rounded-xl border border-[var(--studio-hairline)]">
						{Array.from({ length: rows }, (_, row) => (
							<div key={row} className="flex items-center gap-3 px-3.5 py-2.5">
								<span className="size-8 rounded-lg bg-[var(--studio-fill)]" />
								<span className="grid flex-1 gap-1.5">
									<span className="h-3.5 w-2/5 rounded bg-[var(--studio-fill-2)]" />
									<span className="h-3 w-3/5 rounded bg-[var(--studio-fill)]" />
								</span>
							</div>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

function Failed({ why }: { why: string }) {
	return (
		<div className="grid justify-items-start gap-2" role="alert">
			<p className="text-[14px] text-destructive">{t('没能读到今天的情况：{why}', { why })}</p>
			<button type="button" className="rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground" onClick={() => void refreshToday()}>
				{t('再试一次')}
			</button>
		</div>
	);
}
