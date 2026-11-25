/**
 * What the AI panel shows of a tool call's output, and of the changes it made: pure. Terminal colour codes taken out
 * (the pattern from ansi-regex 6.3.0, MIT, Copyright (c) Sindre Sorhus, as opencode's
 * packages/session-ui/src/tools/ansi.ts has it), links found in it (opencode's link-segments.ts, MIT, Copyright (c)
 * 2025 opencode), how many lines an edit added and took away, and what a plan's update changed (DeepSeek Harness's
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

/**
 * How many lines a change added and took away: lines in common at either end left out, then the longest run in common
 * of the rest (a plain line diff); past so many lines either side, the rest counted as all changed.
 */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
	const old = before ? before.split('\n') : [];
	const next = after.split('\n');
	let head = 0;
	while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
	let tail = 0;
	while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
	const a = old.slice(head, old.length - tail);
	const b = next.slice(head, next.length - tail);
	if (!a.length || !b.length || a.length * b.length > 4_000_000) return { added: b.length, removed: a.length };
	// The longest common subsequence, a row at a time.
	let row = new Uint32Array(b.length + 1);
	for (const line of a) {
		const nextRow = new Uint32Array(b.length + 1);
		for (let j = 0; j < b.length; j += 1) nextRow[j + 1] = line === b[j] ? row[j]! + 1 : Math.max(row[j + 1]!, nextRow[j]!);
		row = nextRow;
	}
	const common = row[b.length]!;
	return { added: b.length - common, removed: a.length - common };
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
