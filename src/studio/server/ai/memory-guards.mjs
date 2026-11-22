/**
 * Adapted from OpenMuse (https://github.com/OpenMuseAgent/OpenMuse), openmuse/memory/consolidate.py,
 * MIT License, Copyright (c) 2026 OpenMuse Contributors.
 *
 * What 整理 (memory-dream.mjs) may change of the memory in one run, whatever the model proposes (OpenMuse: "the model
 * proposes; this module decides"):
 * - a line rewritten (replace) says nothing that was not there: its words come from the lines it replaces and the
 *   evidence quoted for it, joined by a few connective words; a number, a sign, a basis set's stars only as they were;
 * - the author's own preferences (preferences.md) are never taken out, only changed by what they said or wrote;
 * - at most a fifth of the entries changed or taken out in a run (four at least): a run going wrong does little harm,
 *   the rest waits for the next night.
 */

import { normalized } from './memory-compare.mjs';

/** The author's own file of the memory. */
export const PREFERENCES = 'preferences.md';

/** The most of the entries a run may change or take out, and the fewest it may always. */
export const CHANGED_SHARE = 0.2;
export const CHANGED_MIN = 4;

/** Words a rewritten line may bring to join what it says (OpenMuse's, and a few a pointer to another file needs). */
const CONNECTIVE_WORDS = new Set('and with from moved now since previously formerly also both prefers likes the for his her their is was has not no lives works uses see'.split(' '));
/** Characters of Chinese the same (i18n-ignore: compared with the memory's words). */
const CONNECTIVE_CHARS = new Set('在从搬到现以前和与并且喜欢不的了是住工作用曾经后来已改为也及或但见详参看来源确认待'); // i18n-ignore
const CJK = /[\u3400-\u9fff]/gu;
/**
 * A word of Latin letters, digits and Greek (ΔG): with what keeps a number or a basis set whole inside it (`6.7`,
 * `6-31g**`, `b3lyp-d3`, `6-311++g`), and a sign before a number at its start (`-40`).
 */
const WORD = /(?:(?<![a-z0-9\u0370-\u03ff.])[+-](?=\d))?[a-z0-9\u0370-\u03ff]+(?:[.+*-]+[a-z0-9\u0370-\u03ff]+)*[*+]*/gu;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** The words of `text` as compared (normalized: case, full-width, dashes, emphasis aside). */
export const wordsOf = (text) => new Set(normalized(text).match(WORD) ?? []);

/**
 * Whether `merged` brings no word that is not in `sources` (OpenMuse `_no_new_words`): Latin words by word, Chinese by
 * character (a pair across where two lines were joined is new by construction). Let through: short words of letters
 * ("a", "in"), the connectives, a date (an entry's day). Unlike OpenMuse's, a number is never let through: `6.7` is a
 * fact, so is `-40`, so is `6-31G**`.
 * @param {string} merged the line (or lines) proposed
 * @param {string[]} sources what it may draw on: the lines it replaces, the evidence, where it is from, file names
 */
export function noNewWords(merged, sources) {
	const allowedWords = new Set();
	const allowedChars = new Set();
	for (const text of sources) {
		for (const word of wordsOf(text)) allowedWords.add(word);
		for (const char of normalized(text).match(CJK) ?? []) allowedChars.add(char);
	}
	for (const word of wordsOf(merged)) {
		if (allowedWords.has(word) || CONNECTIVE_WORDS.has(word) || DATE.test(word)) continue;
		if (word.length <= 2 && !/\d/u.test(word)) continue;
		return false;
	}
	for (const char of normalized(merged).match(CJK) ?? []) if (!allowedChars.has(char) && !CONNECTIVE_CHARS.has(char)) return false;
	return true;
}

/** How many entries `text` has: lines of a list (`- …`, `* …`, `1. …`). */
export const entriesIn = (text) => String(text ?? '').split('\n').filter((line) => /^\s*(?:[-*+]|\d+[.)])\s+\S/u.test(line)).length;

/** The most entries a run may change or take out, of a memory with `entries` (OpenMuse: a fifth, four at least). */
export const changeBudget = (entries) => Math.max(CHANGED_MIN, Math.floor(entries * CHANGED_SHARE));

/** How many entries a proposal changes or takes out (an add none; lines that are not entries count as one). */
export const entriesChanged = (proposal) => (proposal.action === 'add' ? 0 : Math.max(1, entriesIn(proposal.old)));

/**
 * Whether a proposal may touch the author's preferences (OpenMuse: "never drops a line the user wrote themselves"):
 * nothing taken out (no delete, no rewrite into fewer entries), and changed only with the author's words for it (a
 * conversation, a note), never as a tidy-up of the memory by itself. Any other file: yes.
 */
export function preferencesAllow(proposal) {
	if (proposal.file !== PREFERENCES) return true;
	if (proposal.action === 'delete') return false;
	if (proposal.action === 'replace') return proposal.source !== 'memory' && entriesIn(proposal.new) >= entriesIn(proposal.old);
	return true;
}
