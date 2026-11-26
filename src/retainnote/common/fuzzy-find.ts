/*
 * Finding a title by what is typed: its letters in order (`dn` → Daily notes), or its Chinese characters' pinyin, whole,
 * by initials or cut short at the end (`zhoubao`, `zb`, `zhoub` → 周报), each word anywhere (`hf tui` → HF 推导), a word
 * that is not in the title allowed in the pages it is under (`ke zb` → 周报 under 课题).
 *
 * Ported from ArcMD (https://github.com/Ciao1019/ArcMD): internal/pinyin/pinyin.go (ScoreToken) and
 * internal/fuzzy/fuzzy.go (Score, ScoreWithHint). Copyright (c) 2026 ArcMD contributors, MIT License (see
 * THIRD_PARTY_NOTICES.md). The readings of the characters come from pinyin-pro (its polyphones too), not ArcMD's table.
 */
import { pinyin } from 'pinyin-pro';

/** What can be matched in a text, worked out once per text (titles are matched at every key typed). */
type Target = {
	/** Its characters (code points), lower case. */
	chars: string[];
	/** Each character's readings, the one it has here first; null for none (not Chinese). */
	readings: Array<string[] | null>;
	/** Where a word starts: the first character, or one after a character that is no letter nor digit. */
	boundary: boolean[];
	hasHan: boolean;
	/** Its length as JavaScript counts (for marks). */
	offsets: number[];
};

