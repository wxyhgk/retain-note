/**
 * What a stretch of work going on says it is doing, in a line: the thought being written (its latest heading or bold
 * line, else the first line of its latest paragraph that is whole), a tool call (what it was asked, by the first of its
 * arguments that says it). And a thought's line folded (what it is about).
 *
 * Ported from opencode (MIT, Copyright (c) 2025 opencode): `reasoningHeading` and `cleanHeading` of
 * packages/session-ui/src/timeline/projection.ts; and from DeepSeek Harness (MIT, Copyright (c) 2026 DeepSeek):
 * `liveReasoningDetail`, `normalizeLiveToolText` and the argument order of
 * packages/client/ui-chat/src/client/conversation-nodes/process-activity.ts, `latestCompletedParagraphFirstLine` of
 * packages/client/ui-chat/src/client/chat/ReasoningRow.tsx. See THIRD_PARTY_NOTICES.md.
 */

/** How long a line of it is at most, in characters as seen (an emoji, a letter with its accents: one). */
export const LIVE_DETAIL_MAX = 160;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** `text` on one line (its spaces and line breaks one space), cut to `LIVE_DETAIL_MAX` with … */
export function oneLine(text: string, max = LIVE_DETAIL_MAX): string {
	const normalized = text.replace(/\s+/gu, ' ').trim();
	if (normalized.length <= max) return normalized;
	const characters: string[] = [];
	for (const { segment } of GRAPHEMES.segment(normalized)) {
		if (characters.length === max) return `${characters.slice(0, max - 1).join('').trimEnd()}…`;
		characters.push(segment);
	}
	return normalized;
}

/** A heading as said: its code, links and emphasis marks left out. */
function cleanHeading(value: string): string {
	return value
		.replace(/`([^`]+)`/gu, '$1')
		.replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
		.replace(/[*_~]+/gu, '')
		.trim();
}

type HeadingMatch = { index: number; value: string };

function lastHeading(markdown: string, pattern: RegExp, transform?: (value: string) => string): HeadingMatch | undefined {
	let best: HeadingMatch | undefined;
	for (const match of markdown.matchAll(pattern)) {
		const raw = match[1] ?? match[2] ?? '';
		const value = cleanHeading(transform ? transform(raw) : raw);
		if (value) best = { index: match.index, value };
	}
	return best;
}

/**
 * The latest heading in a thought (`## 读文件`, `<h2>`, a line that is all **bold**, a setext heading), with where it is;
 * none, undefined. As opencode names a thought being written.
 */
export function latestHeading(text: string): HeadingMatch | undefined {
	const markdown = text.replace(/\r\n?/gu, '\n');
	const html = lastHeading(markdown, /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/giu, (value) => value.replace(/<[^>]+>/gu, ' '));
	const atx = lastHeading(markdown, /^\s{0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/gmu);
	const setext = lastHeading(markdown, /^([^\n]+)\n(?:=+|-+)\s*$/gmu);
	const strong = lastHeading(markdown, /^\s*(?:\*\*((?:(?!\*\*).)+)\*\*|__((?:(?!__).)+)__)\s*$/gmu);
	const latest = [html, atx, strong].reduce<HeadingMatch | undefined>((best, current) => (!best || (current && current.index >= best.index) ? current : best), undefined);
	return latest ?? setext;
}

/** The heading of a thought, if it has one (opencode's `reasoningHeading`). */
export function reasoningHeading(text: string): string | undefined {
	return latestHeading(text)?.value;
}

/**
 * The first line of the latest paragraph whose first line is written to its end (a line break after it), with where it
 * begins: as a thought is written, it moves on a paragraph at a time, not a word at a time.
 */
function latestWholeFirstLine(text: string): HeadingMatch | undefined {
	let found: HeadingMatch | undefined;
	let start = 0;
	const separator = /\r?\n(?:[\t ]*\r?\n)+/gu;
	while (true) {
		const next = separator.exec(text);
		const end = next === null ? text.length : next.index + next[0].indexOf('\n');
		const newline = text.indexOf('\n', start);
		if (newline !== -1 && newline <= end) {
			const line = text.slice(start, newline).trim();
			if (line) found = { index: start, value: line };
		}
		if (next === null) return found;
		start = next.index + next[0].length;
	}
}

/**
 * What a thought is about, in a line: while it is written, its latest heading or the first line of its latest whole
 * paragraph, whichever comes later in it; written, its heading, else its first line. `**` and the like left out; '' when
 * there is nothing yet to say.
 */
export function thoughtLine(text: string, writing: boolean): string {
	const heading = latestHeading(text);
	if (writing) {
		const line = latestWholeFirstLine(text);
		const later = heading && (!line || heading.index >= line.index) ? heading.value : line ? cleanHeading(line.value.replace(/^\s{0,3}#{1,6}[ \t]+/u, '')) : '';
		return oneLine(later);
	}
	if (heading) return oneLine(heading.value);
	const first = text.trim().split('\n')[0] ?? '';
	return oneLine(cleanHeading(first.replace(/^\s{0,3}#{1,6}[ \t]+/u, '')));
}

/** The arguments of a tool call that say what it does, the first of them there said (DeepSeek Harness's order). */
const DETAIL_KEYS = [
	'title', 'description', 'objective', 'task', 'task_name', 'name', 'question', 'questions', 'prompt', 'message',
	'command', 'cmd', 'queries', 'query', 'pattern', 'url', 'uri', 'file_path', 'path', 'target', 'action', 'status',
] as const;
/** Those that are a file's path: said within the conversation's folder. */
const PATH_KEYS = new Set<string>(['file_path', 'path', 'target']);

function detailOf(value: unknown): string {
	if (typeof value === 'string') return value;
	if (Array.isArray(value)) {
		if (value.every((each) => typeof each === 'string')) return value.join(', ');
		// Questions: the first one asked.
		for (const each of value) {
			const question = each && typeof each === 'object' ? (each as { question?: unknown }).question : undefined;
			if (typeof question === 'string' && question.trim()) return question;
		}
	}
	return '';
}

/**
 * What a tool call does, in a line, from what it was asked (its raw input): the first of DETAIL_KEYS it has with
 * something in it; a path as within `relative`; a command without its leading `cd <folder> &&`. Null: none of them.
 */
export function toolDetail(input: unknown, relative: (path: string) => string = (path) => path): { key: string; text: string } | null {
	if (!input || typeof input !== 'object') return null;
	for (const key of DETAIL_KEYS) {
		if (!(key in input)) continue;
		let text = detailOf((input as Record<string, unknown>)[key]);
		if (!text.trim()) continue;
		if (PATH_KEYS.has(key)) text = relative(text);
		if (key === 'command' || key === 'cmd') text = text.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*/u, '');
		return { key, text: oneLine(text) };
	}
	return null;
}
