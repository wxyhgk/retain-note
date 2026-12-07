import { diffArrays } from 'diff';

import type { DiffLine } from './tool-output';

/**
 * The words a change changed inside its lines: pure. A Markdown paragraph is one line, so a line diff alone lights a
 * whole paragraph for one word; here each line taken away is paired with the line put in for it, and the words that
 * differ between the two are marked (as Kettu's diffs show them, there @pierre/diffs' `lineDiffType: 'word'`:
 * src/renderer/src/features/session/markdown/diff-impl.tsx; the pairing and the marks our own, the word diff jsdiff's
 * diffArrays over words Intl.Segmenter finds, so Chinese is split into its words, not taken a sentence at a time).
 */

/** A run of a line's words: changed (taken away, or put in) or not. */
export type WordSpan = { text: string; changed: boolean };

/** Past this many characters a line is not looked into (a minified file, a data line): marked whole, as before. */
const LINE_CHARS = 2_000;
/** Past this many words differing between two lines, they are not marked word by word (jsdiff gives up: maxEditLength). */
const EDIT_WORDS = 200;
/** Past this many pairs of lines tried in one change, or this many milliseconds, the rest are left marked whole. */
const PAIRS_TRIED = 400;
const TIME = 40;
/** Lines this much the same (of their letters, spaces left out) are one changed into the other; less, two lines apart. */
const ALIKE = 0.5;
/** How far ahead among the lines put in a line taken away looks for its pair (one written in between). */
const LOOK_AHEAD = 8;

let segmenter: Intl.Segmenter | null | undefined;

/** A line's words, spaces and marks, each a token; Chinese split into its words (Intl.Segmenter, else a character each). */
export function words(text: string): string[] {
	if (segmenter === undefined) segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
	if (segmenter) return Array.from(segmenter.segment(text), (part) => part.segment);
	return text.match(/[\p{L}\p{N}_]+|\s+|./gsu)?.flatMap((part) => (/\p{Script=Han}/u.test(part) ? Array.from(part) : [part])) ?? [];
}

/** Runs of tokens, each run changed or not, the like ones next to each other joined. */
function spans(tokens: Array<{ text: string; changed: boolean }>): WordSpan[] {
	const result: WordSpan[] = [];
	for (const token of tokens) {
		const last = result[result.length - 1];
		if (last && last.changed === token.changed) last.text += token.text;
		else result.push({ ...token });
	}
	// Only spaces kept between two changes: changed with them, one mark and not two with a gap.
	for (let at = 1; at < result.length - 1; at += 1) {
		const run = result[at]!;
		if (!run.changed && !run.text.trim() && result[at - 1]!.changed && result[at + 1]!.changed) {
			result.splice(at - 1, 3, { text: result[at - 1]!.text + run.text + result[at + 1]!.text, changed: true });
			at -= 1;
		}
	}
	return result;
}

/**
 * The words of `before` and `after`, each with what of it changed; null when they are too long to look into, differ in
 * too many words, or are too little alike to be one line changed (two lines apart are marked whole).
 */
export function wordChange(before: string, after: string): { before: WordSpan[]; after: WordSpan[] } | null {
	if (before.length > LINE_CHARS || after.length > LINE_CHARS) return null;
	const changes = diffArrays(words(before), words(after), { maxEditLength: EDIT_WORDS });
	if (!changes) return null;
	const old: Array<{ text: string; changed: boolean }> = [];
	const now: Array<{ text: string; changed: boolean }> = [];
	let kept = 0;
	for (const change of changes) {
		const text = change.value.join('');
		if (!change.removed) now.push({ text, changed: Boolean(change.added) });
		if (!change.added) old.push({ text, changed: Boolean(change.removed) });
		if (!change.added && !change.removed) kept += text.replace(/\s+/gu, '').length;
	}
	const letters = before.replace(/\s+/gu, '').length + after.replace(/\s+/gu, '').length;
	if (!letters || (kept * 2) / letters < ALIKE) return null;
	return { before: spans(old), after: spans(now) };
}

/**
 * For each of `lines` (a change's, as tool-output.ts fileDiff gives them: those taken away before those put in, in each
 * stretch of changes), its words with what changed, or null to show it whole (kept, or not paired). In each stretch a
 * line taken away is paired, in order, with the first line put in after the last one paired that is alike enough,
 * looking only a few lines ahead (a paragraph written in between, not paired); `tries`, how many pairs are tried at most,
 * `time` for how long (a rewrite of thousands of long lines: the first marked, the rest whole).
 */
export function pairedWords(lines: DiffLine[], { tries = PAIRS_TRIED, time = TIME }: { tries?: number; time?: number } = {}): Array<WordSpan[] | null> {
	const result: Array<WordSpan[] | null> = lines.map(() => null);
	const until = Date.now() + time;
	let left = tries;
	for (let at = 0; at < lines.length && left > 0; ) {
		if (lines[at]!.kind === 'same') {
			at += 1;
			continue;
		}
		const removed: number[] = [];
		const added: number[] = [];
		for (; at < lines.length && lines[at]!.kind !== 'same'; at += 1) (lines[at]!.kind === 'removed' ? removed : added).push(at);
		let from = 0;
		for (const old of removed) {
			for (let next = from; next < Math.min(added.length, from + LOOK_AHEAD) && left > 0; next += 1) {
				left -= 1;
				if (Date.now() > until) {
					left = 0;
					break;
				}
				const change = wordChange(lines[old]!.text, lines[added[next]!]!.text);
				if (!change) continue;
				result[old] = change.before;
				result[added[next]!] = change.after;
				from = next + 1;
				break;
			}
			if (from >= added.length || left <= 0) break;
		}
	}
	return result;
}
