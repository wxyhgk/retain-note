// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/memory/extraction/gating.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.
//
// Whether a turn just over is worth asking a model about at all (is there a lasting preference in what the author
// said?): pure, the caller keeps when it last asked and whether one is being asked, and passes them in, so the check
// and the claim that follows it are one step (no await between them).

/** Fewer characters than this (graphemes, so 中文 and emoji count as one each): too short to hold a rule. */
export const MIN_GRAPHEMES = 6;
/** The least time between two askings for one conversation. */
export const MIN_INTERVAL = 2 * 60_000;
/**
 * Words of small talk: greetings, thanks, a yes (i18n-ignore: matched in what the author says, in any language).
 * What is said is small talk when nothing much is left once they are taken off its start.
 */
const SMALL_TALK = [
	'你好', '您好', '哈喽', '嗨', '早上好', '早', '晚安', '再见', '拜拜', // i18n-ignore
	'谢谢你', '谢谢', '多谢', '感谢', '辛苦了', '辛苦', '麻烦了', // i18n-ignore
	'好的', '好啊', '好吧', '好', '行', '可以', '嗯嗯', '嗯', '收到', '明白了', '明白', '知道了', '懂了', '没问题', '对', '是的', '不错', '很好', '完美', '太棒了', '棒', // i18n-ignore
	'hello', 'hi', 'hey', 'thanks', 'thank you', 'thx', 'ok', 'okay', 'got it', 'great', 'nice', 'cool', 'yes', 'sure',
];
/** Longest first, so 谢谢你 is taken off whole, not as 谢谢 and a 你 left. */
const SMALL_TALK_LONGEST = [...SMALL_TALK].sort((a, b) => b.length - a.length);
/** What is between words and does not count: spaces, punctuation, symbols (emoji among them). */
const BETWEEN = /^[\s\p{P}\p{S}]+/u;

/** @typedef {'empty' | 'command' | 'too-short' | 'punctuation-only' | 'small-talk' | 'already-asked' | 'too-soon' | 'busy'} SkipReason */

let segmenter;

/** How many characters `text` has as a reader counts them (a 中文 character, an emoji with its modifiers: one each). */
export function graphemeLength(text) {
	try {
		segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
		let count = 0;
		for (const _ of segmenter.segment(text)) count += 1;
		return count;
	} catch {
		return Array.from(text).length;
	}
}

/** What is left of `text` once the small talk at its start is taken off (「好的，谢谢！以后都用中文」 → 「以后都用中文」). */
export function afterSmallTalk(text) {
	let rest = text.trim().toLocaleLowerCase();
	for (;;) {
		rest = rest.replace(BETWEEN, '');
		const word = SMALL_TALK_LONGEST.find((entry) => rest.startsWith(entry));
		if (!word) return rest;
		rest = rest.slice(word.length);
	}
}

/**
 * Why a turn is not asked about (null: it is). `said`, what the author said in it (their own words: not what they
 * quoted of the AI's, nor what they pasted); `key`, which thing said it is (the same one is asked about once);
 * `lastKey`, `lastAt`, the last asked about in this conversation and when; `busy`, one being asked now (anywhere).
 * @param {{ said: string, key?: string, lastKey?: string, lastAt?: number, busy?: boolean, now?: number, minInterval?: number }} input
 * @returns {SkipReason | null}
 */
export function skipReason({ said, key, lastKey, lastAt, busy = false, now = Date.now(), minInterval = MIN_INTERVAL }) {
	const text = String(said ?? '').trim();
	if (!text) return 'empty';
	// A slash command (/compact) is not something said to the AI.
	if (/^\/\S/u.test(text)) return 'command';
	if (key !== undefined && key === lastKey) return 'already-asked';
	if (graphemeLength(text) < MIN_GRAPHEMES) return 'too-short';
	if (!text.replace(/[\s\p{P}\p{S}]/gu, '')) return 'punctuation-only';
	// 「好的，谢谢！」 is small talk; 「好的，以后 Python 都用四格缩进」 is not: what is left after it counts.
	if (graphemeLength(afterSmallTalk(text)) < MIN_GRAPHEMES) return 'small-talk';
	if (lastAt !== undefined && now - lastAt < minInterval) return 'too-soon';
	if (busy) return 'busy';
	return null;
}
