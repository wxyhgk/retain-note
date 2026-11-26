/**
 * Where in the notes what an AI says comes from: `[slug#L12-L18]` (or `[slug#L12]`) right after a claim, the lines of
 * that article's index.md it read. The AIs are told to write them (retainnote-agents.mjs `CITE_RULE`); the panel draws each
 * as a chip that shows the lines and goes to them (ai-markdown.ts, CitePeek.tsx); what sums a conversation up, or
 * remembers from it, reads the answers without them (`withoutCitations`).
 *
 * After ArcMD (MIT, Copyright (c) 2026 ArcMD contributors): `internal/agent/space.go` (the prompt asking for
 * `[path#L12-L18]` after each claim, and `Citations`, finding them) and `internal/spacefs/spacefs.go` (`Describe`, a
 * cited range said as its section and its lines; `SectionAt`, the heading it is under). See THIRD_PARTY_NOTICES.md.
 *
 * Written so, it is plain words anywhere else (a page of the conversation, a copy of the answer): Markdown reads
 * `[…]` with no link after it, and no definition of it, as the text it is.
 */

/** One article's lines, cited. `slug` null: a path that is no article (a file elsewhere), shown as the words it is. */
export type NoteRef = { path: string; slug: string | null; from: number; to: number };

/** A citation in a text: where it is (`start`, `end`, its brackets included), as written, and what it cites (one or more). */
export type NoteCitation = { start: number; end: number; source: string; refs: NoteRef[] };

