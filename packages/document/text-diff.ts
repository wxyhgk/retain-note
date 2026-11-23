/*
 * Differences between two texts: by lines, and within a changed line by the characters as they are seen (grapheme
 * clusters: a Chinese character, an emoji with its skin tone or its ZWJ family, a Hangul syllable written in jamo, a
 * flag, each one), so that what is marked as changed is never half a character.
 *
 * Ported from ArcMD (https://github.com/Ciao1019/ArcMD), internal/history/history.go: Diff, AnnotateInlineDiff,
 * inlineGraphemeDiff, splitGraphemes. MIT License, Copyright (c) 2026 ArcMD contributors (see THIRD_PARTY_NOTICES.md).
 */

/** A piece of a changed line: changed, or the same as on the other side. */
export type Span = { text: string; changed: boolean };

/** A line of a difference between two texts: in both, only in the first (removed), or only in the second (added). */
export type DiffLine = { op: 'same' | 'added' | 'removed'; text: string; spans?: Span[] };

/** Beyond this many cells (lines × lines, characters × characters) the middle is not matched, only told as changed. */
const MAX_LINE_CELLS = 4_000_000;
const MAX_CHARACTER_CELLS = 250_000;

type Segmenter = { segment(text: string): Iterable<{ segment: string }> };
const segmenter: Segmenter | null = (() => {
	const Make = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => Segmenter }).Segmenter;
	return Make ? new Make(undefined, { granularity: 'grapheme' }) : null;
})();

/** The text's characters as they are seen (grapheme clusters). */
export function graphemes(text: string): string[] {
	if (!text) return [];
	if (segmenter) return Array.from(segmenter.segment(text), (part) => part.segment);
	return splitGraphemes(text);
}

/** ArcMD's own splitting, for where Intl.Segmenter is missing: combining marks, ZWJ sequences, flags, Hangul jamo. */
export function splitGraphemes(text: string): string[] {
	const out: string[] = [];
	const points = Array.from(text);
	let index = 0;
	while (index < points.length) {
		let cluster = points[index]!;
		const first = cluster.codePointAt(0)!;
		index += 1;
		if (first === 0x0d && points[index] === '\n') {
			out.push('\r\n');
			index += 1;
			continue;
		}
		if (first === 0x0d || first === 0x0a) {
			out.push(cluster);
			continue;
		}
		let flagPair = isRegionalIndicator(first);
		let hangul = hangulClass(first);
		while (index < points.length) {
			const next = points[index]!.codePointAt(0)!;
			if (next === 0x0d || next === 0x0a) break;
			if (next === 0x200d) {
				// A zero-width joiner takes the next character into the cluster too.
				cluster += points[index]!;
				index += 1;
				flagPair = false;
				const joined = points[index]?.codePointAt(0);
				if (joined !== undefined && joined !== 0x0d && joined !== 0x0a) {
					cluster += points[index]!;
					index += 1;
					hangul = hangulClass(joined);
				}
				continue;
			}
			if (flagPair && isRegionalIndicator(next)) {
				cluster += points[index]!;
				index += 1;
				flagPair = false;
				continue;
			}
			const nextHangul = hangulClass(next);
			if (nextHangul && joinsHangul(hangul, nextHangul)) {
				cluster += points[index]!;
				index += 1;
				hangul = nextHangul;
				continue;
			}
			if (isExtending(next)) {
				cluster += points[index]!;
				index += 1;
				continue;
			}
			break;
		}
		out.push(cluster);
	}
	return out;
}

const isRegionalIndicator = (code: number): boolean => code >= 0x1f1e6 && code <= 0x1f1ff;

const MARK = /^\p{M}$/u;
function isExtending(code: number): boolean {
	return (
		MARK.test(String.fromCodePoint(code)) ||
		(code >= 0xfe00 && code <= 0xfe0f) ||
		(code >= 0xe0100 && code <= 0xe01ef) ||
		(code >= 0x1f3fb && code <= 0x1f3ff) ||
		code === 0x200c
	);
}

