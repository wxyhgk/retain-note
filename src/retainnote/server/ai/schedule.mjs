import { t } from '@blog/i18n/index.mjs';

/**
 * When a scheduled task (定时任务, automations.mjs) runs: its rule, and the time it runs next after a given time, on
 * this machine's clock (its time zone). The rule has the shape of ReinAgent's ScheduleRule (src/lib/automations/types.ts,
 * the page's copy in src/retainnote/ai/automations/schedule-rules.ts); the computing is the RetainNote's own.
 *
 * - `minute`: every `interval` minutes, counted from 0:00 each day (every 30: on the hour and at half past);
 * - `hourly`: every hour, at `minute`;
 * - `daily`: every day at `hour`:`minute`;
 * - `weekly`: on the `weekdays` (0 Sunday … 6 Saturday) at `hour`:`minute`;
 * - `monthly`: on the `monthDays` at `hour`:`minute`; a day a month has not (31 in April, 30 in February) is its last;
 * - `once`: once, at `at` (milliseconds), then never again (an AI's own timer, set_timer: timer-tools.mjs);
 * - `watch`: never by the clock: when a page it watches has changed and been left alone a while (watch_page:
 *   timer-tools.mjs; its next time set by Automations.noted).
 *
 * @typedef {{ unit: 'minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'once' | 'watch', interval: number, hour: number, minute: number, weekdays: number[] | null, monthDays: number[] | null, at?: number }} ScheduleRule
 */

export const UNITS = Object.freeze(['minute', 'hourly', 'daily', 'weekly', 'monthly', 'once', 'watch']);

const MINUTES_A_DAY = 24 * 60;

/** A whole number of `value` between `least` and `most`, or null. */
function whole(value, least, most) {
	const number = Number(value);
	return Number.isInteger(number) && number >= least && number <= most ? number : null;
}

/** The numbers of `values` between `least` and `most`, each once, in order; null when there are none. */
function some(values, least, most) {
	const kept = [...new Set((Array.isArray(values) ? values : []).map((value) => whole(value, least, most)).filter((value) => value !== null))].sort((a, b) => a - b);
	return kept.length ? kept : null;
}

/**
 * The rule asked for (from the page), as it is kept: only what its unit uses; refused (400) when it cannot be run.
 * @returns {ScheduleRule}
 */
export function ruleOf(asked) {
	const refuse = (message) => Object.assign(new Error(message), { statusCode: 400 });
	if (!asked || typeof asked !== 'object' || !UNITS.includes(asked.unit)) throw refuse(t('不认识这种时间安排'));
	const hour = whole(asked.hour ?? 0, 0, 23);
	const minute = whole(asked.minute ?? 0, 0, 59);
	if (hour === null || minute === null) throw refuse(t('时间要在 00:00 到 23:59 之间'));
	switch (asked.unit) {
		case 'watch':
			return { unit: 'watch', interval: 1, hour: 0, minute: 0, weekdays: null, monthDays: null };
		case 'once': {
			const at = Number(asked.at);
			if (!Number.isSafeInteger(at) || at <= 0) throw refuse(t('只运行一次的要说什么时候'));
			const when = new Date(at);
			return { unit: 'once', interval: 1, hour: when.getHours(), minute: when.getMinutes(), weekdays: null, monthDays: null, at };
		}
		case 'minute': {
			const interval = whole(asked.interval, 1, MINUTES_A_DAY);
			if (interval === null) throw refuse(t('每隔几分钟要在 1 到 1440 之间'));
			return { unit: 'minute', interval, hour: 0, minute: 0, weekdays: null, monthDays: null };
		}
		case 'hourly':
			return { unit: 'hourly', interval: 1, hour: 0, minute, weekdays: null, monthDays: null };
		case 'daily':
			return { unit: 'daily', interval: 1, hour, minute, weekdays: null, monthDays: null };
		case 'weekly': {
			const weekdays = some(asked.weekdays, 0, 6);
			if (!weekdays) throw refuse(t('每周要选至少一天'));
			return { unit: 'weekly', interval: 1, hour, minute, weekdays, monthDays: null };
		}
		default: {
			const monthDays = some(asked.monthDays, 1, 31);
			if (!monthDays) throw refuse(t('每月要选哪一天（1 到 31）'));
			return { unit: 'monthly', interval: 1, hour, minute, weekdays: null, monthDays };
		}
	}
}

/**
 * The first time after `after` (milliseconds, not it) that `rule` runs, in milliseconds. Days and months are counted
 * by this machine's calendar, so 08:00 stays 08:00 across a change of summer time. Once (`once`) and past, or not by the
 * clock (`watch`): null.
 * @param {ScheduleRule} rule
 * @param {number} after
 * @returns {number | null}
 */
export function nextRun(rule, after) {
	if (rule.unit === 'once') return rule.at > after ? rule.at : null;
	if (rule.unit === 'watch') return null;
	const from = new Date(after);
	const year = from.getFullYear();
	const month = from.getMonth();
	const date = from.getDate();
	/** The day `offset` days after `after`'s, at the rule's time. */
	const onDay = (offset) => new Date(year, month, date + offset, rule.hour, rule.minute).getTime();
	switch (rule.unit) {
		case 'minute': {
			// The next mark of the day's 0:00, `interval` minutes, `2 × interval`… after `after`; the next day's 0:00 past the last.
			const midnight = new Date(year, month, date).getTime();
			const passed = Math.floor((after - midnight) / 60_000);
			const next = (Math.floor(passed / rule.interval) + 1) * rule.interval;
			// 'passed' counts elapsed minutes. Constructing a wall time from that
			// number would apply the clock change twice on a 23- or 25-hour day.
			return Math.min(midnight + next * 60_000, new Date(year, month, date + 1).getTime());
		}
		case 'hourly': {
			const hour = from.getHours();
			const thisHour = new Date(year, month, date, hour, rule.minute).getTime();
			return thisHour > after ? thisHour : new Date(year, month, date, hour + 1, rule.minute).getTime();
		}
		case 'daily':
			return onDay(0) > after ? onDay(0) : onDay(1);
		case 'weekly':
			// Within the next eight days, one of them is one of its weekdays (today's, past its time, a week on).
			for (let offset = 0; offset <= 7; offset += 1) {
				const at = onDay(offset);
				if (at > after && rule.weekdays.includes(new Date(at).getDay())) return at;
			}
			break;
		case 'monthly':
			for (let offset = 0; offset <= 12; offset += 1) {
				const last = new Date(year, month + offset + 1, 0).getDate();
				const times = rule.monthDays.map((day) => new Date(year, month + offset, Math.min(day, last), rule.hour, rule.minute).getTime()).filter((at) => at > after);
				if (times.length) return Math.min(...times);
			}
			break;
	}
	throw new Error(t('算不出下一次什么时候运行'));
}

// Inspired by Kettu src/shared/schedule.ts nextRuns. Reuse the production calendar
// (including its end-of-month policy) on the machine that runs the task.
export function previewSchedule(input, now = Date.now()) {
	const rule = ruleOf(input);
	const runs = [];
	let cursor = now;
	for (let i = 0; i < 3; i++) {
		const time = nextRun(rule, cursor);
		if (time === null) break;
		if (!Number.isFinite(time) || time <= cursor || !Number.isFinite(new Date(time).getTime())) {
			throw Object.assign(new Error(t('算不出下一次什么时候运行')), { statusCode: 400 });
		}
		runs.push(time);
		cursor = time;
	}
	return { runs, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, now };
}
