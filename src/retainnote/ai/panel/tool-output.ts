/**
 * What the AI panel shows of a tool call's output, and of the changes it made: pure. Terminal colour codes taken out
 * (the pattern from ansi-regex 6.3.0, MIT, Copyright (c) Sindre Sorhus, as opencode's
 * packages/session-ui/src/tools/ansi.ts has it) or read into runs of colour (ansiRuns, after Kettu's: AGPL-3.0, the
 * author allows it), links found in it (opencode's link-segments.ts, MIT, Copyright (c)
 * 2025 opencode), an edit's lines in hunks with one line around each (as opencode's
 * packages/session-ui/src/timeline-next/tools/patch.tsx shows them; the diff itself our own), and what a plan's update changed (DeepSeek Harness's
 * packages/client/ui-tool/src/client/tool/models/todo-diff-model.ts, MIT, Copyright (c) 2026 DeepSeek). See
 * THIRD_PARTY_NOTICES.md.
 */

// OSC sequences ending in BEL, ESC\ or 0x9c, and CSI and related escapes; an OSC stops at its first end, so an
// unended `ESC ]` cannot have the rest scanned again. Built from escapes (no control characters in the source).
const ESC = String.fromCharCode(0x1b);
const CSI = String.fromCharCode(0x9b);
const ST = String.fromCharCode(0x9c);
const BEL = String.fromCharCode(0x07);
const ANSI = new RegExp(`(?:${ESC}\\][^${BEL}${ESC}${ST}]*(?:${BEL}|${ESC}\\\\|${ST}))|[${ESC}${CSI}][[\\]()#;?]*(?:\\d{1,4}(?:[;:]\\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~]`, 'gu');

/** `text` without terminal colour codes and the like. */
export function stripAnsi(text: string): string {
	return text.replace(ANSI, '');
}

/** A colour a command's printing keeps: the terminal's six, as the theme's own (ai-panel.css .ai-ansi-…). */
export type AnsiColour = 'red' | 'green' | 'yellow' | 'blue' | 'magenta' | 'cyan';
/** A run of what a command printed in one look: its colour, bold, dim (none of them: plain). */
export type AnsiRun = { text: string; colour?: AnsiColour; bold?: boolean; dim?: boolean };

const COLOURS: AnsiColour[] = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'];

/**
 * The colour of a terminal's colour number (30–37 and 90–97 less 30 or 90; of the 256, the first 16): black and white
 * none, the page's ink in either theme being the one that reads; gray (bright black) dim.
 */
function colourOf(index: number): AnsiColour | 'dim' | null {
	if (index === 8) return 'dim';
	const base = index % 8;
	return index < 16 && base >= 1 && base <= 6 ? COLOURS[base - 1]! : null;
}

// From Kettu: src/renderer/src/features/session/entries/shell.ts (adapted)
/**
 * What a command printed in runs of the colours, bold and dim it set (Kettu's
 * src/renderer/src/features/session/entries/shell.ts `ansiRuns`, adapted: all six colours, not only red and green, bold
 * and dim apart from a colour, colours by number of the 256 too); backgrounds, true colours and every other escape
 * (cursor moves, titles, links) dropped. The runs' text joined is stripAnsi's.
 */
export function ansiRuns(text: string): AnsiRun[] {
	if (!text) return [];
	if (!text.includes(ESC) && !text.includes(CSI)) return [{ text }];
	const runs: AnsiRun[] = [];
	let look: Omit<AnsiRun, 'text'> = {};
	let at = 0;
	const push = (part: string) => {
		if (!part) return;
		const last = runs[runs.length - 1];
		if (last && last.colour === look.colour && last.bold === look.bold && last.dim === look.dim) last.text += part;
		else runs.push({ text: part, ...look });
	};
	for (const match of text.matchAll(ANSI)) {
		push(text.slice(at, match.index));
		at = match.index + match[0].length;
		// Only SGR (ESC [ … m) sets a look.
		const sgr = /^(?:\x1b\[|\x9b)([\d;:]*)m$/u.exec(match[0]);
		if (!sgr) continue;
		const codes = (sgr[1] || '0').split(/[;:]/u).map((code) => Number(code || 0));
		const next = { ...look };
		for (let i = 0; i < codes.length; i += 1) {
			const code = codes[i]!;
			if (code === 38 || code === 48 || code === 58) {
				// A colour by number (5;n) or by value (2;r;g;b): a foreground's of the 16 kept, any other plain; a
				// background's or an underline's skipped.
				if (code === 38) {
					const colour = codes[i + 1] === 5 ? colourOf(codes[i + 2] ?? -1) : null;
					if (colour === 'dim') next.dim = true;
					else if (colour) next.colour = colour;
					else delete next.colour;
				}
				i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
			} else if (code === 0) {
				delete next.colour;
				delete next.bold;
				delete next.dim;
			} else if (code === 1) next.bold = true;
			else if (code === 2) next.dim = true;
			else if (code === 22) {
				delete next.bold;
				delete next.dim;
			} else if (code === 39) delete next.colour;
			else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
				const colour = colourOf(code >= 90 ? code - 90 + 8 : code - 30);
				if (colour === 'dim') next.dim = true;
				else if (colour) next.colour = colour;
				else delete next.colour;
			}
		}
		look = next;
	}
	push(text.slice(at));
	return runs;
}

