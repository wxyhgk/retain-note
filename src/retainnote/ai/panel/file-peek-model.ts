/**
 * The card a file named in the AI panel shows while the pointer rests on it (FilePeek.tsx): which stretch of a text is
 * shown (around the lines named, bounded so that a minified file or a long log stays quick), where it is scrolled to,
 * and the reads kept a little while (moving between two paths does not read them again). Pure: it loads in node
 * (tests/file-peek.test.ts).
 */

// From Kettu: src/renderer/src/features/files/file-hover-model.ts and file-hover-cache.ts (AGPL-3.0,
// THIRD_PARTY_NOTICES.md); its line ranges as RetainNote's (`FileLines`), its languages left to code-highlight.ts.

import type { FileLines } from '@blog/answer-text/paths.ts';

/** The pointer rests this long on a path before its card shows (passing over one shows nothing). */
export const PEEK_OPEN_DELAY = 400;
/** And is away from both this long before it goes: time to move into the card and scroll it. */
export const PEEK_CLOSE_DELAY = 180;
/** At most this many lines are drawn in a card. */
export const PEEK_MAX_LINES = 400;
/** At most this many characters (a minified file is one long line). */
export const PEEK_MAX_CHARS = 40_000;
/** A line longer than this is cut, with an ellipsis. */
export const PEEK_MAX_LINE_CHARS = 2_000;
/** Lines kept before the lines named when a long file is cut around them. */
export const PEEK_CONTEXT_BEFORE = 120;
/** A folder's first entries listed. */
export const PEEK_ENTRIES = 40;

export type PeekLine = { number: number; text: string; cut: boolean };

export type PeekSlice = {
	lines: PeekLine[];
	/** The first and last line drawn (0: the file is empty). */
	from: number;
	to: number;
	total: number;
	/** The lines named, within the file; null when none were. */
	marked: FileLines | null;
	/** Lines before `from`, or after `to` (or cut by the characters' bound). */
	before: boolean;
	after: boolean;
	/** Something was left out: lines, or the end of a long one. */
	cut: boolean;
	empty: boolean;
};

export type PeekLimits = { maxLines?: number; maxChars?: number; maxLineChars?: number; contextBefore?: number };

/** A text's lines, a last newline not counted as one more. */
function linesOf(text: string): string[] {
	if (!text) return [];
	const all = text.replace(/\r\n?/gu, '\n').split('\n');
	if (all.length > 1 && all.at(-1) === '') all.pop();
	return all;
}

function clip(line: string, most: number): { text: string; cut: boolean } {
	if (line.length <= most) return { text: line, cut: false };
	// Not in the middle of a character made of two.
	const end = /[\uD800-\uDBFF]/u.test(line[most - 1] ?? '') ? most - 1 : most;
	return { text: `${line.slice(0, end)}…`, cut: true };
}

/**
 * The stretch of `text` a card shows: all of a short file; of a long one, from its start, or around the lines named
 * when they are past the first `maxLines`; within the characters' bound either way.
 */