/** 1 = L, 2 = V, 3 = T, 4 = LV, 5 = LVT, 0 = not Hangul. */
function hangulClass(code: number): number {
	if ((code >= 0x1100 && code <= 0x115f) || (code >= 0xa960 && code <= 0xa97c)) return 1;
	if ((code >= 0x1160 && code <= 0x11a7) || (code >= 0xd7b0 && code <= 0xd7c6)) return 2;
	if ((code >= 0x11a8 && code <= 0x11ff) || (code >= 0xd7cb && code <= 0xd7fb)) return 3;
	if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? 4 : 5;
	return 0;
}

function joinsHangul(previous: number, next: number): boolean {
	if (previous === 1) return next === 1 || next === 2 || next === 4 || next === 5;
	if (previous === 2 || previous === 4) return next === 2 || next === 3;
	if (previous === 3 || previous === 5) return next === 3;
	return false;
}

/**
 * The longest common subsequence's lengths of `a[i…]` and `b[j…]`, as one array (row `i`, column `j`, `b.length + 1`
 * wide): what is walked to say which items are in both.
 */
export function commonLengths<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean = Object.is): Int32Array {
	const width = b.length + 1;
	const table = new Int32Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i -= 1) {
		for (let j = b.length - 1; j >= 0; j -= 1) {
			table[i * width + j] = same(a[i]!, b[j]!) ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
		}
	}
	return table;
}

/**
 * The lines that turn `a` into `b`, in order: the same, removed from `a`, added in `b`; a removed line and the added
 * one in its place marked character by character. Very long texts compare their changed middle only.
 */