/** Whether `href` is an address (URL.canParse, which older WebKit lacks). */
function parses(href: string): boolean {
	try {
		new URL(href);
		return true;
	} catch {
		return false;
	}
}

/** Plain text in runs, each http(s) address one of its own with where it goes. */
export function linkSegments(text: string): Array<{ text: string; href?: string }> {
	const result: Array<{ text: string; href?: string }> = [];
	let last = 0;
	for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+/gu)) {
		// Punctuation and closing brackets after an address are almost never of it.
		const href = match[0].replace(/[),.;:!?\]]+$/u, '');
		if (!parses(href)) continue;
		if (match.index > last) result.push({ text: text.slice(last, match.index) });
		result.push({ text: href, href });
		last = match.index + href.length;
	}
	if (last < text.length) result.push({ text: text.slice(last) });
	return result;
}

/** What a command printed when it is said as one code block (```console … ```, as Claude Code says it): its inside. */
export function fencedOutput(text: string): string | null {
	const match = /^\s*(`{3,}|~{3,})[^\n`]*\n([\s\S]*?)\n?\1\s*$/u.exec(text);
	return match ? match[2]! : null;
}

/** A line of a change: kept (in both), taken away, or put in; its number in the old file and in the new (0: not in it). */
export type DiffLine = { kind: 'same' | 'removed' | 'added'; text: string; old: number; new: number };
/** A stretch of a change with the lines around it; `skipped`, how many unchanged lines come before it, not shown. */
export type DiffHunk = { skipped: number; lines: DiffLine[] };
/** A change to a file as shown: its hunks, how many lines it added and took away, whether it made or emptied the file. */
export type FileDiff = { hunks: DiffHunk[]; added: number; removed: number; created: boolean; deleted: boolean; rough: boolean; after: number };

/** Past this many cells (lines of one by lines of the other, once the ends in common are left out), not matched line by line. */
const MATCH_CELLS = 4_000_000;

/**
 * The lines of a change, each kept, taken away or put in: lines in common at either end first, then the longest run in
 * common of the rest (a plain line diff, a table of it a row at a time); past MATCH_CELLS, the middle all taken away
 * and put in again (`rough`).
 */