const HAN = /[\p{Script=Han}〇]/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** Longest text matched (ArcMD's limit), longest word typed. */
const MOST_CHARS = 512;
const MOST_TYPED = 96;
const NEG = -1_000_000_000;
/** The walk's two rows of states, kept from one text to the next (one is matched at each key, thousands of them). */
let buffers = { dp0: new Int32Array(1024), dp1: new Int32Array(1024) };

const OPTIONS = { toneType: 'none', type: 'array', v: true } as const;
const charReadings = new Map<string, string[]>();
const targets = new Map<string, Target>();

/** Every reading of one character, `ü` as `v` and as `u` (`lv`, `lu`): `行` → hang, xing, heng. */
function readingsOf(char: string, here: string | undefined): string[] {
	let all = charReadings.get(char);
	if (!all) {
		all = (pinyin(char, { ...OPTIONS, multiple: true }) as string[]).map((reading) => reading.toLowerCase()).filter((reading) => /^[a-z]+$/u.test(reading));
		charReadings.set(char, all);
	}
	const ordered = here && /^[a-z]+$/u.test(here) ? [here, ...all] : all;
	const out: string[] = [];
	for (const reading of ordered) {
		for (const each of reading.includes('v') ? [reading, reading.replaceAll('v', 'u')] : [reading]) if (!out.includes(each)) out.push(each);
	}
	return out;
}

function targetOf(text: string): Target {
	const known = targets.get(text);
	if (known) return known;
	const original = Array.from(text).slice(0, MOST_CHARS);
	const chars = original.map((char) => char.toLowerCase());
	const hasHan = original.some((char) => HAN.test(char));
	let here: string[] = [];
	if (hasHan) {
		// The reading each has in this text (重要 zhong, 重复 chong), as pinyin-pro reads the whole of it.
		const read = (pinyin(original.join(''), OPTIONS) as string[]).map((reading) => reading.toLowerCase());
		here = read.length === original.length ? read : original.map((char) => (pinyin(char, OPTIONS) as string[])[0] ?? '');
	}
	const offsets: number[] = [];
	let offset = 0;
	for (const char of original) {
		offsets.push(offset);
		offset += char.length;
	}
	offsets.push(offset);
	const target: Target = {
		chars,
		readings: original.map((char, at) => (hasHan && HAN.test(char) ? readingsOf(char, here[at]) : null)),
		boundary: original.map((_, at) => at === 0 || !LETTER_OR_DIGIT.test(original[at - 1]!)),
		hasHan,
		offsets,
	};
	// Titles and paths: some thousands. Forgotten all at once past that, as a cache, not a leak.
	if (targets.size > 20_000) targets.clear();
	targets.set(text, target);
	return target;
}

const isLetter = (char: string | undefined) => char !== undefined && char >= 'a' && char <= 'z';

/**
 * How well one typed word (lower case, no spaces) matches `text` by its characters and their pinyin: a two-state walk
 * over the text (the character before matched or not). A literal character 14 (+6 following the one before), a whole
 * syllable 12, a syllable cut short at the very end of the word 8 + its length, an initial 4, zh/ch/sh 6; a word's start
 * 8 (the text's first) or 5; a character's other readings 1 less. null when it does not match. With `trace`, which
 * characters were matched too.
 */
function pinyinWalk(word: string, text: string, trace = false): { score: number; at: number[] } | null {
	const typed = Array.from(word);
	const wanted = typed.length;
	if (!wanted) return { score: 0, at: [] };
	if (wanted > MOST_TYPED) return null;
	const target = targetOf(text);
	const length = target.chars.length;
	if (!length) return null;
	const rest = typed.map((_, at) => typed.slice(at).join(''));
	const stride = wanted + 1;
	const size = (length + 1) * stride;
	if (buffers.dp0.length < size) buffers = { dp0: new Int32Array(size * 2), dp1: new Int32Array(size * 2) };
	const { dp0, dp1 } = buffers;
	dp0.fill(NEG, 0, size);
	dp1.fill(NEG, 0, size);
	// Where each state came from (flat index × 2 + which of the two), only when traced.
	const from0 = trace ? new Int32Array(size).fill(-1) : null;
	const from1 = trace ? new Int32Array(size).fill(-1) : null;
	dp0[0] = 0;
	let s0 = NEG;
	let s1 = NEG;
	let came0 = 0;
	let came1 = 0;
	/** To `into` matching one more: from the state before, the character before it matched (`with1`) or not. */
	const pick = (with0: number, with1: number, into: number) => {
		const a = s0 > NEG / 2 ? s0 + with0 : NEG;
		const b = s1 > NEG / 2 ? s1 + with1 : NEG;
		const value = Math.max(a, b);
		if (value > dp1[into]!) {
			dp1[into] = value;
			if (from1) from1[into] = b > a ? came1 : came0;
		}
	};
	for (let ti = 0; ti < length; ti += 1) {
		const char = target.chars[ti]!;
		const readings = target.readings[ti];
		const bonus = ti === 0 ? 8 : target.boundary[ti] ? 5 : 0;
		const here = ti * stride;
		const next = (ti + 1) * stride;
		for (let qi = 0; qi <= wanted; qi += 1) {
			s0 = dp0[here + qi]!;
			s1 = dp1[here + qi]!;
			const best = Math.max(s0, s1);
			if (best <= NEG / 2) continue;
			came0 = (here + qi) * 2;
			came1 = came0 + 1;
			// The character passed over.
			if (best > dp0[next + qi]!) {
				dp0[next + qi] = best;
				if (from0) from0[next + qi] = s1 > s0 ? came1 : came0;
			}
			if (qi === wanted) continue;
			// The character itself.
			if (char === typed[qi]) pick(14 + bonus, 20 + bonus, next + qi + 1);
			if (!readings || !isLetter(typed[qi])) continue;
			const left = wanted - qi;
			for (let index = 0; index < readings.length; index += 1) {
				const reading = readings[index]!;
				const penalty = index > 0 ? 1 : 0;
				// A whole syllable.
				if (rest[qi]!.startsWith(reading)) pick(12 + bonus - penalty, 18 + bonus - penalty, next + qi + reading.length);
				// The start of one, at the very end of what was typed: zhoub → 周报.
				if (left >= 2 && left < reading.length && reading.startsWith(rest[qi]!)) pick(8 + left + bonus - penalty, 14 + left + bonus - penalty, next + wanted);
				// Its initial.
				if (typed[qi] === reading[0]) pick(4 + bonus - penalty, 8 + bonus - penalty, next + qi + 1);
				// zh, ch, sh, with more typed after them.
				if (left > 2 && reading[1] === 'h' && (reading[0] === 'z' || reading[0] === 'c' || reading[0] === 's') && typed[qi] === reading[0] && typed[qi + 1] === 'h') pick(6 + bonus - penalty, 10 + bonus - penalty, next + qi + 2);
			}
		}
	}
	const end = length * stride + wanted;
	const best = Math.max(dp0[end]!, dp1[end]!);
	if (best <= NEG / 2) return null;
	const at: number[] = [];
	if (from0 && from1) {
		for (let state = dp1[end]! >= dp0[end]! ? end * 2 + 1 : end * 2; state >= 0 && state >> 1 !== 0; ) {
			const flat = state >> 1;
			if (state & 1) at.push(Math.floor(flat / stride) - 1);
			state = state & 1 ? from1[flat]! : from0[flat]!;
		}
		at.reverse();
	}
	return { score: best * 100 - text.length, at };
}

/** The word's characters in `text` in order, not necessarily together, as typed (no pinyin); null when they are not. */
function literal(word: string, text: string): number | null {
	if (!word) return 0;
	const typed = Array.from(word);
	const { chars } = targetOf(text);
	let score = 0;
	let run = 0;
	let qi = 0;
	for (let at = 0; at < chars.length && qi < typed.length; at += 1) {
		if (chars[at] === typed[qi]) {
			qi += 1;
			run += 1;
			score += 1 + run * 2;
			if (at === 0) score += 8;
			else if (!LETTER_OR_DIGIT.test(chars[at - 1]!)) score += 5;
		} else run = 0;
	}
	if (qi < typed.length) return null;
	// The shorter of two texts matched alike first.
	return score * 100 - text.length;
}

/** One word typed against `text`: by its letters, or (a text with Chinese) by pinyin; the letters as typed win a tie. */
function scoreWord(word: string, text: string): number | null {
	const byLetters = literal(word, text);
	if (!targetOf(text).hasHan) return byLetters;
	const byPinyin = pinyinWalk(word, text)?.score ?? null;
	if (byLetters === null) return byPinyin;
	const boosted = byLetters + 1000;
	return byPinyin === null || boosted >= byPinyin ? boosted : byPinyin;
}

const wordsOf = (query: string) => query.trim().toLowerCase().split(/\s+/u).filter(Boolean);

/**
 * How well `query` matches `text`, higher better; null when it does not. Words apart by spaces must each match
 * (anywhere); all of them in the order typed is worth more.
 */
export function fuzzyScore(query: string, text: string): number | null {
	const words = wordsOf(query);
	if (!words.length) return 0;
	if (words.length === 1) return scoreWord(words[0]!, text);
	let total = 0;
	for (const word of words) {
		const score = scoreWord(word, text);
		if (score === null) return null;
		total += score;
	}
	const whole = scoreWord(words.join(' '), text);
	if (whole !== null) total += 500 + Math.trunc(whole / 4);
	return total;
}

/** Added to a match by the title alone, so that it ranks before any needing the hint. */
const BY_TITLE = 5000;

/**
 * `query` against a title, or with words of it in `hint` (where the page is: the titles of those it is under). The
 * title's matches come first. `hint` may be given as a function, asked only when the title alone does not match.
 */
export function fuzzyScoreWithHint(query: string, title: string, hint: string | (() => string)): number | null {
	const words = wordsOf(query);
	if (!words.length) return 0;
	const byTitle = fuzzyScore(query, title);
	if (byTitle !== null) return byTitle + BY_TITLE;
	const where = typeof hint === 'function' ? hint() : hint;
	if (!where.trim()) return null;
	let total = 0;
	for (const word of words) {
		const inTitle = scoreWord(word, title);
		if (inTitle !== null) {
			total += inTitle + 300;
			continue;
		}
		const inHint = scoreWord(word, where);
		if (inHint === null) return null;
		total += Math.trunc(inHint / 2);
	}
	return total;
}

/**
 * `items` that match `query`, best first (ties as they were); all of them, as they are, for nothing typed. `title`
 * gives what is matched, `hint` where it is (optional), `also` something else it is found by as typed (a folder name).
 */
export function fuzzyFilter<T>(items: readonly T[], query: string, { title, hint, also }: { title: (item: T) => string; hint?: (item: T) => string; also?: (item: T) => string }): T[] {
	if (!wordsOf(query).length) return [...items];
	const needle = query.trim().toLowerCase();
	const scored: Array<{ item: T; score: number; at: number }> = [];
	items.forEach((item, at) => {
		let score = hint ? fuzzyScoreWithHint(query, title(item), () => hint(item)) : fuzzyScore(query, title(item));
		// Found only by its other name, typed as it is: after every match of the title.
		if (score === null && also && also(item).toLowerCase().includes(needle)) score = -1;
		if (score !== null) scored.push({ item, score, at });
	});
	return scored.sort((a, b) => b.score - a.score || a.at - b.at).map(({ item }) => item);
}

/**
 * Where `query` is in `title`, to mark: [start, end) ranges as JavaScript counts. Each word where it is as typed, or
 * else the characters its letters or pinyin matched.
 */
export function fuzzyMarks(query: string, title: string): Array<[number, number]> {
	const lower = title.toLowerCase();
	const chars = new Set<number>();
	const ranges: Array<[number, number]> = [];
	for (const word of wordsOf(query)) {
		// Lower case kept the length (it does but for a few letters): marked where the word is.
		const found = lower.length === title.length ? lower.indexOf(word) : -1;
		if (found >= 0) {
			ranges.push([found, found + word.length]);
			continue;
		}
		const walk = pinyinWalk(word, title, true);
		const { offsets } = targetOf(title);
		for (const at of walk?.at ?? []) if (at >= 0 && at < offsets.length - 1) chars.add(at);
		for (const at of chars) ranges.push([offsets[at]!, offsets[at + 1]!]);
		chars.clear();
	}
	ranges.sort((a, b) => a[0] - b[0]);
	const merged: Array<[number, number]> = [];
	for (const range of ranges) {
		const last = merged.at(-1);
		if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
		else merged.push([...range]);
	}
	return merged;
}

/** Works out ahead what matching `texts` needs (their pinyin), so the first key typed does not wait for it. */
export function prepareFuzzy(texts: Iterable<string>): void {
	for (const text of texts) targetOf(text);
}
