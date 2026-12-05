// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/automations/types.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.
//
// A scheduled task's rule (定时任务) as the page edits and shows it: the presets offered (每小时, 每天, 工作日, 每周, 每月)
// and the rule said in words. The server keeps and checks the same shape (server/ai/schedule.mjs), and counts when it
// runs next. Changed from ReinAgent's: the words go through t(); `interval` is only every N minutes'; a day of the
// month a month has not is its last.
import { t } from '@blog/i18n/index.mjs';

/**
 * `once`: an AI's own timer (set_timer), run once at `at`; `watch`: an AI's watch of a page (watch_page), run when it
 * has changed. Neither offered in the form.
 */
export type ScheduleUnit = 'minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'once' | 'watch';

export interface ScheduleRule {
	unit: ScheduleUnit;
	/** Every so many minutes (`minute` only). */
	interval: number;
	hour: number;
	minute: number;
	/** 0 Sunday … 6 Saturday (`weekly`). */
	weekdays?: number[] | null;
	/** 1–31 (`monthly`). */
	monthDays?: number[] | null;
	/** When it runs, in milliseconds (`once`). */
	at?: number;
}

export type FrequencyPreset = 'minutes' | 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export const PRESETS: FrequencyPreset[] = ['minutes', 'hourly', 'daily', 'weekdays', 'weekly', 'monthly'];

/** A preset's name, as the choice shows it. */
export function presetName(preset: FrequencyPreset): string {
	switch (preset) {
		case 'minutes':
			return t('每隔几分钟');
		case 'hourly':
			return t('每小时');
		case 'daily':
			return t('每天');
		case 'weekdays':
			return t('工作日');
		case 'weekly':
			return t('每周');
		case 'monthly':
			return t('每月');
	}
}

/** The preset a rule is (每周 with Monday to Friday is 工作日). */
export function inferPreset(rule: ScheduleRule): FrequencyPreset {
	if (rule.unit === 'minute') return 'minutes';
	if (rule.unit === 'once' || rule.unit === 'watch') return 'daily';
	if (rule.unit === 'weekly') {
		const days = [...(rule.weekdays ?? [])].sort((a, b) => a - b);
		return days.join(',') === '1,2,3,4,5' ? 'weekdays' : 'weekly';
	}
	return rule.unit;
}

/** A preset applied to the rule: its time kept, to be changed from there. */
export function applyPreset(preset: FrequencyPreset, rule: ScheduleRule): ScheduleRule {
	switch (preset) {
		case 'minutes':
			return { ...rule, unit: 'minute', interval: rule.unit === 'minute' ? rule.interval : 30, weekdays: null, monthDays: null };
		case 'hourly':
			return { ...rule, unit: 'hourly', interval: 1, weekdays: null, monthDays: null };
		case 'daily':
			return { ...rule, unit: 'daily', interval: 1, weekdays: null, monthDays: null };
		case 'weekdays':
			return { ...rule, unit: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5], monthDays: null };
		case 'weekly':
			return { ...rule, unit: 'weekly', interval: 1, weekdays: rule.weekdays?.length && inferPreset(rule) === 'weekly' ? rule.weekdays : [1], monthDays: null };
		case 'monthly':
			return { ...rule, unit: 'monthly', interval: 1, weekdays: null, monthDays: rule.monthDays?.length ? rule.monthDays : [1] };
	}
}

/** The names of the days of the week, Sunday first (as `weekdays` counts them). */
export function weekdayNames(): string[] {
	return [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')];
}

const clock = (rule: ScheduleRule) => `${String(rule.hour).padStart(2, '0')}:${String(rule.minute).padStart(2, '0')}`;

/** The rule in words, for the list and as it is edited: 每天 08:00, 每周一、三 09:30… */
export function describeRule(rule: ScheduleRule): string {
	switch (rule.unit) {
		case 'watch':
			return t('页面有改动时');
		case 'once': {
			const at = new Date(rule.at ?? 0);
			const two = (value: number) => String(value).padStart(2, '0');
			return t('一次：{date} {time}', { date: `${at.getMonth() + 1}-${at.getDate()}`, time: `${two(at.getHours())}:${two(at.getMinutes())}` });
		}
		case 'minute':
			return t('每 {count} 分钟', { count: rule.interval });
		case 'hourly':
			return t('每小时的第 {minute} 分', { minute: rule.minute });
		case 'daily':
			return t('每天 {time}', { time: clock(rule) });
		case 'weekly': {
			if (inferPreset(rule) === 'weekdays') return t('工作日 {time}', { time: clock(rule) });
			const names = weekdayNames();
			// Monday first, as the week is read here.
			const days = [...(rule.weekdays ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((day) => names[day] ?? '?');
			return t('每周{days} {time}', { days: days.join(t('、')), time: clock(rule) });
		}
		case 'monthly': {
			const days = (rule.monthDays ?? []).map((day) => t('{day} 日', { day }));
			return t('每月 {days} {time}', { days: days.join(t('、')), time: clock(rule) });
		}
	}
}