function diffLines(before: string, after: string): { lines: DiffLine[]; rough: boolean } {
	const a = before ? before.split('\n') : [];
	const b = after ? after.split('\n') : [];
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
	const lines: DiffLine[] = [];
	for (let at = 0; at < head; at += 1) lines.push({ kind: 'same', text: a[at]!, old: at + 1, new: at + 1 });
	const x = a.slice(head, a.length - tail);
	const y = b.slice(head, b.length - tail);
	const rough = x.length * y.length > MATCH_CELLS;
	if (!x.length || !y.length || rough) {
		x.forEach((text, at) => lines.push({ kind: 'removed', text, old: head + at + 1, new: 0 }));
		y.forEach((text, at) => lines.push({ kind: 'added', text, old: 0, new: head + at + 1 }));
	} else {
		// common[i][j]: the longest run in common of x from i and y from j; walked from the start, taking what is kept.
		const width = y.length + 1;
		const common = x.length < 65_535 && y.length < 65_535 ? new Uint16Array((x.length + 1) * width) : new Uint32Array((x.length + 1) * width);
		for (let i = x.length - 1; i >= 0; i -= 1) {
			for (let j = y.length - 1; j >= 0; j -= 1) {
				common[i * width + j] = x[i] === y[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
			}
		}
		let i = 0;
		let j = 0;
		while (i < x.length || j < y.length) {
			if (i < x.length && j < y.length && x[i] === y[j]) {
				lines.push({ kind: 'same', text: x[i]!, old: head + i + 1, new: head + j + 1 });
				i += 1;
				j += 1;
			} else if (j < y.length && (i >= x.length || common[i * width + j + 1]! >= common[(i + 1) * width + j]!)) {
				lines.push({ kind: 'added', text: y[j]!, old: 0, new: head + j + 1 });
				j += 1;
			} else {
				lines.push({ kind: 'removed', text: x[i]!, old: head + i + 1, new: 0 });
				i += 1;
			}
		}
		// Taken away before put in, in each stretch of changes (as diffs are read).
		for (let at = head; at < lines.length; ) {
			if (lines[at]!.kind === 'same') {
				at += 1;
				continue;
			}
			let end = at;
			while (end < lines.length && lines[end]!.kind !== 'same') end += 1;
			const stretch = lines.slice(at, end);
			lines.splice(at, end - at, ...stretch.filter((line) => line.kind === 'removed'), ...stretch.filter((line) => line.kind === 'added'));
			at = end;
		}
	}
	for (let at = 0; at < tail; at += 1) lines.push({ kind: 'same', text: a[a.length - tail + at]!, old: a.length - tail + at + 1, new: b.length - tail + at + 1 });
	return { lines, rough };
}

/**
 * A change to a file as opencode shows one: each stretch of changes with `context` unchanged lines around it (one, so
 * it is placed without a wall of what did not change), the unchanged lines between them left out and counted.
 */
export function fileDiff(before: string, after: string, context = 1): FileDiff {
	const { lines, rough } = diffLines(before, after);
	const changed = lines.flatMap((line, at) => (line.kind === 'same' ? [] : [at]));
	const hunks: DiffHunk[] = [];
	let shownTo = 0;
	for (let at = 0; at < changed.length; ) {
		const from = Math.max(shownTo, changed[at]! - context);
		let to = changed[at]! + 1;
		// The changes near enough that what is between them is shown with them: one hunk.
		while (at + 1 < changed.length && changed[at + 1]! - to <= context * 2) {
			at += 1;
			to = changed[at]! + 1;
		}
		to = Math.min(lines.length, to + context);
		hunks.push({ skipped: from - shownTo, lines: lines.slice(from, to) });
		shownTo = to;
		at += 1;
	}
	const added = lines.filter((line) => line.kind === 'added').length;
	const removed = lines.filter((line) => line.kind === 'removed').length;
	return { hunks, added, removed, created: !before && Boolean(after), deleted: Boolean(before) && !after, rough, after: lines.length - shownTo };
}

/** How many lines a change added and took away (fileDiff's line diff). */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
	const { added, removed } = fileDiff(before, after);
	return { added, removed };
}

export type PlanEntry = { content: string; status: 'pending' | 'in_progress' | 'completed' };
export type PlanChange = { kind: 'added' } | { kind: 'updated'; was: PlanEntry['status'] } | { kind: 'moved' } | { kind: 'removed' };

/**
 * What an update of the plan changed from the one before (by each entry's words): those added, those whose state
 * changed (what it was) or that moved, those taken out (listed after the rest); the counts of each.
 */
export function planChanges(before: PlanEntry[], now: PlanEntry[]): { entries: Array<{ entry: PlanEntry; change: PlanChange | null }>; added: number; updated: number; removed: number } {
	const was = new Map(before.map((entry) => [entry.content, entry]));
	const kept = new Set(now.map((entry) => entry.content));
	// Where each kept entry was among those kept: one elsewhere among them has moved.
	const places = new Map(before.filter((entry) => kept.has(entry.content)).map((entry, at) => [entry.content, at]));
	let place = 0;
	let added = 0;
	let updated = 0;
	const entries: Array<{ entry: PlanEntry; change: PlanChange | null }> = [];
	for (const entry of now) {
		const old = was.get(entry.content);
		was.delete(entry.content);
		if (!old) {
			added += 1;
			entries.push({ entry, change: { kind: 'added' } });
			continue;
		}
		const moved = places.get(entry.content) !== place;
		place += 1;
		if (old.status !== entry.status) {
			updated += 1;
			entries.push({ entry, change: { kind: 'updated', was: old.status } });
		} else if (moved) {
			updated += 1;
			entries.push({ entry, change: { kind: 'moved' } });
		} else entries.push({ entry, change: null });
	}
	for (const entry of was.values()) entries.push({ entry, change: { kind: 'removed' } });
	return { entries, added, updated, removed: was.size };
}
