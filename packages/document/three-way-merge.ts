/*
 * Three-way merge: an article as it was (base), as the author has it (mine: the editor) and as it is now on disk
 * (theirs: an AI, the terminal, another editor wrote it), merged where they changed different places, and the places
 * both changed differently told apart, to be chosen between.
 *
 * Ported from ArcMD (https://github.com/Ciao1019/ArcMD), internal/merge/threeway.go: NewSession (chunks:
 * unchanged, left-only, right-only, both-same, conflict; when there is no base, the lines both sides have in common
 * stand for it), ApplyNonConflicting, matchAnchors, lcsLines. MIT License, Copyright (c) 2026 ArcMD contributors
 * (see THIRD_PARTY_NOTICES.md).
 *
 * ArcMD merges lines. An article is merged by its Markdown blocks instead (markdownUnits): a paragraph, a heading, a
 * fenced code block, a display formula, a table, a quote is one unit, a list one unit per item. Line by line, two
 * changes to one paragraph's soft-wrapped lines would be merged into a paragraph neither wrote, and a fence or a
 * `$$` line taken from one side and not the other would turn the rest of the article into code; by blocks, a merge
 * boundary is always between blocks, and a change to the same block from both sides is a conflict to choose on.
 */

import { knownBodyBlocks } from './merge.ts';
import { parseMarkdownBodyBlocks, parseRetainNoteDocument, reparseBodyBlocks } from './parse.ts';
import { replaceRetainNoteDocumentBody } from './serialize.ts';
import { commonLengths } from './text-diff.ts';
import type { MarkdownBlockSlice } from './types.ts';

/** How a stretch of the three versions changed: not at all, only on one side, the same on both, or differently on each. */
export type ChunkKind = 'unchanged' | 'mine' | 'theirs' | 'both-same' | 'conflict';

/** One stretch, aligned across the three versions. */
export type Chunk<T> = { kind: ChunkKind; base: T[]; mine: T[]; theirs: T[] };

/** Beyond this many cells (units × units), the changed middle is not matched (as ArcMD): all of it one stretch. */
const MAX_CELLS = 4_000_000;

/**
 * For each item of `a`, the index of the item of `b` it is matched with (the longest common subsequence, by `key`),
 * or -1. The common head and tail first: most changes touch a few places.
 */
export function matchAnchors(a: readonly string[], b: readonly string[]): number[] {
	const match = new Array<number>(a.length).fill(-1);
	if (!a.length || !b.length) return match;
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) {
		match[head] = head;
		head += 1;
	}
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
		match[a.length - 1 - tail] = b.length - 1 - tail;
		tail += 1;
	}
	const ma = a.slice(head, a.length - tail);
	const mb = b.slice(head, b.length - tail);
	if (!ma.length || !mb.length || ma.length * mb.length > MAX_CELLS) return match;
	const table = commonLengths(ma, mb);
	const width = mb.length + 1;
	let i = 0;
	let j = 0;
	while (i < ma.length && j < mb.length) {
		if (ma[i] === mb[j]) {
			match[head + i] = head + j;
			i += 1;
			j += 1;
		} else if (table[i * width + j + 1]! >= table[(i + 1) * width + j]!) j += 1;
		else i += 1;
	}
	return match;
}

const sameKeys = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((key, index) => key === b[index]);

/** A place one side changed: base units [b0, b1) became that side's [s0, s1). */
type Hunk = { side: 'mine' | 'theirs'; b0: number; b1: number; s0: number; s1: number };

/**
 * Where a side differs from the base, from the base's units matched in it (matchAnchors). A stretch of n units
 * replaced by n is n changes, one unit each (a paragraph edited is that paragraph): the other side may have changed
 * one of the n, and only that one is then a conflict.
 */
function hunksOf(side: Hunk['side'], match: readonly number[], length: number): Hunk[] {
	const hunks: Hunk[] = [];
	let [b0, s0] = [0, 0];
	for (let b = 0; b <= match.length; b += 1) {
		const s = b < match.length ? match[b]! : length;
		if (s < 0) continue;
		if (b > b0 || s > s0) {
			if (b - b0 === s - s0) for (let k = 0; k < b - b0; k += 1) hunks.push({ side, b0: b0 + k, b1: b0 + k + 1, s0: s0 + k, s1: s0 + k + 1 });
			else hunks.push({ side, b0, b1: b, s0, s1: s });
		}
		[b0, s0] = [b + 1, s + 1];
	}
	return hunks;
}