export function slicePeekText(text: string, lines: FileLines | null, limits: PeekLimits = {}): PeekSlice {
	const maxLines = Math.max(1, limits.maxLines ?? PEEK_MAX_LINES);
	const maxChars = Math.max(1, limits.maxChars ?? PEEK_MAX_CHARS);
	const maxLineChars = Math.max(16, limits.maxLineChars ?? PEEK_MAX_LINE_CHARS);
	const contextBefore = Math.max(0, limits.contextBefore ?? PEEK_CONTEXT_BEFORE);
	const all = linesOf(text);
	const total = all.length;
	if (!total) return { lines: [], from: 0, to: 0, total: 0, marked: null, before: false, after: false, cut: false, empty: true };
	const marked = lines ? { from: Math.min(Math.max(1, lines.from), total), to: Math.min(Math.max(lines.from, lines.to), total) } : null;

	let start = 1;
	if (total > maxLines && marked && marked.to > maxLines) start = Math.max(1, Math.min(marked.from - contextBefore, total - maxLines + 1));

	const take = (from: number, to: number) => {
		const out: PeekLine[] = [];
		let chars = 0;
		let full = false;
		let anyCut = false;
		for (let number = from; number <= to; number++) {
			const clipped = clip(all[number - 1] ?? '', maxLineChars);
			const next = chars + clipped.text.length + 1;
			if (out.length > 0 && next > maxChars) {
				full = true;
				break;
			}
			anyCut ||= clipped.cut;
			chars = next;
			out.push({ number, text: clipped.text, cut: clipped.cut });
		}
		return { lines: out, full, anyCut };
	};

	let taken = take(start, Math.min(total, start + maxLines - 1));
	// Long lines used the characters up before the lines named: start nearer them, else at them.
	if (marked && taken.lines.length && taken.lines.at(-1)!.number < marked.from && start < marked.from) {
		start = Math.max(1, marked.from - Math.min(contextBefore, 8));
		taken = take(start, Math.min(total, start + maxLines - 1));
		if (taken.lines.length && taken.lines.at(-1)!.number < marked.from) {
			start = marked.from;
			taken = take(start, Math.min(total, marked.from + maxLines - 1));
		}
	}
	const from = taken.lines[0]?.number ?? 0;
	const to = taken.lines.at(-1)?.number ?? 0;
	const before = from > 1;
	const after = to < total || taken.full;
	return { lines: taken.lines, from, to, total, marked, before, after, cut: before || after || taken.anyCut, empty: false };
}

/**
 * How far the card's code is scrolled so that the lines named sit in its middle (or, taller than it, start a little
 * below its top); never past its ends.
 */
export function peekScrollTop({ rowTop, rowHeight, markedHeight = rowHeight, height, scrollHeight }: { rowTop: number; rowHeight: number; markedHeight?: number; height: number; scrollHeight: number }): number {
	const most = Math.max(0, scrollHeight - height);
	if (most === 0 || height <= 0) return 0;
	const wanted = markedHeight <= height ? rowTop - (height - markedHeight) / 2 : rowTop - Math.min(height * 0.25, rowHeight * 3);
	return Math.round(Math.min(most, Math.max(0, wanted)));
}

/** How long a read is kept, and how many (texts weigh their length) at most. */
export const PEEK_KEPT_FOR = 15_000;
const KEPT_ENTRIES = 32;
const KEPT_WEIGHT = 2_000_000;

/**
 * Reads kept a little while (least recently used gone first), and one read at a time per file: a path pointed at again
 * soon is shown at once; a failed read is not kept. `drop()` forgets them all (the AI changed files).
 */
export function peekReads<T>(read: (key: string) => Promise<T>, { weigh = () => 1024, now = Date.now }: { weigh?: (value: T) => number; now?: () => number } = {}) {
	const kept = new Map<string, { value: T; at: number; weight: number }>();
	const running = new Map<string, Promise<T>>();
	let weight = 0;
	let generation = 0;
	const remove = (key: string) => {
		const entry = kept.get(key);
		if (!entry) return;
		kept.delete(key);
		weight -= entry.weight;
	};
	const cached = (key: string): T | null => {
		const entry = kept.get(key);
		if (!entry) return null;
		if (now() - entry.at > PEEK_KEPT_FOR) {
			remove(key);
			return null;
		}
		kept.delete(key);
		kept.set(key, entry);
		return entry.value;
	};
	return {
		cached,
		get(key: string): Promise<T> {
			const found = cached(key);
			if (found !== null) return Promise.resolve(found);
			const already = running.get(key);
			if (already) return already;
			const started = generation;
			const reading = read(key)
				.then((value) => {
					if (started === generation) {
						remove(key);
						const heavy = weigh(value);
						if (heavy <= KEPT_WEIGHT) {
							kept.set(key, { value, at: now(), weight: heavy });
							weight += heavy;
							while ((kept.size > KEPT_ENTRIES || weight > KEPT_WEIGHT) && kept.size > 1) remove(kept.keys().next().value!);
						}
					}
					return value;
				})
				.finally(() => {
					if (running.get(key) === reading) running.delete(key);
				});
			running.set(key, reading);
			return reading;
		},
		drop() {
			generation++;
			kept.clear();
			running.clear();
			weight = 0;
		},
	};
}
