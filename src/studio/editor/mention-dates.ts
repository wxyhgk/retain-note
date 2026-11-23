// Behaviour after ArcMD (https://github.com/Ciao1019/ArcMD), internal/editor/complete.go, MIT License.

import { t } from '@blog/i18n/index.mjs';

/** A date `@` offers: its name (今天), the day it is (`2026-11-22`, what goes in). */
export type MentionDate = { label: string; date: string };

/** The day `days` after `now`, as written in a note: `2026-11-22` (this computer's own day, not UTC's). */
export function dayOf(now: Date, days: number): string {
	const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/**
 * The dates `@` offers for what is typed after it (QuickFindDialog's 插入): 今天, 明天, 昨天, found by their name, its
 * pinyin or pinyin initials (`jt`, `mingtian`) or English (`today`). Only once something is typed that means one (a
 * Chinese character, or two letters at least), so they never crowd out the article's files and pages.
 */
export function mentionDates(now: Date, typed: string): MentionDate[] {
	const wanted = typed.trim().toLowerCase();
	if (!wanted || (wanted.length < 2 && !/\p{Script=Han}/u.test(wanted))) return [];
	const days: Array<{ label: string; keys: string[]; days: number }> = [
		{ label: t('今天'), keys: ['today', 'jt', 'jintian'], days: 0 },
		{ label: t('明天'), keys: ['tomorrow', 'mt', 'mingtian'], days: 1 },
		{ label: t('昨天'), keys: ['yesterday', 'zt', 'zuotian'], days: -1 },
	];
	return days.filter((day) => day.label.startsWith(wanted) || day.keys.some((key) => key.startsWith(wanted))).map((day) => ({ label: day.label, date: dayOf(now, day.days) }));
}
