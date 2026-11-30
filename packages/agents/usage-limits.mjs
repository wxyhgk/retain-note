/**
 * An agent stopped by its account's usage limit (Claude's 5-hour or weekly window, Codex's plan, a service's quota):
 * told apart from other failures by its words, and when it resets read from them where they say it. The AI panel
 * then says so (额度用完了 · 14:00 恢复) and, unless the author says not, goes on at that time (AgentSessions).
 *
 * The words matched, how Codex's reset is read, and when a stopped turn is gone on with (`dueToGoOn`) are after
 * t3code's (MIT, Copyright (c) 2026 T3 Tools Inc.; THIRD_PARTY_NOTICES.md): packages/client-runtime/src/state/
 * threadExecution.ts (Claude Code's limit lines), apps/server/src/provider/codexUsageLimits.ts (`codexMessageResetAt`),
 * ClaudeAdapterV2.ts (a gateway's `reset after 1h2m`), packages/provider-muse/src/server/usageLimits.ts (a 429 of a
 * quota) and apps/server/src/orchestration-v2/UsageLimitRecoveryWorker.ts (`limitRecoveryCommand`).
 */

/** A reset more than this long ago is not gone on with any more (the author has had all day to). */
export const OVERDUE_MAX = 24 * 60 * 60_000;