/**
 * The three versions in stretches (after ArcMD's NewSession): the units unchanged on all three, and between them what
 * changed, by whom. Units are compared by `key`. Without a base (`base` empty, both others not), the units mine and
 * theirs have in common stand for it, so what they share is not one big conflict.
 *
 * Unlike ArcMD (and diff3), changes that only touch (the author's to a paragraph, the disk's to the next) are not a
 * conflict: only changes to the same base units, or two insertions at one place, are.
 */
export function mergeChunks<T>(base: readonly T[], mine: readonly T[], theirs: readonly T[], key: (unit: T) => string): Chunk<T>[] {
	let baseUnits = [...base];
	const mineKeys = mine.map(key);
	const theirKeys = theirs.map(key);
	if (!baseUnits.length && mine.length && theirs.length) {
		const common = matchAnchors(mineKeys, theirKeys);
		baseUnits = mine.filter((_, index) => common[index]! >= 0);
	}
	const baseKeys = baseUnits.map(key);
	const hunks = [...hunksOf('mine', matchAnchors(baseKeys, mineKeys), mine.length), ...hunksOf('theirs', matchAnchors(baseKeys, theirKeys), theirs.length)].sort(
		(x, y) => x.b0 - y.b0 || x.b1 - y.b1,
	);

	// Hunks in groups: overlapping in the base, or inserting at the same place.
	const groups: Array<{ b0: number; b1: number; hunks: Hunk[] }> = [];
	for (const hunk of hunks) {
		const group = groups.at(-1);
		const overlaps = group && hunk.b0 < group.b1 && group.b0 < hunk.b1;
		const sameInsertion = group && group.b0 === group.b1 && hunk.b0 === hunk.b1 && hunk.b0 === group.b0;
		if (group && (overlaps || sameInsertion)) {
			group.b1 = Math.max(group.b1, hunk.b1);
			group.hunks.push(hunk);
		} else groups.push({ b0: hunk.b0, b1: hunk.b1, hunks: [hunk] });
	}

	const chunks: Chunk<T>[] = [];
	// Where each side is, as the base is walked.
	let [pb, pm, pt] = [0, 0, 0];
	const unchanged = (to: number) => {
		if (to <= pb) return;
		const run = to - pb;
		chunks.push({ kind: 'unchanged', base: baseUnits.slice(pb, to), mine: mine.slice(pm, pm + run), theirs: theirs.slice(pt, pt + run) });
		[pb, pm, pt] = [to, pm + run, pt + run];
	};
	for (const group of groups) {
		unchanged(group.b0);
		const size = (side: Hunk['side']) => group.hunks.filter((hunk) => hunk.side === side).reduce((sum, hunk) => sum + (hunk.s1 - hunk.s0) - (hunk.b1 - hunk.b0), group.b1 - group.b0);
		const chunk = { base: baseUnits.slice(group.b0, group.b1), mine: mine.slice(pm, pm + size('mine')), theirs: theirs.slice(pt, pt + size('theirs')) };
		const [byMine, byTheirs] = [group.hunks.some((hunk) => hunk.side === 'mine'), group.hunks.some((hunk) => hunk.side === 'theirs')];
		const kind: ChunkKind = !byTheirs ? 'mine' : !byMine ? 'theirs' : sameKeys(chunk.mine.map(key), chunk.theirs.map(key)) ? 'both-same' : 'conflict';
		chunks.push({ kind, ...chunk });
		[pb, pm, pt] = [group.b1, pm + chunk.mine.length, pt + chunk.theirs.length];
	}
	unchanged(baseUnits.length);
	return chunks;
}

/** What is taken where both changed the same place differently: the author's, the disk's, or both (the author's first). */
export type Choice = 'mine' | 'theirs' | 'both';

