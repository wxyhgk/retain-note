import { t } from '@blog/i18n/index.mjs';
import { RUN_STATE_NAMES } from '@blog/compute/job-fence.mjs';
import type { TodayDoing, TodayJob, TodayLight, TodayQQ, TodayWaiting } from '../api/today.ts';

/**
 * How 今天 and the status line say what they show: the day, how long something has gone on, what an AI waits for or
 * is doing, a calculation's name; and what the status line puts first. No page here (the unit tests read it).
 */

const two = (value: number) => String(value).padStart(2, '0');

/** The day as the page heads it: 11月23日 · 星期日. */
export function dateLine(now: number): string {
	const date = new Date(now);
	const weekdays = [t('星期日'), t('星期一'), t('星期二'), t('星期三'), t('星期四'), t('星期五'), t('星期六')];
	return t('{month}月{day}日 · {weekday}', { month: date.getMonth() + 1, day: date.getDate(), weekday: weekdays[date.getDay()] });
}

/** What the page says first, by the time of day. */
export function greeting(now: number): string {
	const hour = new Date(now).getHours();
	if (hour < 5) return t('夜深了');
	if (hour < 11) return t('早上好');
	if (hour < 13) return t('中午好');
	if (hour < 18) return t('下午好');
	return t('晚上好');
}

/** How long, in a few words: 12 秒, 3 分钟, 1 小时 5 分, 2 天. */
export function elapsedText(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return t('{n} 秒', { n: seconds });
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return t('{n} 分钟', { n: minutes });
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return minutes % 60 ? t('{hours} 小时 {minutes} 分', { hours, minutes: minutes % 60 }) : t('{n} 小时', { n: hours });
	return t('{n} 天', { n: Math.floor(hours / 24) });
}

/** A time of day: 14:05. */
export function clockText(ms: number): string {
	const date = new Date(ms);
	return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** What a conversation waits for: 等你允许, 等你回答 (and how many more). */
export function waitText(entry: Pick<TodayWaiting, 'kind' | 'count'>): string {
	const what = entry.kind === 'permission' ? t('等你允许') : t('等你回答');
	return entry.count > 1 ? t('{what}（共 {count} 处）', { what, count: entry.count }) : what;
}

/** What a conversation at work is doing, in words. */
export function doingText(doing: TodayDoing): string {
	if (!doing) return t('在做事');
	if (doing.kind === 'tool') return doing.title || t('在用工具');
	if (doing.kind === 'thinking') return t('在想');
	if (doing.kind === 'writing') return t('在写回答');
	return t('在整理上下文');
}

/** A conversation's title, or what one not named is called. */
export const chatTitle = (title: string): string => title.trim() || t('新对话');

/** A page's title, or what one not named is called. */
export const pageTitle = (title: string): string => title.trim() || t('无标题');

/** A calculation by its name: the block's (its job's id when it has none), and its molecule: 过渡态 · C6H8. */
export function jobName(job: Pick<TodayJob, 'title' | 'id' | 'molecule'>): string {
	const name = job.title.trim() || job.id;
	return job.molecule ? `${name} · ${job.molecule}` : name;
}

/** A calculation's state in words (准备中, 排队中, 运行中…). */
export function jobState(state: string): string {
	return (RUN_STATE_NAMES as Record<string, string>)[state] ?? state;
}

/** When a calculation began, as far as it is known (not yet started: when it was made). */
export const jobSince = (job: Pick<TodayJob, 'started' | 'created'>): number | null => job.started ?? job.created;

/** What the status line shows: the AI first (one waiting on the author before one at work), the calculations, QQ. */
export type StatusShown = {
	/** The conversation to show: its id and title, whether it waits on the author, what it does or waits for, since when. */
	ai: { id: string; title: string; waiting: boolean; text: string; since: number } | null;
	/** How many more conversations are at work than the one shown. */
	moreAi: number;
	waiting: number;
	/** The conversation waiting that is not the one shown, the longest waiting first (null: none). */
	nextWaiting: string | null;
	jobs: TodayJob[];
	/** QQ: connected or not; not set up (or off), not shown. */
	qq: 'connected' | 'away' | null;
};

export function qqShown(qq: TodayQQ): StatusShown['qq'] {
	if (!qq || qq.state === 'unset' || qq.state === 'off') return null;
	return qq.state === 'connected' ? 'connected' : 'away';
}

export function statusOf(today: TodayLight | null): StatusShown {
	if (!today) return { ai: null, moreAi: 0, waiting: 0, nextWaiting: null, jobs: [], qq: null };
	// The one that has waited longest first.
	const queue = [...today.waiting].sort((a, b) => a.since - b.since);
	const waiting = queue[0];
	const running = today.running[0];
	const ai = waiting
		? { id: waiting.id, title: chatTitle(waiting.title), waiting: true, text: waitText(waiting), since: waiting.since }
		: running
			? { id: running.id, title: chatTitle(running.title), waiting: false, text: doingText(running.doing), since: running.since }
			: null;
	const busy = today.running.filter((entry) => entry.id !== ai?.id).length;
	return { ai, moreAi: busy, waiting: today.waiting.length, nextWaiting: queue[1]?.id ?? null, jobs: today.jobs.running, qq: qqShown(today.qq) };
}

/** A line of a brief as the page draws it: a heading (a line all bold), an item of a list, or words; bold kept. */
export type BriefLine = { kind: 'heading' | 'item' | 'text'; parts: Array<{ text: string; bold: boolean }> };

/** The brief's Markdown (what the model wrote: bold headings, lists), read as lines to draw; nothing else of it read. */
export function briefLines(markdown: string): BriefLine[] {
	return markdown
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => {
			const heading = /^\*\*([^*]+)\*\*[:：]?$/u.exec(line) ?? /^#{1,6}\s+(.+)$/u.exec(line);
			if (heading) return { kind: 'heading', parts: [{ text: heading[1].trim(), bold: true }] };
			const item = /^(?:[-*•]|\d+[.、)])\s+(.*)$/u.exec(line);
			const words = item ? item[1] : line;
			const parts = words
				.split(/(\*\*[^*]+\*\*)/u)
				.filter(Boolean)
				.map((piece) => (/^\*\*[^*]+\*\*$/u.test(piece) ? { text: piece.slice(2, -2), bold: true } : { text: piece, bold: false }));
			return { kind: item ? 'item' : 'text', parts };
		});
}
