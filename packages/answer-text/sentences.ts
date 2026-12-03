// After TextFold's plugins/textfold/hooks/fold.ts and textfold/ladder.py (Apache-2.0, https://github.com/chenxiachan/textfold;
// THIRD_PARTY_NOTICES.md): its sentence splitting and word counting, as fold.ts uses them; moved here from fold.ts so
// the answer-text rules (rules.ts) cut sentences the same way.
//
// A sentence never ends inside a formula (`$…$`, `\(…\)`), code or a link; a Chinese or Japanese stop ends one without
// a space after it.

// ——— Words ———

/** TextFold's tokens.py CJK: kana too (Japanese is not spaced). */
export const CJK_CHARS = '぀-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ'; // i18n-ignore: matched
export const CJK_RE = new RegExp(`[${CJK_CHARS}]`, 'u');
export const CJK_ALL = new RegExp(`[${CJK_CHARS}]`, 'gu');
export const CJK_END = /[　-鿿豈-﫿＀-￯]$/u;
export const CJK_START = /^[　-鿿豈-﫿＀-￯]/u;
export const isCjk = (c: string) => CJK_RE.test(c);

/** Lines of a paragraph as one: Chinese runs on without a space (a line break between two characters is none). */
export function joinLines(lines: string[]): string {
	return lines.map((line) => line.trim()).filter(Boolean).reduce((all, line) => (!all ? line : CJK_END.test(all) && CJK_START.test(line) ? all + line : `${all} ${line}`), '');
}

/** A text's sentences, as written. */
export function sentencesOf(text: string): string[] {
	const out: string[] = [];
	let rest = text.trim();
	while (rest) {
		const s = firstSentence(rest);
		out.push(s.head);
		rest = s.rest;
	}
	return out;
}

// ——— Sentences ———

const ABBREV = /\b(?:e\.g|i\.e|etc|vs|cf|al|approx|Dr|Mr|Ms|Fig|Figs|Eq|Eqs|Ref|Refs|No|Ch|Sec)\.$/iu;
/** What may close a sentence after its stop: quotes, brackets, emphasis. */
const CLOSERS = '*_~)"\'”’」』）】]'; // i18n-ignore: punctuation
const CJK_STOP = '。！？'; // i18n-ignore: punctuation

/** Past a run of `mark` (code's `` ` ``, a formula's `$`) at `at`: where its closing run of the same length ends, or -1. */
function pastSpan(text: string, at: number, mark: string): number {
	let run = 0;
	while (text[at + run] === mark) run++;
	for (let i = at + run; i < text.length; i++) {
		if (text[i] !== mark) continue;
		let close = 0;
		while (text[i + close] === mark) close++;
		if (close === run) return i + close;
		i += close - 1;
	}
	return -1;
}

/** Past a `[…]` at `at` (nested ones within it), with the `(…)` of a link or picture after it: where it ends, or -1. */
function pastLink(text: string, at: number): number {
	let depth = 0;
	let i = at;
	for (; i < text.length; i++) {
		const c = text[i];
		if (c === '\\') i++;
		else if (c === '[') depth++;
		else if (c === ']' && --depth === 0) break;
	}
	if (i >= text.length) return -1;
	i++;
	if (text[i] !== '(') return i;
	let round = 0;
	for (; i < text.length; i++) {
		if (text[i] === '(') round++;
		else if (text[i] === ')' && --round === 0) return i + 1;
	}
	return -1;
}

/**
 * Where what starts at `at` ends, if it is not to be cut: code, a formula (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`), a link or
 * a picture, an autolink; an escaped character. -1: nothing of these starts there.
 */
export function pastWhole(text: string, at: number): number {
	const c = text[at];
	if (c === '\\') {
		const next = text[at + 1];
		const close = next === '(' ? '\\)' : next === '[' ? '\\]' : '';
		if (close) {
			const end = text.indexOf(close, at + 2);
			if (end >= 0) return end + 2;
		}
		return at + 2;
	}
	if (c === '`' || c === '$') return pastSpan(text, at, c);
	if (c === '[' || (c === '!' && text[at + 1] === '[')) return pastLink(text, c === '!' ? at + 1 : at);
	if (c === '<' && /^<[a-z][a-z0-9+.-]*:[^\s<>]*>/iu.test(text.slice(at))) return text.indexOf('>', at) + 1;
	return -1;
}

/**
 * The text's first sentence, and whether more follows it. Code, formulas and links are never cut; a Chinese or Japanese
 * stop ends a sentence without a space after it (the quotes and brackets closing it go with it); `.` `!` `?` only before
 * a space or the end, and not after an abbreviation (e.g., Fig.) or in a number (3.5).
 */
