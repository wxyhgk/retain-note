import { locale, t } from '@blog/i18n/index.mjs';

const DAY = 24 * 60 * 60_000;

/** Midnight (this machine's) at the start of the day `back` days before `now`'s. */
export function dayStart(now = Date.now(), back = 0): number {
	const day = new Date(now);
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() - back).getTime();
}

/** The heading a time is listed under, as Notion's search has them: 今天, 昨天, 过去 7 天, 过去 30 天, 更早. */
export function dayGroup(time: number, now = Date.now()): string {
	if (time >= dayStart(now)) return t('今天');
	if (time >= dayStart(now, 1)) return t('昨天');
	if (time >= dayStart(now, 7)) return t('过去 7 天');
	return time >= dayStart(now, 30) ? t('过去 30 天') : t('更早');
}

/** A day in a few letters, at a line's end: 今天, 昨天, 12月18日, with its year when it is another. */
export function shortDay(time: number, now = Date.now()): string {
	if (time >= dayStart(now) && time < dayStart(now) + DAY) return t('今天');
	if (time >= dayStart(now, 1) && time < dayStart(now)) return t('昨天');
	const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
	return new Date(time).toLocaleDateString(locale(), { ...(sameYear ? {} : { year: 'numeric' }), month: 'short', day: 'numeric' });
}
