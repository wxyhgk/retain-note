import { alignBodyBlocks } from './merge.ts';
import { parseMarkdownBodyBlocks, parseRetainNoteDocument } from './parse.ts';
import type { MarkdownBlockSlice } from './types.ts';

/**
 * Which lines of an article's file the editor's selection is, for telling
 * someone else (an AI in the terminal) what to look at. The editor marks
 * the selected blocks with a paragraph holding `SELECTION_START` before
 * them and one holding `SELECTION_END` after, and writes the whole as
 * Markdown; its blocks are lined up with the file's as a save lines them
 * up, and the file's blocks between the marks are the lines.
 */

export const SELECTION_START = 'RETAINNOTESELECTIONSTARTMARK';
export const SELECTION_END = 'RETAINNOTESELECTIONENDMARK';

export type SourceLines = {
	/** The first line, counting from 1, in the whole file (properties and all). */
	start: number;
	/** The last line. */
	end: number;
	/** Those lines, as they are in the file. */
	text: string;
};

function lineAt(source: string, offset: number): number {
	let line = 1;
	for (let index = source.indexOf('\n'); index !== -1 && index < offset; index = source.indexOf('\n', index + 1)) line += 1;
	return line;
}

/** The lines of `source` the marks in `marked` (the editor's body, as Markdown) stand around; null when they cannot be told. */
export function sourceLinesOf(source: string, marked: string): SourceLines | null {
	const blocks = parseRetainNoteDocument(source).body.blocks.filter((block) => block.kind !== 'whitespace');
	const edited = parseMarkdownBodyBlocks(marked);
	const first = edited.findIndex((block) => block.raw.includes(SELECTION_START));
	const last = edited.findIndex((block) => block.raw.includes(SELECTION_END));
	if (first < 0 || last <= first || !blocks.length) return null;
	const aligned = alignBodyBlocks(blocks, edited);
	const inside = aligned.slice(first + 1, last).filter((index): index is number => index !== null);
	// Changed blocks among them match none of the file's: the file's blocks between the kept neighbours stand for them.
	const before = aligned.slice(0, first).filter((index): index is number => index !== null).at(-1) ?? -1;
	const after = aligned.slice(last + 1).find((index): index is number => index !== null) ?? blocks.length;
	const from = Math.min(inside[0] ?? before + 1, before + 1);
	const to = Math.max(inside.at(-1) ?? after - 1, after - 1);
	if (from > to || from < 0 || to >= blocks.length) return null;
	let startOffset = blocks[from]!.start;
	let endOffset = blocks[to]!.end;
	// The blocks' blank lines around them are not theirs.
	while (startOffset < endOffset && /\s/u.test(source[startOffset]!)) startOffset += 1;
	while (endOffset > startOffset && /\s/u.test(source[endOffset - 1]!)) endOffset -= 1;
	return { start: lineAt(source, startOffset), end: lineAt(source, endOffset), text: source.slice(startOffset, endOffset) };
}

/**
 * The other way (a citation of an article's lines gone to, @blog/document/note-citations.ts): which of the editor's top-level
 * blocks show lines `from`–`to` of `source`, the file, by lining the file's blocks up with the editor's as a save does.
 * `shown` is each top-level block's Markdown, as the editor writes it by itself; the indexes of those that hold the
 * lines, first to last; null when none can be told (the lines are its properties, or past its end).
 *
 * A blank line between blocks is the next block's (as ArcMD's `Locate`, MIT). A block of the file the editor has
 * changed matches none of its blocks: those between the kept neighbours stand for it.
 */
export function shownBlocksOf(source: string, from: number, to: number, shown: readonly string[]): { first: number; last: number } | null {
	const document = parseRetainNoteDocument(source);
	const blocks = document.body.blocks.filter((block) => block.kind !== 'whitespace');
	if (!blocks.length || !shown.length) return null;
	const lineOf = (offset: number) => lineAt(source, offset);
	const spans = blocks.map((block) => {
		let end = block.end;
		while (end > block.start && /\s/u.test(source[end - 1]!)) end -= 1;
		let start = block.start;
		while (start < end && /\s/u.test(source[start]!)) start += 1;
		return { from: lineOf(start), to: lineOf(end) };
	});
	// Its properties: no block shows them.
	if (to < lineOf(document.body.start)) return null;
	const wantedFirst = spans.findIndex((span) => span.to >= from);
	if (wantedFirst < 0) return null;
	let wantedLast = spans.findLastIndex((span) => span.from <= to);
	if (wantedLast < wantedFirst) wantedLast = wantedFirst;
	// Each block the editor shows, as blocks of Markdown (one, nearly always), and whose they are.
	const edited: MarkdownBlockSlice[] = [];
	const owner: number[] = [];
	shown.forEach((markdown, index) => {
		for (const block of parseMarkdownBodyBlocks(markdown)) {
			if (block.kind === 'whitespace') continue;
			edited.push(block);
			owner.push(index);
		}
	});
	const aligned = alignBodyBlocks(blocks, edited);
	const holding = aligned.flatMap((original, at) => (original !== null && original >= wantedFirst && original <= wantedLast ? [owner[at]!] : []));
	if (holding.length) return { first: Math.min(...holding), last: Math.max(...holding) };
	// Changed since: the editor's blocks between the last kept before and the first kept after.
	const before = aligned.findLastIndex((original) => original !== null && original < wantedFirst);
	const after = aligned.findIndex((original) => original !== null && original > wantedLast);
	const first = before < 0 ? 0 : owner[before]! + 1;
	const last = after < 0 ? shown.length - 1 : owner[after]! - 1;
	if (first > last) return { first: Math.min(first, shown.length - 1), last: Math.min(first, shown.length - 1) };
	return { first, last };
}
