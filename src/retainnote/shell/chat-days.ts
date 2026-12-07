import { locale, t } from '@blog/i18n/index.mjs';

/**
 * Times in the left column's conversation list, as OpenChamber's session sidebar words them: the day headings of the list
 * by time (今天, 昨天, then the date), how long ago a row was spoken in, how long a turn has run. Pure: the day it is now
 * is given.
 */

// From OpenChamber: packages/ui/src/components/session/sidebar/timelineDates.ts (adapted: Chinese through t(), no
// lead or unstarted entries: every conversation has a time)

export type ChatDay = {
	/** The local calendar day, `2026-12-08`. */
	dayKey: string;
	dayStartMs: number;
	relation: 'today' | 'yesterday' | 'date';
	sameYear: boolean;
};

/** The start of the local day `ms` is in (a 23- or 25-hour day around a clock change keeps its own yesterday). */
export const localDayStart = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);

const pad = (value: number): string => String(value).padStart(2, '0');

/** The day `timestampMs` falls on, seen from today (`todayStartMs`); a time to come counts as today. Null: no time. */
export function chatDay(timestampMs: number, todayStartMs: number): ChatDay | null {
	if (!Number.isFinite(timestampMs) || timestampMs <= 0) return null;
	const dayStartMs = Math.min(localDayStart(timestampMs), todayStartMs);
	const date = new Date(dayStartMs);
	const relation = dayStartMs === todayStartMs ? 'today' : dayStartMs === localDayStart(todayStartMs - 1) ? 'yesterday' : 'date';
	return {
		dayKey: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
		dayStartMs,
		relation,
		sameYear: date.getFullYear() === new Date(todayStartMs).getFullYear(),
	};
}

/**
 * Where a list newest first takes a day heading: the index of each row that begins an older day than the one above it,
 * with that day (the first row always heads its day). A row with no time joins the day above it.
 */
export function dayBreaks(times: readonly number[], todayStartMs: number): Array<{ at: number; day: ChatDay }> {
	const breaks: Array<{ at: number; day: ChatDay }> = [];
	let current: ChatDay | null = null;
	times.forEach((time, at) => {
		const day = chatDay(time, todayStartMs);
		if (!day || (current && day.dayStartMs >= current.dayStartMs)) return;
		current = day;
		breaks.push({ at, day });
	});
	return breaks;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** A day heading's words: 今天, 昨天, or the date (12月3日; with the year once it is not this year's). */
export function dayLabel(day: ChatDay, intlLocale: string = locale()): string {
	if (day.relation === 'today') return t('今天');
	if (day.relation === 'yesterday') return t('昨天');
	const cacheKey = `${intlLocale}\u0000${day.sameYear}`;
	let formatter = dateFormatters.get(cacheKey);
	if (!formatter) {
		// The stored calendar day formatted in UTC: a formatter made before the time zone changed cannot move it a day.
		formatter = new Intl.DateTimeFormat(intlLocale, day.sameYear ? { month: 'short', day: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
		dateFormatters.set(cacheKey, formatter);
	}
	const [year, month, date] = day.dayKey.split('-').map(Number) as [number, number, number];
	return formatter.format(Date.UTC(year, month - 1, date));
}

// From OpenChamber: packages/ui/src/components/session/sidebar/utils.tsx (formatSessionCompactDateLabel; adapted)

/** How long ago, compact (OpenChamber's row time): 5分钟, 3小时, 2天, 3周, 2个月, 1年. */
export function agoCompact(atMs: number, now = Date.now()): string {
	if (!atMs) return '';
	const diff = Math.max(0, now - atMs);
	const minute = 60_000;
	const hour = 60 * minute;
	const day = 24 * hour;
	const week = 7 * day;
	const month = 30 * day;
	const year = 365 * day;
	if (diff < hour) return t('{count}分钟', { count: Math.max(1, Math.floor(diff / minute)) });
	if (diff < day) return t('{count}小时', { count: Math.floor(diff / hour) });
	if (diff < week) return t('{count}天', { count: Math.floor(diff / day) });
	if (diff < 5 * week) return t('{count}周', { count: Math.floor(diff / week) });
	if (diff < year) return t('{count}个月', { count: Math.floor(diff / month) });
	return t('{count}年', { count: Math.floor(diff / year) });
}

// From OpenChamber: packages/ui/src/components/session/sessionActivityDurationFormat.ts (adapted)

/** How long a turn has run (or ran), compact: 12秒, 3分5秒, 1小时20分. */
export function durationCompact(durationMs: number): string {
	const total = Math.max(0, durationMs);
	const second = 1000;
	const minute = 60 * second;
	const hour = 60 * minute;
	if (total < minute) return t('{seconds}秒', { seconds: Math.floor(total / second) });
	if (total < hour) return t('{minutes}分{seconds}秒', { minutes: Math.floor(total / minute), seconds: Math.floor((total % minute) / second) });
	return t('{hours}小时{minutes}分', { hours: Math.floor(total / hour), minutes: Math.floor((total % hour) / minute) });
}