export function firstSentence(text: string): { head: string; more: boolean; rest: string } {
	const end = firstSentenceEnd(text);
	return end < 0 ? { head: text.trim(), more: false, rest: '' } : cut(text, end);
}

/** Where the text's first sentence ends (as firstSentence cuts it), or -1: it is all one sentence. */
export function firstSentenceEnd(text: string): number {
	for (let i = 0; i < text.length; i++) {
		const whole = pastWhole(text, i);
		if (whole > i) {
			i = whole - 1;
			continue;
		}
		const c = text[i] ?? '';
		if (CJK_STOP.includes(c)) {
			let end = i + 1;
			while (end < text.length && CJK_STOP.includes(text[end]!)) end++;
			return closedBy(text, end);
		}
		if (!'.!?'.includes(c)) continue;
		let end = i + 1;
		while (end < text.length && '.!?'.includes(text[end]!)) end++;
		const after = /^([*_~)"'”’\]]*)(\s+|$)/u.exec(text.slice(end));
		if (!after) continue; // "3.5", "a.b": not a sentence's end
		if (ABBREV.test(text.slice(0, i + 1))) continue;
		return end + (after[1] ?? '').length;
	}
	return -1;
}

/** Emphasis marks: a run of them after a stop closes the sentence's emphasis only when one is open before it. */
const EMPHASIS = '*_~';

/**
 * Past what closes a sentence after a Chinese stop at `at`: quotes and brackets, and a run of emphasis marks that closes
 * one left open before it (`**仍在跑。**`) or that opens nothing (words do not follow it: `跑了！**` at the end), not one
 * that opens the next sentence's (`仍在跑。**571.9 nm**`: that `**` is the next sentence's; taken, the sentence was left
 * with three and closed again as `。****`, the next one unbolded).
 */
function closedBy(text: string, at: number): number {
	let end = at;
	while (end < text.length && CLOSERS.includes(text[end]!)) {
		const mark = text[end]!;
		if (!EMPHASIS.includes(mark)) {
			end++;
			continue;
		}
		let run = end;
		while (run < text.length && text[run] === mark) run++;
		// Opening the next sentence's: nothing open before it, words straight after it.
		if (!opened(text.slice(0, end), mark) && run < text.length && /[\p{L}\p{N}$`[]/u.test(text[run]!)) break;
		end = run;
	}
	return end;
}

/** Whether `head` leaves a run of `mark` (`**`, `~~`) open: an odd number of such runs outside code, formulas and links. */
function opened(head: string, mark: string): boolean {
	let runs = 0;
	for (let i = 0; i < head.length; i++) {
		const whole = pastWhole(head, i);
		if (whole > i) {
			i = whole - 1;
			continue;
		}
		if (head[i] !== mark) continue;
		runs++;
		while (head[i + 1] === mark) i++;
	}
	return runs % 2 === 1;
}

/** The text cut at `at`: its head (what it left open closed), whether more follows, the rest (what the cut closed opened again). */
export function cut(text: string, at: number) {
	const rest = text.slice(at).trim();
	return { head: balance(text.slice(0, at).trim()), more: rest.length > 0, rest: reopen(text.slice(0, at), rest) };
}

/** Closes the bold, strike or code span a cut left open (marks inside code are not bold's: `` `**` ``). */
export function balance(s: string) {
	const bare = s.replace(/`+[^`]*`+/gu, '');
	if ((bare.match(/\*\*/gu) ?? []).length % 2) s += '**';
	if ((bare.match(/~~/gu) ?? []).length % 2) s += '~~';
	if ((s.match(/`/gu) ?? []).length % 2) s += '`';
	return s;
}

/** What follows a cut, the bold or strike the cut closed opened again (`**A。B。**`: `**B。**`). */
export function reopen(before: string, rest: string) {
	if (!rest) return rest;
	let opened = rest;
	if ((before.match(/\*\*/gu) ?? []).length % 2 && !opened.startsWith('**')) opened = `**${opened}`;
	if ((before.match(/~~/gu) ?? []).length % 2 && !opened.startsWith('~~')) opened = `~~${opened}`;
	return opened;
}

/** Markdown's marks taken off a sentence (emphasis, a link's address, code's ticks): what is read; formulas as `$…$`. */
export function plain(md: string): string {
	return md
		.replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
		.replace(/`+([^`]*)`+/gu, '$1')
		.replace(/(\*\*|__|~~|\*|_(?=\S))/gu, '')
		.replace(/\s+/gu, ' ');
}

/** Sentences as one text: Chinese ones run on, English ones a space apart. */
export function joinSentences(sentences: string[]): string {
	return sentences.reduce((all, s) => (!all ? s : CJK_END.test(all) ? all + s : `${all} ${s}`), '');
}