export function diffLines(a: readonly string[], b: readonly string[]): DiffLine[] {
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
	const out: DiffLine[] = a.slice(0, head).map((text) => ({ op: 'same', text }));
	const ma = a.slice(head, a.length - tail);
	const mb = b.slice(head, b.length - tail);
	if (ma.length * mb.length > MAX_LINE_CELLS) {
		for (const text of ma) out.push({ op: 'removed', text });
		for (const text of mb) out.push({ op: 'added', text });
	} else {
		const table = commonLengths(ma, mb);
		const width = mb.length + 1;
		let i = 0;
		let j = 0;
		while (i < ma.length || j < mb.length) {
			if (i < ma.length && j < mb.length && ma[i] === mb[j]) {
				out.push({ op: 'same', text: ma[i]! });
				i += 1;
				j += 1;
			} else if (i < ma.length && (j === mb.length || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) {
				// What goes before what comes in its place (ArcMD put the added line first).
				out.push({ op: 'removed', text: ma[i]! });
				i += 1;
			} else {
				out.push({ op: 'added', text: mb[j]! });
				j += 1;
			}
		}
	}
	for (const text of a.slice(a.length - tail)) out.push({ op: 'same', text });
	return annotateInline(out);
}

/** Pairs the removed and added lines of each stretch of changes, in order, and marks what changed within each pair. */
function annotateInline(lines: DiffLine[]): DiffLine[] {
	for (let i = 0; i < lines.length; ) {
		if (lines[i]!.op === 'same') {
			i += 1;
			continue;
		}
		const removed: number[] = [];
		const added: number[] = [];
		let j = i;
		for (; j < lines.length && lines[j]!.op !== 'same'; j += 1) (lines[j]!.op === 'removed' ? removed : added).push(j);
		for (let k = 0; k < Math.min(removed.length, added.length); k += 1) {
			const pair = inlineDiff(lines[removed[k]!]!.text, lines[added[k]!]!.text);
			if (pair) {
				lines[removed[k]!]!.spans = pair.a;
				lines[added[k]!]!.spans = pair.b;
			}
		}
		i = j;
	}
	return lines;
}

/**
 * What changed between `a` and `b`, character by character (as seen: graphemes()), each side as its spans. Null when
 * they are the same, too long to compare, or too unlike (under a fifth in common) for marks to help.
 */
export function inlineDiff(a: string, b: string): { a: Span[]; b: Span[] } | null {
	const ga = graphemes(a);
	const gb = graphemes(b);
	if (!ga.length || !gb.length) return null;
	let pre = 0;
	while (pre < ga.length && pre < gb.length && ga[pre] === gb[pre]) pre += 1;
	let suf = 0;
	while (suf < ga.length - pre && suf < gb.length - pre && ga[ga.length - 1 - suf] === gb[gb.length - 1 - suf]) suf += 1;
	const ma = ga.slice(pre, ga.length - suf);
	const mb = gb.slice(pre, gb.length - suf);
	if (ma.length * mb.length > MAX_CHARACTER_CELLS) return null;
	const table = commonLengths(ma, mb);
	const width = mb.length + 1;
	const common = pre + table[0]! + suf;
	if (common === 0 || 2 * common * 5 < ga.length + gb.length || common >= Math.max(ga.length, gb.length)) return null;
	const spansA: Span[] = [];
	const spansB: Span[] = [];
	const push = (out: Span[], text: string, changed: boolean) => {
		const last = out.at(-1);
		if (last && last.changed === changed) last.text += text;
		else out.push({ text, changed });
	};
	for (let k = 0; k < pre; k += 1) {
		push(spansA, ga[k]!, false);
		push(spansB, gb[k]!, false);
	}
	let i = 0;
	let j = 0;
	while (i < ma.length || j < mb.length) {
		if (i < ma.length && j < mb.length && ma[i] === mb[j]) {
			push(spansA, ma[i]!, false);
			push(spansB, mb[j]!, false);
			i += 1;
			j += 1;
		} else if (i < ma.length && (j === mb.length || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) {
			push(spansA, ma[i]!, true);
			i += 1;
		} else {
			push(spansB, mb[j]!, true);
			j += 1;
		}
	}
	for (let k = 0; k < suf; k += 1) {
		push(spansA, ga[ga.length - suf + k]!, false);
		push(spansB, gb[gb.length - suf + k]!, false);
	}
	return { a: withoutSpecks(spansA), b: withoutSpecks(spansB) };
}

/** Shorter than this (in characters as seen), a stretch the same on both sides between two changes is a speck. */
const SPECK = 3;

/**
 * A character or two the same on both sides between changes (改 in 我的改动 against 终端改的) taken into the change:
 * matched by chance, it splits what reads as one change into pieces. (Not in ArcMD.) Only marks: the text is the same.
 */
function withoutSpecks(spans: Span[]): Span[] {
	const out: Span[] = [];
	spans.forEach((span, index) => {
		const speck = !span.changed && index > 0 && index < spans.length - 1 && graphemes(span.text).length < SPECK;
		const changed = span.changed || speck;
		const last = out.at(-1);
		if (last && last.changed === changed) last.text += span.text;
		else out.push({ text: span.text, changed });
	});
	return out;
}

/**
 * Two versions of a passage, each marked where it differs from the other: character by character when they are
 * alike, else line by line (a line in both unmarked, the others marked whole or within, as diffLines pairs them).
 */
export function markedSides(a: string, b: string): { a: Span[]; b: Span[] } {
	if (a === b) return { a: [{ text: a, changed: false }], b: [{ text: b, changed: false }] };
	const close = inlineDiff(a, b);
	if (close) return close;
	const sideA: Span[] = [];
	const sideB: Span[] = [];
	const add = (out: Span[], spans: Span[]) => {
		for (const span of spans) {
			if (!span.text) continue;
			const last = out.at(-1);
			if (last && last.changed === span.changed) last.text += span.text;
			else out.push({ ...span });
		}
	};
	const lines = diffLines(a.split('\n'), b.split('\n'));
	const seen = { a: 0, b: 0 };
	for (const line of lines) {
		const spans = line.spans ?? [{ text: line.text, changed: line.op !== 'same' }];
		if (line.op !== 'added') {
			if (seen.a++) add(sideA, [{ text: '\n', changed: false }]);
			add(sideA, spans);
		}
		if (line.op !== 'removed') {
			if (seen.b++) add(sideB, [{ text: '\n', changed: false }]);
			add(sideB, spans);
		}
	}
	return { a: sideA, b: sideB };
}