/** An article's folder name (as @blog/markdown/articles/rules.mjs SLUG_PATTERN). */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Brackets with a `#L<number>` in them, not a link's words (`](`), nor a footnote's (`[^`). */
const BRACKETS = /\[(?!\^)([^[\]\n]{1,300}?#L\d[^[\]\n]{0,300}?)\](?!\()/gu;

/** One cited range in them: a path, `#L12`, and maybe `-L18` (or `-18`, `–L18`). */
const ONE = /^\s*([^#\s][^#]*?)\s*#L(\d{1,7})(?:\s*[-–—~]\s*L?(\d{1,7}))?\s*$/u;

/** Several in one pair of brackets, apart by commas or semicolons (as written in Chinese too). */
const APART = /\s*[,;，；、]\s*/u; // i18n-ignore: punctuation matched

/** An article's folder name from a path to it, as an AI may write it (`hf`, `hf/index.md`, `blog/hf/index.md`, `./hf`); null for another file. */
export function slugOfPath(path: string): string | null {
	const bare = path.trim().replace(/^\.\//u, '').replace(/^blog\//u, '').replace(/\/(?:index\.md)?$/u, '');
	return SLUG.test(bare) ? bare : null;
}

/** What one pair of brackets cites; null when any part of it is no citation (then it is other words in brackets). */
export function refsOf(inside: string): NoteRef[] | null {
	const refs: NoteRef[] = [];
	for (const part of inside.split(APART)) {
		const found = ONE.exec(part);
		if (!found) return null;
		let from = Number(found[2]);
		let to = found[3] === undefined ? from : Number(found[3]);
		if (to < from) [from, to] = [to, from];
		refs.push({ path: found[1]!, slug: slugOfPath(found[1]!), from, to });
	}
	return refs.length ? refs : null;
}

/** The citations in some words (a text node: no code or formula in it to tell apart), in order. */
export function citationsInText(text: string): NoteCitation[] {
	const found: NoteCitation[] = [];
	for (const match of text.matchAll(BRACKETS)) {
		const refs = refsOf(match[1]!);
		if (refs) found.push({ start: match.index, end: match.index + match[0].length, source: match[0], refs });
	}
	return found;
}

/**
 * Markdown with its code (fenced blocks, `spans`) and display formulas blanked out, each character a space (lines and
 * offsets kept): what is in them is not a citation, but code or a formula as written.
 */
function blankedCode(markdown: string): string {
	const lines = markdown.split('\n');
	let fence = '';
	const out = lines.map((line) => {
		const opening = /^\s{0,3}(`{3,}|~{3,}|\$\$)/u.exec(line)?.[1];
		if (fence) {
			if (opening && opening[0] === fence[0] && opening.length >= fence.length) fence = '';
			return ' '.repeat(line.length);
		}
		if (opening && !(opening === '$$' && /\$\$.*\$\$/u.test(line))) {
			fence = opening;
			return ' '.repeat(line.length);
		}
		return line;
	});
	// Code spans: a run of backticks to the next run as long (within a paragraph).
	return out.join('\n').replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/gu, (span) => span.replace(/[^\n]/gu, ' '));
}

/** The citations in an answer's Markdown, in order: not those in its code. */
export function citationsIn(markdown: string): NoteCitation[] {
	const blank = blankedCode(markdown);
	return citationsInText(blank).map((citation) => ({ ...citation, source: markdown.slice(citation.start, citation.end) }));
}

/** An answer without its citations (and the space before each), for what reads it for its words: its 要点, what to remember. */
export function withoutCitations(markdown: string): string {
	const found = citationsIn(markdown);
	if (!found.length) return markdown;
	let out = '';
	let last = 0;
	for (const citation of found) {
		out += markdown.slice(last, citation.start).replace(/[ \t]+$/u, '');
		last = citation.end;
	}
	return out + markdown.slice(last);
}

/** Lines `from`–`to`, as a chip says them: `L12–18`, `L12`. */
export function linesLabel(from: number, to: number): string {
	return from === to ? `L${from}` : `L${from}–${to}`;
}

/** Lines of an article, as a citation's card shows them (describeLines). */
export type CitedLines = {
	/** How many lines the file has. */
	total: number;
	/** The lines cited (`to` no further than the last). */
	from: number;
	to: number;
	/** The heading they are under (the nearest above, not in code or a formula); empty for none. */
	section: string;
	/** Those lines, as they are. */
	text: string;
	/** What to draw of them: those lines, and the rest of a code block or display formula they start or end in (not too many). */
	shown: string;
};

/** The most lines a card's text is widened to, to hold the whole of a block cut in two. */
const WIDEN_MOST = 40;

/** The frontmatter's last line (its closing ---), 0 for none. */
function frontmatterEnd(lines: string[]): number {
	if (lines[0]?.replace(/^﻿/u, '').trim() !== '---') return 0;
	for (let at = 1; at < lines.length; at += 1) if (/^(?:---|\.\.\.)\s*$/u.test(lines[at]!)) return at + 1;
	return 0;
}

/**
 * Lines `from`–`to` (from 1) of an article's file, with the heading they are under (as ArcMD's `Describe`): null when
 * `from` is not a line of it. `to` past the end is taken to the end.
 */
export function describeLines(source: string, from: number, to = from): CitedLines | null {
	const lines = source.replace(/\r\n?/gu, '\n').replace(/\n$/u, '').split('\n');
	const total = lines.length;
	if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > total) return null;
	const last = Math.min(Math.max(to, from), total);
	const body = frontmatterEnd(lines);
	// Each line's fence (the line it was opened on, from 1), and the heading above it.
	let fence = '';
	let opened = 0;
	let section = '';
	const openedAt: number[] = Array(total + 2).fill(0);
	for (let at = body; at < total; at += 1) {
		const line = lines[at]!;
		const marker = /^\s{0,3}(`{3,}|~{3,}|\$\$)/u.exec(line)?.[1];
		if (fence) {
			openedAt[at + 1] = opened;
			if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = '';
			continue;
		}
		if (marker && !(marker === '$$' && /\$\$.*\$\$/u.test(line))) {
			fence = marker;
			opened = at + 1;
			openedAt[at + 1] = opened;
			continue;
		}
		if (at + 1 <= from) {
			const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/u.exec(line);
			if (heading?.[2]) section = heading[2].replace(/[*_`]/gu, '').trim();
		}
	}
	// Widened to the whole of a code block or formula the lines begin or end within.
	let start = from;
	let end = last;
	if (openedAt[from]) start = openedAt[from]!;
	if (openedAt[last]) {
		let closing = last;
		while (closing < total && openedAt[closing + 1] === openedAt[last]) closing += 1;
		end = closing;
	}
	if (end - start + 1 > WIDEN_MOST) {
		start = from;
		end = last;
	}
	return {
		total,
		from,
		to: last,
		section: from <= body ? '' : section,
		text: lines.slice(from - 1, last).join('\n'),
		shown: lines.slice(start - 1, end).join('\n'),
	};
}