/** A Markdown unit: a top-level block, or a list's item; where it came from, to join it to what follows as written. */
export type MarkdownUnit = {
	/** What it says, for comparing: its text without the blank lines round it. */
	key: string;
	/** Its text as written, the line breaks after it too. */
	text: string;
	/** A list's item: what goes between its list's items (a line break, or a blank line for a loose list); else null. */
	inner: string | null;
	/** Which version it is from (0 base, 1 mine, 2 theirs) and where in it. */
	from: number;
	at: number;
};

const keyOf = (text: string): string => text.replace(/\r\n?/gu, '\n').replace(/^\n+/u, '').trimEnd();
const breaksAtEnd = (text: string): string => /(?:\r?\n)*$/u.exec(text)![0];

/** A line that starts a list's item, at the left (an item's own content is indented under it). */
const ITEM_START = /^(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/u;

/** A list's text in its items, each with what follows it up to the next. */
function listItems(text: string): string[] {
	const items: string[] = [];
	let at = 0;
	let start = 0;
	for (const line of text.split(/(?<=\n)/u)) {
		if (at > start && ITEM_START.test(line) && text.slice(start, at).trim()) {
			items.push(text.slice(start, at));
			start = at;
		}
		at += line.length;
	}
	items.push(text.slice(start));
	return items;
}

/**
 * A Markdown body in the units it is merged by: its top-level blocks (a fenced code block, a display formula, a
 * table, whole), a list in its items; each with the line breaks after it, the first with what is before it too.
 * Joined in order they are the body as written.
 */
export function markdownUnits(body: string, from = 0, blocks: readonly MarkdownBlockSlice[] = parseMarkdownBodyBlocks(body)): MarkdownUnit[] {
	if (!blocks.length) return body.trim() ? [{ key: keyOf(body), text: body, inner: null, from, at: 0 }] : [];
	const units: MarkdownUnit[] = [];
	blocks.forEach((block, index) => {
		const text = body.slice(index ? block.start : 0, blocks[index + 1]?.start ?? body.length);
		if (block.kind !== 'list') {
			units.push({ key: keyOf(text), text, inner: null, from, at: units.length });
			return;
		}
		const items = listItems(text);
		const inner = items.length > 1 ? breaksAtEnd(items[0]!) || '\n' : '\n';
		for (const item of items) units.push({ key: keyOf(item), text: item, inner, from, at: units.length });
	});
	return units;
}

/**
 * Units joined: as written where they follow each other in one version; else with what they need between them (a
 * list's own break between its items, a blank line between blocks).
 */
function joinUnits(units: readonly MarkdownUnit[], newlineAtEnd: boolean): string {
	let out = '';
	units.forEach((unit, index) => {
		let text = unit.text;
		const next = units[index + 1];
		if (next && !(next.from === unit.from && next.at === unit.at + 1)) {
			const breaks = breaksAtEnd(text);
			const content = text.slice(0, text.length - breaks.length);
			text = content + (unit.inner !== null && next.inner !== null ? unit.inner : breaks.split('\n').length > 2 ? breaks : '\n\n');
		}
		out += text;
	});
	out = out.replace(/(?:\r?\n)+$/u, '');
	return out && newlineAtEnd ? `${out}\n` : out;
}

/** A conflict, as shown to be chosen on: each side's text (and the base's), without the blank lines round it. */
export type Conflict = { base: string; mine: string; theirs: string };

/** A three-way merge of Markdown bodies, by units (markdownUnits). */
export type BodyMerge = {
	chunks: Chunk<MarkdownUnit>[];
	/** The stretches both changed differently, in order. */
	conflicts: Conflict[];
	/** How many places only the disk changed (or both alike): what came in. */
	incoming: number;
	/**
	 * The merged body: every change only one side made (and both made alike) taken; each conflict as chosen (in
	 * order; the author's, when not given).
	 */
	result(choices?: readonly Choice[]): string;
	/** As result(), with what only the disk changed left out: the author's body with the conflicts as chosen. */
	withoutIncoming(choices?: readonly Choice[]): string;
};

const textOf = (units: readonly MarkdownUnit[]): string => joinUnits(units, false);

/**
 * The last body on disk merged, and its blocks: the next change on disk is merged from it, and the author's body and
 * the one on disk are cut again only round where they differ from it (a long article's thousands of blocks are not
 * parsed three times at every change).
 */
let lastTheirs: { body: string; blocks: MarkdownBlockSlice[] } | null = null;

/** Merges three Markdown bodies: as it was, as the author has it, as it is on disk. */
export function mergeMarkdown(base: string, mine: string, theirs: string): BodyMerge {
	// The base is mostly the body the editor's edits are merged with (merge.ts knows its blocks), or the last merged.
	const known = [...knownBodyBlocks(), ...(lastTheirs ? [lastTheirs] : [])];
	const nearest = known.find((entry) => entry.body === base) ?? known.at(-1);
	const baseBlocks = nearest ? reparseBodyBlocks(nearest, base) : parseMarkdownBodyBlocks(base);
	const near = { body: base, blocks: baseBlocks };
	const [mineBlocks, theirBlocks] = [reparseBodyBlocks(near, mine), reparseBodyBlocks(near, theirs)];
	lastTheirs = { body: theirs, blocks: theirBlocks };
	const chunks = mergeChunks(markdownUnits(base, 0, baseBlocks), markdownUnits(mine, 1, mineBlocks), markdownUnits(theirs, 2, theirBlocks), (unit) => unit.key);
	const newlineAtEnd = /\n$/u.test(mine) || (!mine && /\n$/u.test(theirs));
	const conflicts = chunks.filter((chunk) => chunk.kind === 'conflict').map((chunk) => ({ base: textOf(chunk.base), mine: textOf(chunk.mine), theirs: textOf(chunk.theirs) }));
	const assemble = (choices: readonly Choice[], incoming: boolean): string => {
		let conflict = 0;
		const units = chunks.flatMap((chunk) => {
			switch (chunk.kind) {
				case 'theirs':
					return incoming ? chunk.theirs : chunk.mine;
				case 'conflict': {
					const choice = choices[conflict++] ?? 'mine';
					return choice === 'theirs' ? chunk.theirs : choice === 'both' ? [...chunk.mine, ...chunk.theirs] : chunk.mine;
				}
				default:
					return chunk.mine;
			}
		});
		return joinUnits(units, newlineAtEnd);
	};
	return {
		chunks,
		conflicts,
		incoming: chunks.filter((chunk) => chunk.kind === 'theirs').length,
		result: (choices = []) => assemble(choices, true),
		withoutIncoming: (choices = []) => assemble(choices, false),
	};
}

/** A three-way merge of whole articles: their properties (frontmatter) and their bodies. */
export type SourceMerge = BodyMerge & {
	/**
	 * Whose properties are taken: one side changed them, that side's; both changed them differently, the disk's
	 * ('theirs-over-mine': the author's are not taken, and should be kept elsewhere, in the history).
	 */
	properties: 'same' | 'mine' | 'theirs' | 'theirs-over-mine';
	/** The merged body, in the article (with the properties taken). */
	source(choices?: readonly Choice[]): string;
	/** The body withoutIncoming(), in the article with the same properties as source(). */
	sourceWithoutIncoming(choices?: readonly Choice[]): string;
};

/** Merges three versions of an article's file. */
export function mergeSources(base: string, mine: string, theirs: string): SourceMerge {
	const [b, m, t] = [base, mine, theirs].map(parseRetainNoteDocument) as [ReturnType<typeof parseRetainNoteDocument>, ReturnType<typeof parseRetainNoteDocument>, ReturnType<typeof parseRetainNoteDocument>];
	const head = (document: typeof b) => document.preambleRaw + (document.frontmatter?.raw ?? '');
	const [hb, hm, ht] = [head(b), head(m), head(t)];
	const properties = hm === ht ? (hm === hb ? 'same' : 'mine') : hm === hb ? 'theirs' : ht === hb ? 'mine' : 'theirs-over-mine';
	const document = properties === 'mine' || properties === 'same' ? m : t;
	const body = mergeMarkdown(b.body.raw, m.body.raw, t.body.raw);
	return {
		...body,
		properties,
		source: (choices) => replaceRetainNoteDocumentBody(document, body.result(choices)),
		sourceWithoutIncoming: (choices) => replaceRetainNoteDocumentBody(document, body.withoutIncoming(choices)),
	};
}
