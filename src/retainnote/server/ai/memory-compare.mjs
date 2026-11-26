/**
 * Texts of the memory compared as the author would: case, spaces and punctuation aside (「以后，Python 都用四格缩进！」 is
 * 「以后 Python 都用四格缩进」), but never what makes a number or a basis set what it is: a sign (`-40` is not `40`), a
 * decimal point (`1.23` is not `123`), the stars of a basis set (`6-31G*` is not `6-31G**`), the `+` of a diffuse one.
 * And a part is found in a whole only as a whole: `40` is not in `-40` nor in `140`, `6-31G*` not in `6-31G**`.
 * (Used by 记住这条？, memory-suggest.mjs, and 整理, memory-dream.mjs: the evidence in what was said, a line there already.)
 */

/** Minus and hyphens as they may be typed or pasted (‐ ‑ ‒ – −), one hyphen-minus. Not the em dash: Chinese prose's. */
const DASHES = /[\u2010-\u2013\u2212]/gu;
/** Markdown emphasis (`**要紧**`, `*也是*`) where it opens at the start of a word: its marks, not a basis set's stars. */
const EMPHASIS = /(^|[^\p{L}\p{N}*)+])(\*{1,3})(?=[^\s*])(.+?)(?<=[^\s*])\2/gmu;
const DIGIT = /\d/u;

/** `text` lower case, full-width as half (NFKC), its minus signs and hyphens one, emphasis marks out: as it is compared. */
export const normalized = (text) => String(text ?? '').normalize('NFKC').toLocaleLowerCase().replace(DASHES, '-').replace(EMPHASIS, '$1$3');

/** Characters that may be cut (whitespace, punctuation, symbols), and the runs that may mean something in a number. */
const CUT = /[+-]+|\*+|\.|[\s\p{P}\p{S}]/gu;

/**
 * For comparing: lower case, full-width as half (NFKC), spaces, punctuation and symbols left out, but for a sign or a
 * hyphen next to a digit (`-40`, `6-31`, `2026-11-22`), a decimal point between digits, a `+` run next to a digit
 * (`6-311++`), and stars right after a letter, a digit or a bracket (`6-31g**`, `(d)*`); emphasis marks never kept.
 */
export function plain(text) {
	const source = normalized(text);
	return source.replace(CUT, (run, at) => {
		const before = source[at - 1] ?? '';
		const after = source[at + run.length] ?? '';
		if (run[0] === '*') return /[\p{L}\p{N})+]/u.test(before) && !/\s/u.test(before) ? run : '';
		if (run[0] === '+' || run[0] === '-') return DIGIT.test(before) || DIGIT.test(after) ? run : '';
		if (run === '.') return DIGIT.test(before) && DIGIT.test(after) ? run : '';
		return '';
	});
}

/**
 * Whether `part` (plain) is in `whole` (plain) as a whole: not the end of a longer number (`40` in `-40`, `140`,
 * `1.40`), not the start of one (`6.6` in `6.66`, `-40` in `-400`), nor a basis set cut short of its stars or pluses
 * (`6-31g*` in `6-31g**`, `6-31` in `6-31+g`).
 */
export function holds(whole, part) {
	if (!part) return true;
	const first = part[0];
	const last = part.at(-1);
	for (let at = whole.indexOf(part); at >= 0; at = whole.indexOf(part, at + 1)) {
		const before = whole[at - 1] ?? '';
		const after = whole[at + part.length] ?? '';
		if (/[\d.]/u.test(first) && /[\d.+-]/u.test(before)) continue;
		if (/[+-]/u.test(first) && /[\d+-]/u.test(before)) continue;
		if (DIGIT.test(last) && /[\d.*+-]/u.test(after)) continue;
		if (/[\p{L})]/u.test(last) && /[*+]/u.test(after)) continue;
		if (/[*+]/u.test(last) && after === last) continue;
		return true;
	}
	return false;
}

/** Whether `part` is in `whole`, both compared plain (holds). */
export const plainHolds = (whole, part) => holds(plain(whole), plain(part));
