import type { ConversationItem, ToolContent, ToolDigest } from '@blog/agent-protocol/conversation.ts';

/**
 * A long conversation as a page that does not need all of it (a phone, an iPad): the latest page of its items, an
 * earlier one when asked, and the long outputs and inputs of its tool calls as digests, read whole when one is opened.
 *
 * After Kettu (third_party/Kettu, AGPL-3.0): the page's bounds as its `src/agent-host/threads/model.ts` (`pageStart`)
 * draws them, the digests and the counting of a diff's lines as its `src/agent-host/threads/digest.ts`.
 */

/** A page reaches back at least this many items, then on to the start of their turn... */
export const PAGE_ITEMS = 60;
/** ...unless that turn is longer than this, which is then cut. */
export const PAGE_LIMIT = 500;
/** An output this long or shorter (UTF-8 bytes) stays whole. */
export const DIGEST_OUTPUT_BYTES = 1024;
/** An input this long or shorter stays whole: nearly every command. */
export const DIGEST_INPUT_BYTES = 2 * 1024;
/** A diff whose old and new text are together this long or shorter stays whole: most edits. */
export const DIGEST_DIFF_BYTES = 8 * 1024;
/** The steps comparing a diff's lines may take (a few milliseconds), before its counts are null. */
export const DIFF_WORK = 2_000_000;

export type Page = { items: ConversationItem[]; older: string | null };

/** Where a turn begins: what the author said (not a steer said into a turn going on). */
const opensTurn = (item: ConversationItem) => item.kind === 'user' && !item.steer;

/** The index the page that ends before index `end` begins at. */
export function pageStart(items: readonly ConversationItem[], end: number): number {
	let start = Math.max(0, end - PAGE_ITEMS);
	while (start > 0 && !opensTurn(items[start])) start -= 1;
	return Math.max(start, end - PAGE_LIMIT);
}

/** The page of items before the one with the id `before` (the latest without it); null if there is no such item. */
export function pageBefore(items: readonly ConversationItem[], before: string | null = null, { digests = false } = {}): Page | null {
	const end = before === null ? items.length : items.findIndex((item) => item.id === before);
	if (end < 0) return null;
	const start = pageStart(items, end);
	const page = items.slice(start, end);
	return { items: digests ? page.map(digestItem) : page, older: start > 0 ? items[start].id : null };
}

const bytes = (text: string) => Buffer.byteLength(text);

/** A tool call with its long outputs and inputs as a digest (`digest`), their text left out; any other item as it is. */
export function digestItem(item: ConversationItem): ConversationItem {
	// One going on streams its output; one asked about is answered from what it shows.
	if (item.kind !== 'tool' || item.status === 'pending' || item.status === 'in_progress') return item;
	const digest: ToolDigest = {};
	let content: ToolContent[] | null = null;
	item.content.forEach((entry, at) => {
		if (entry.type === 'content' && typeof entry.content.text === 'string') {
			const size = bytes(entry.content.text);
			if (size <= DIGEST_OUTPUT_BYTES) return;
			(digest.content ??= []).push({ at, of: 'text', bytes: size, lines: lineCount(entry.content.text) });
			(content ??= [...item.content])[at] = { type: 'content', content: { ...entry.content, text: '' } };
		} else if (entry.type === 'diff') {
			const size = bytes(entry.oldText ?? '') + bytes(entry.newText);
			if (size <= DIGEST_DIFF_BYTES) return;
			(digest.content ??= []).push({ at, of: 'diff', path: entry.path, bytes: size, ...diffCounts(entry.oldText ?? null, entry.newText) });
			(content ??= [...item.content])[at] = { ...entry, oldText: entry.oldText == null ? entry.oldText : '', newText: '' };
		}
	});
	const output = item.output ?? '';
	if (bytes(output) > DIGEST_OUTPUT_BYTES) digest.output = { bytes: bytes(output), lines: lineCount(output) };
	const input = item.rawInput == null ? '' : typeof item.rawInput === 'string' ? item.rawInput : JSON.stringify(item.rawInput);
	if (bytes(input) > DIGEST_INPUT_BYTES) digest.rawInput = { bytes: bytes(input), lines: lineCount(input) };
	const rawOutput = item.rawOutput == null ? '' : typeof item.rawOutput === 'string' ? item.rawOutput : JSON.stringify(item.rawOutput);
	if (bytes(rawOutput) > DIGEST_OUTPUT_BYTES) digest.rawOutput = { bytes: bytes(rawOutput) };
	if (!digest.content && !digest.output && !digest.rawInput && !digest.rawOutput) return item;
	return {
		...item,
		content: content ?? item.content,
		...(digest.output ? { output: '' } : {}),
		...(digest.rawInput ? { rawInput: null } : {}),
		...(digest.rawOutput ? { rawOutput: undefined } : {}),
		digest,
	};
}

/** A text's lines, a final line break ending the last rather than starting another. */
function lines(text: string): string[] {
	if (text === '') return [];
	const all = text.split('\n');
	if (all.at(-1) === '') all.pop();
	return all;
}

function lineCount(text: string): number {
	if (text === '') return 0;
	let count = text.endsWith('\n') ? 0 : 1;
	for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) count += 1;
	return count;
}

/** The lines a change adds and removes; null for both when comparing them takes too long. */
export function diffCounts(oldText: string | null, newText: string): { added: number | null; removed: number | null } {
	const after = lines(newText);
	if (oldText === null) return { added: after.length, removed: 0 };
	const before = lines(oldText);
	let start = 0;
	while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
	let end = 0;
	while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
	const a = before.slice(start, before.length - end);
	const b = after.slice(start, after.length - end);
	const distance = editDistance(a, b);
	if (distance === null) return { added: null, removed: null };
	const common = (a.length + b.length - distance) / 2;
	return { added: b.length - common, removed: a.length - common };
}

/** The fewest lines to remove and add to turn `a` into `b` (Myers' O(ND)); null past DIFF_WORK steps. */
function editDistance(a: readonly string[], b: readonly string[]): number | null {
	const n = a.length;
	const m = b.length;
	if (n === 0 || m === 0) return n + m;
	const max = n + m;
	const offset = max + 1;
	// The furthest x reached on each diagonal k = x - y, at index offset + k.
	const reach = new Int32Array(2 * max + 3);
	let work = 0;
	for (let d = 0; d <= max; d += 1) {
		for (let k = -d; k <= d; k += 2) {
			const down = k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1]);
			const from = down ? reach[offset + k + 1] : reach[offset + k - 1] + 1;
			let x = from;
			let y = x - k;
			while (x < n && y < m && a[x] === b[y]) {
				x += 1;
				y += 1;
			}
			work += 1 + x - from;
			reach[offset + k] = x;
			if (x >= n && y >= m) return d;
		}
		if (work > DIFF_WORK) return null;
	}
	return max;
}