/** Claude Code's own lines: "You've hit your 5-hour limit · resets 7:10am (Asia/Shanghai)", "Claude AI usage limit reached|1735689600". */
const CLAUDE_LIMIT = /You[’']ve hit your (?:(?:5-hour|session|weekly|usage|opus|sonnet) )?limit|You[’']re out of extra usage|Claude AI usage limit reached/iu;
const CLAUDE_EPOCH = /Claude AI usage limit reached\|(\d{10})\b/u;
const CLAUDE_RESET = /\bresets\s+(?:([A-Z][a-z]{2})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:at\s+)?)?(\d{1,2})(?::([0-5]\d))?\s?(am|pm)(?:\s+\(([A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*)\))?/iu;
/** Codex's: "You've hit your usage limit. … try again at 3:37 PM." / "… try again at Nov 11th, 2026 3:37 PM." */
const CODEX_LIMIT = /usage limit|You[’']ve hit your limit|usage_limit_reached/iu;
const CODEX_AT = /try again at (?:([A-Z][a-z]{2}) (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) )?(\d{1,2}):(\d{2})\s?([AP]M)/iu;
/** "try again in 2 hours 13 minutes", "try again in 1 day 3 hours". */
const TRY_IN = /try again in\s+(?:(\d+)\s*days?)?[\s,]*(?:(\d+)\s*hours?)?[\s,]*(?:(\d+)\s*min(?:ute)?s?)?[\s,]*(?:(\d+)\s*sec(?:ond)?s?)?/iu;
/** A gateway's 429: "(reset after 1h2m3s)". */
const RESET_AFTER = /reset after\s+(?:(\d+)h\s?)?(?:(\d+)m\s?)?(?:(\d+)s)?/iu;
/** A service's quota spent, said with a 429 (not a passing rate limit: pi tries those again by itself). */
const QUOTA_429 = /\b429\b/u;
// 「limit reached」 not after 「rate」: DeepSeek's passing rate limit is 「429 Rate Limit Reached」, tried again in seconds.
const QUOTA_WORDS = /quota|usage limit|(?<!rate[ _-]?)limit[ _]reached|额度|用量上限/iu; // i18n-ignore: a service's words
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Whether `text` (an error's words, or all an answer said) is an agent stopped by its usage limit, and when that
 * resets (ms; null: it does not say). Null: it is not one.
 * @param {string} text
 * @param {{ now?: number, timeZone?: string }} [at] when it was said, and the zone a time with no zone is read in (this machine's)
 * @returns {{ resetAt: number | null } | null}
 */
export function usageLimitOf(text, { now = Date.now(), timeZone } = {}) {
	const words = String(text ?? '');
	if (!words.trim()) return null;
	// Claude Code's and Codex's words are alike ("You've hit your usage limit"): the reset read as either says it.
	if (CLAUDE_LIMIT.test(words) || CODEX_LIMIT.test(words)) return { resetAt: claudeReset(words, now, timeZone) ?? codexReset(words, now, timeZone) ?? inReset(words, now) };
	if (QUOTA_429.test(words) && QUOTA_WORDS.test(words)) return { resetAt: inReset(words, now) };
	return null;
}

/** Claude's reset: its epoch (old CLI), or its clock time (and day), in the zone it names or this machine's. */
function claudeReset(words, now, timeZone) {
	const epoch = CLAUDE_EPOCH.exec(words);
	if (epoch) return Number(epoch[1]) * 1000;
	const match = CLAUDE_RESET.exec(words);
	if (!match) return null;
	const [, month, day, hour, minute = '0', meridiem, zone] = match;
	const hours = (Number(hour) % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
	const tz = zone || timeZone;
	const today = partsIn(now, tz);
	if (month) {
		const monthIndex = MONTHS.indexOf(month.toLowerCase());
		if (monthIndex < 0) return null;
		let at = wallTime({ year: today.year, month: monthIndex + 1, day: Number(day), hour: hours, minute: Number(minute) }, tz);
		// Said in December of January's reset: next year's.
		if (at < now - 24 * 60 * 60_000) at = wallTime({ year: today.year + 1, month: monthIndex + 1, day: Number(day), hour: hours, minute: Number(minute) }, tz);
		return at;
	}
	// A time alone: the next one, today's or tomorrow's.
	const at = wallTime({ year: today.year, month: today.month, day: today.day, hour: hours, minute: Number(minute) }, tz);
	return at > now ? at : wallTime({ year: today.year, month: today.month, day: today.day + 1, hour: hours, minute: Number(minute) }, tz);
}

/**
 * Codex's reset, in its own local time: "try again at 3:37 PM." for today, else with its day. It drops the seconds, so
 * the minute after is the first past the reset; one not after `now` is not one.
 */
function codexReset(words, now, timeZone) {
	const match = CODEX_AT.exec(words);
	if (!match) return null;
	const [, month, day, year, hour, minute, meridiem] = match;
	const hours = (Number(hour) % 12) + (meridiem.toUpperCase() === 'PM' ? 12 : 0);
	const today = partsIn(now, timeZone);
	let parts = { year: today.year, month: today.month, day: today.day, hour: hours, minute: Number(minute) };
	if (month) {
		const monthIndex = MONTHS.indexOf(month.toLowerCase());
		if (monthIndex < 0) return null;
		parts = { year: Number(year), month: monthIndex + 1, day: Number(day), hour: hours, minute: Number(minute) };
	}
	const at = wallTime(parts, timeZone) + 60_000;
	return at > now ? at : null;
}

/** "try again in 2 hours 13 minutes", "reset after 1h2m3s": from `now`. */
function inReset(words, now) {
	const after = RESET_AFTER.exec(words);
	if (after && (after[1] || after[2] || after[3])) return now + ((Number(after[1] ?? 0) * 60 + Number(after[2] ?? 0)) * 60 + Number(after[3] ?? 0)) * 1000;
	const tryIn = TRY_IN.exec(words);
	if (tryIn && (tryIn[1] || tryIn[2] || tryIn[3] || tryIn[4])) return now + (((Number(tryIn[1] ?? 0) * 24 + Number(tryIn[2] ?? 0)) * 60 + Number(tryIn[3] ?? 0)) * 60 + Number(tryIn[4] ?? 0)) * 1000;
	return null;
}

/**
 * Whether a turn stopped by its usage limit is to be gone on with now: its reset known and past (not more than
 * OVERDUE_MAX ago), going on on (`auto`), not gone on with already, and nothing said in the conversation since
 * (`last`: whether the stop is still its last item).
 * @param {{ resetAt: number | null, auto?: boolean, resumed?: boolean } | null | undefined} limit
 * @param {{ now: number, last: boolean }} where
 * @returns {'now' | 'later' | 'never'}
 */
export function dueToGoOn(limit, { now, last }) {
	if (!limit || !last || limit.resumed || limit.auto === false || !Number.isFinite(limit.resetAt)) return 'never';
	if (now - limit.resetAt > OVERDUE_MAX) return 'never';
	return limit.resetAt <= now ? 'now' : 'later';
}

/** `ms` as the year, month, day of it in `timeZone` (this machine's when none, or one not known). */
function partsIn(ms, timeZone) {
	const parts = formatParts(ms, timeZone);
	return { year: parts.year, month: parts.month, day: parts.day };
}

/**
 * The moment a clock in `timeZone` (this machine's when none) shows `parts`; a day past the month's end is the next
 * month's. Its offset found twice over, so a time near a change of summer time comes out right on either side.
 */
function wallTime({ year, month, day, hour, minute }, timeZone) {
	const asUtc = Date.UTC(year, month - 1, day, hour, minute);
	const offset = (ms) => {
		const parts = formatParts(ms, timeZone);
		return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(ms / 1000) * 1000;
	};
	const first = asUtc - offset(asUtc);
	return asUtc - offset(first);
}

function formatParts(ms, timeZone) {
	let format;
	try {
		format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
	} catch {
		format = new Intl.DateTimeFormat('en-US', { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
	}
	const parts = Object.fromEntries(format.formatToParts(new Date(ms)).filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
	return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}
