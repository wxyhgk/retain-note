/**
 * How a turn's time and what it used are written (TurnChrome.tsx). Ported from DeepSeek Harness (MIT, Copyright (c)
 * 2026 DeepSeek; THIRD_PARTY_NOTICES.md): `formatRunDuration` and `formatTokensPerSecond` of
 * packages/client/ui-chat/src/client/chat/message-chrome.ts, `formatTokens` and `formatCacheHitPercent` of
 * token-format.ts; Chinese units, no locale seat.
 */
import { t } from '@blog/i18n/index.mjs';
import type { TurnRecord, TurnUsage } from '@blog/agent-protocol/conversation.ts';

/**
 * How long a turn has worked (ms): what it worked before it was last gone on with (重试, 继续, RetainNote restarted),
 * and since, up to its end (or `now`, going on).
 */
export const turnWorked = (turn: TurnRecord, now: number): number => Math.max(0, turn.worked ?? 0) + Math.max(0, (turn.endedAt ?? now) - turn.startedAt);

/** A number or a unit of a time written (the numbers in the code font, of even width). */
export type DurationPart = { text: string; numeric: boolean };

/** How long, in its parts: 3秒, 1分3秒, 2小时0分5秒; no leading zeros; under a second, 0秒. */
export function durationParts(ms: number): DurationPart[] {
	const total = Math.max(0, Math.floor(ms / 1000));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor(total / 60) % 60;
	const seconds = total % 60;
	const parts: DurationPart[] = [];
	if (hours > 0) parts.push({ text: String(hours), numeric: true }, { text: t('小时'), numeric: false });
	if (total >= 60) parts.push({ text: String(minutes), numeric: true }, { text: t('分'), numeric: false });
	parts.push({ text: String(seconds), numeric: true }, { text: t('秒'), numeric: false });
	return parts;
}

export const durationText = (ms: number): string => durationParts(ms).map((part) => part.text).join('');

/** Tokens, short: 517, 12.3K, 517K, 1.2M. */
export function shortTokens(value: number): string {
	const scaled = (candidate: number) => (candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10));
	if (value < 1_000) return String(Math.round(value));
	if (value < 1_000_000) return `${scaled(value / 1_000)}K`;
	return `${scaled(value / 1_000_000)}M`;
}

/** Tokens, whole, grouped by thousands: 12,345. */
export const wholeTokens = (value: number): string => String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/gu, ',');

/** Tokens a second: whole from ten up, one decimal below. */
export function perSecond(rate: number): string {
	const clamped = Math.max(0, rate);
	return clamped >= 10 ? String(Math.round(clamped)) : String(Math.round(clamped * 10) / 10);
}

/** Round a cache-read ratio to exact percentage units, with positive ties rounded up. */
function roundedPercentUnits(cacheReadTokens: number, denominator: number, decimalPlaces: 0 | 1): number {
	const unitsPerPercent = decimalPlaces === 0 ? 1 : 10;
	const scale = unitsPerPercent * 100;
	const doubledScale = scale * 2;
	const denominatorQuotient = Math.floor(denominator / doubledScale);
	const denominatorRemainder = denominator % doubledScale;
	let lower = 0;
	let upper = scale;
	while (lower < upper) {
		const candidate = Math.floor((lower + upper + 1) / 2);
		const factor = candidate * 2 - 1;
		const threshold = factor * denominatorQuotient + Math.ceil((factor * denominatorRemainder) / doubledScale);
		if (cacheReadTokens >= threshold) lower = candidate;
		else upper = candidate - 1;
	}
	return lower;
}

function displayPercentUnits(units: number, decimalPlaces: 0 | 1): string {
	if (decimalPlaces === 0) return String(units);
	const whole = Math.floor(units / 10);
	const tenths = units % 10;
	return tenths === 0 ? String(whole) : `${whole}.${tenths}`;
}

/**
 * How much of what it was given came from the cache, as a percentage: a partial hit never rounded to 100 (99.9…, as
 * many places as it takes). Null when it was given nothing.
 */
export function cacheHitPercent(cacheReadTokens: number, promptTokens: number, decimalPlaces: 0 | 1 = 1): string | null {
	if (promptTokens <= 0) return null;
	const missedInputTokens = promptTokens - cacheReadTokens;
	if (missedInputTokens <= 0) return '100';
	const roundedUnits = roundedPercentUnits(cacheReadTokens, promptTokens, decimalPlaces);
	const fullHitUnits = decimalPlaces === 0 ? 100 : 1_000;
	if (roundedUnits < fullHitUnits) return displayPercentUnits(roundedUnits, decimalPlaces);
	let distinguishingPlaces = 1;
	let scaledDoubleGap = missedInputTokens * 200;
	const denominatorTens = Math.floor(promptTokens / 10);
	while (scaledDoubleGap <= denominatorTens) {
		scaledDoubleGap *= 10;
		distinguishingPlaces += 1;
	}
	const denominatorOnes = promptTokens % 10;
	let roundedLoss = 5;
	for (let loss = 1; loss < 5; loss += 1) {
		const factor = loss * 2 + 1;
		const threshold = factor * denominatorTens + Math.floor((factor * denominatorOnes) / 10);
		if (scaledDoubleGap <= threshold) {
			roundedLoss = loss;
			break;
		}
	}
	return `99.${'9'.repeat(distinguishingPlaces - 1)}${10 - roundedLoss}`;
}

/** What it was given in all (those not from the cache, read from it, written to it), and all it used. */
export const promptTokens = (usage: TurnUsage): number => usage.input + usage.cacheRead + usage.cacheWrite;

// Inspired by Kettu src/shared/prompt-cache.ts. Compare adjacent successful
// turns, not provider-specific expiry estimates. A big paste alone can lower
// the percentage while the same prefix is still being read from the cache.
export function cacheDropFrom(before: TurnRecord | null, current: TurnRecord): string | null {
	const a = before?.usage;
	const b = current.usage;
	if (before?.ended !== 'done' || current.ended !== 'done' || !a?.tokens || !b?.tokens || !a.cacheReported || !b.cacheReported) return null;
	if (before.agent?.id !== current.agent?.id || (a.model ?? before.model?.value) !== (b.model ?? current.model?.value)) return null;
	const prev = promptTokens(a);
	const now = promptTokens(b);
	if (Math.min(prev, now) < 20_000 || b.cacheRead >= a.cacheRead) return null;
	const baseline = a.cacheRead / prev;
	const drop = baseline - b.cacheRead / now;
	if (baseline < 0.5 || drop < 0.25 || Math.round(drop * now) < 10_000) return null;
	return cacheHitPercent(a.cacheRead, prev);
}
export const allTokens = (usage: TurnUsage): number => promptTokens(usage) + usage.output;

/** What it cost: ¥0.12 or $0.0042 (a small amount with the places it takes to say something). */
export function costText(cost: { amount: number; currency: string }): string {
	const sign = cost.currency === 'CNY' ? '¥' : cost.currency === 'USD' ? '$' : `${cost.currency} `;
	const places = cost.amount >= 1 ? 2 : cost.amount >= 0.01 ? 3 : 4;
	return `${sign}${cost.amount.toFixed(places)}`;
}
