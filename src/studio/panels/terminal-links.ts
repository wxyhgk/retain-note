/**
 * Paths and web addresses in what a terminal printed, to click (terminal.ts), after t3code's terminal-links.ts (MIT,
 * THIRD_PARTY_NOTICES.md): its patterns (a bare `name.ext` only with a `:line:col` after it, so that prose and
 * `host:port` stay words; a URL's or a Git remote's tail not a path; closing brackets and a sentence's full stop left
 * off), here without its PowerShell and TypeScript-compiler cases; a line the terminal wrapped taken whole, its columns
 * counted by the cells (a Chinese character is two).
 */

export type TerminalLinkKind = 'url' | 'path';
export type TerminalLinkMatch = { kind: TerminalLinkKind; text: string; start: number; end: number };

const URL_PATTERN = /https?:\/\/[^\s"'`<>]+/giu;
// A path begins at a segment's start: ~/ ./ ../ / , or a name with a / after it; a bare name.ext only with :line:col.
const FILE_PATH_PATTERN =
	/(?:~[\\/]|\.{1,2}[\\/]|\/)[^\s"'`<>]+|(?<![\p{L}\p{M}\p{N}._$+@-])[\p{L}\p{M}\p{N}._$+@-]+(?:(?:[\\/](?:[\p{L}\p{M}\p{N}._$+@-]|\([\p{L}\p{M}\p{N}._-]+\)(?=[\\/]))+)+|\.\p{L}[\p{L}\p{M}\p{N}_-]*(?=:\d+:\d))(?::\d+){0,2}/gu;
const QUOTED_FILE_PATH_PATTERN = /(["'`])(?<path>(?:~[\\/]|\.{1,2}[\\/]|\/|[\p{L}\p{M}\p{N}._ -]+[\\/])[^\r\n]*?|[\p{L}\p{M}\p{N}._ -]+\.[\p{L}\p{M}\p{N}_-]+(?::\d+){0,2})\1(?<position>(?::\d+){0,2})/gu;
const TRAILING_PUNCTUATION = /[.,;!?。，；！？]+$/u;
// A path's trailing colon too: compilers end `file:line:col:` with one.
const TRAILING_PATH_PUNCTUATION = /[.,;:!?。，；：！？]+$/u;
// `redis://host/0`, `file:///a.mjs`: not paths.
const SCHEME_URL_PATTERN = /(?<![A-Za-z\d+.-])[+-]?[A-Za-z][A-Za-z\d+.-]+:\/\/[^\s"'`<>]+/gu;
// `git@github.com:acme/widgets.git`: its tail not a path.
const SCP_REMOTE_PATTERN = /(?<![\w.@-])[\w.-]+@[\w.-]+:[^\s"'`<>]+/gu;

function trimClosing(value: string, kind: TerminalLinkKind): string {
	const output = value.replace(kind === 'path' ? TRAILING_PATH_PUNCTUATION : TRAILING_PUNCTUATION, '');
	let end = output.length;
	const unbalanced = (open: string, close: string) => {
		if (output[end - 1] !== close) return;
		let excess = output.split(close).length - output.split(open).length;
		while (excess > 0 && output[end - 1] === close) {
			end -= 1;
			excess -= 1;
		}
	};
	unbalanced('(', ')');
	unbalanced('[', ']');
	unbalanced('{', '}');
	return output.slice(0, end);
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

function collect(line: string, kind: TerminalLinkKind, pattern: RegExp, taken: TerminalLinkMatch[]): TerminalLinkMatch[] {
	const found: TerminalLinkMatch[] = [];
	pattern.lastIndex = 0;
	for (const match of line.matchAll(pattern)) {
		const quoted = match.groups?.path;
		const raw = quoted === undefined ? match[0] : quoted + (match.groups?.position ?? '');
		const start = match.index + (quoted === undefined ? 0 : 1);
		const text = quoted === undefined ? trimClosing(raw, kind) : raw;
		if (!text || (kind === 'path' && /^https?:\/\//iu.test(text))) continue;
		// A position after the quotes spans the closing quote.
		const candidate = { kind, text, start, end: start + text.length + (match.groups?.position ? 1 : 0) };
		if ([...taken, ...found].some((other) => overlaps(candidate, other))) continue;
		found.push(candidate);
	}
	return found;
}

/** The links in a line of what a terminal printed, in order. */
export function extractTerminalLinks(line: string): TerminalLinkMatch[] {
	const notPaths = [...line.matchAll(SCHEME_URL_PATTERN)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
	const remoteTails = [...line.matchAll(SCP_REMOTE_PATTERN)].map((match) => ({ start: match.index + match[0].indexOf(':') + 1, end: match.index + match[0].length }));
	const urls = collect(line, 'url', URL_PATTERN, []);
	const quoted = collect(line, 'path', QUOTED_FILE_PATH_PATTERN, urls);
	const paths = collect(line, 'path', FILE_PATH_PATTERN, [...urls, ...quoted]);
	return [...urls, ...quoted, ...paths]
		.filter((match) => match.kind === 'url' || (!notPaths.some((range) => overlaps(match, range)) && !remoteTails.some((tail) => match.start >= tail.start && match.end <= tail.end)))
		.sort((a, b) => a.start - b.start);
}

/** A path as printed (`a/b.py:12:3`): the path, and the line (and column) after it. */
export function pathAndPlace(text: string): { path: string; line?: number; column?: number } {
	const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/u.exec(text)!;
	const path = match[1] || text;
	return { path, ...(match[2] ? { line: Number(match[2]) } : {}), ...(match[3] ? { column: Number(match[3]) } : {}) };
}

/** `path` from `folder` (absolute), `.` and `..` worked out; null for `~/…` (whose home is not known here). */
export function resolvedPath(path: string, folder: string): string | null {
	if (path.startsWith('~')) return null;
	const parts = (path.startsWith('/') ? path : `${folder.replace(/\/+$/u, '')}/${path}`).split('/');
	const out: string[] = [];
	for (const part of parts) {
		if (!part || part === '.') continue;
		if (part === '..') out.pop();
		else out.push(part);
	}
	return `/${out.join('/')}`;
}

/** Where a path is among what RetainNote opens: a page's file (its slug and its path in it), the drive's, or neither. */
export type PathPlace = { slug: string; path: string } | { drive: string } | null;

export function placeOf(absolute: string, roots: { blog: string | null; drive: string | null }): PathPlace {
	const under = (root: string | null) => (root && absolute.startsWith(`${root.replace(/\/+$/u, '')}/`) ? absolute.slice(root.replace(/\/+$/u, '').length + 1) : null);
	const inBlog = under(roots.blog);
	if (inBlog) {
		const [slug, ...rest] = inBlog.split('/');
		if (slug && !slug.startsWith('.')) return { slug, path: rest.join('/') };
	}
	const inDrive = under(roots.drive);
	if (inDrive) return { drive: inDrive };
	return null;
}

/** A cell of a terminal's line, as xterm's IBufferCell gives it. */
export type CellLike = { getChars(): string; getWidth(): number };
/** A line of a terminal's buffer, as xterm's IBufferLine gives it. */
export type LineLike = { readonly isWrapped: boolean; readonly length: number; getCell(x: number): CellLike | undefined };

/**
 * A line as the terminal wrapped it, taken whole (from the first row of it to the last): its text, and for each
 * character of it the row (0-based, of the buffer) and the column (0-based) it is drawn at.
 */
export function wrappedLine(row: number, lineAt: (row: number) => LineLike | undefined): { text: string; places: Array<{ row: number; column: number }> } | null {
	let first = row;
	while (first > 0 && lineAt(first)?.isWrapped) first -= 1;
	if (!lineAt(first)) return null;
	let text = '';
	const places: Array<{ row: number; column: number }> = [];
	for (let at = first; ; at += 1) {
		const line = lineAt(at);
		if (!line) break;
		const continued = Boolean(lineAt(at + 1)?.isWrapped);
		// Continued on the next row: up to its last cell written (a wide character that did not fit leaves one blank).
		let end = line.length;
		if (continued) while (end > 0 && !line.getCell(end - 1)?.getChars()) end -= 1;
		for (let column = 0; column < end; column += 1) {
			const cell = line.getCell(column);
			// The second half of a wide character.
			if (!cell || cell.getWidth() === 0) continue;
			const chars = cell.getChars() || ' ';
			for (let unit = 0; unit < chars.length; unit += 1) places.push({ row: at, column });
			text += chars;
		}
		if (!continued) break;
	}
	// The blank cells at its end are not part of it.
	const kept = text.replace(/\s+$/u, '');
	return { text: kept, places: places.slice(0, kept.length) };
}

/**
 * The lines of what the terminal shows selected, as said with them to the AI (a heading saying so and which lines, then
 * the text, cut to the last `most` lines if longer). Its heading read back by pasteLabel.
 */
export function terminalPaste(text: string, from: number, to: number, most = 400): string {
	const lines = text.replace(/\s+$/u, '').split('\n');
	const kept = lines.length > most ? lines.slice(-most) : lines;
	const first = to - kept.length + 1;
	const where = first === to ? `第 ${to} 行` : `第 ${Math.max(from, first)}–${to} 行`; // i18n-ignore: told the AI
	return `终端 · ${where}\n${kept.join('\n')}`; // i18n-ignore: told the AI
}

/** A paste's heading from the terminal (terminalPaste), read back: the lines it was; null, not from the terminal. */
export function terminalLines(paste: string): { from: number; to: number } | null {
	const match = /^终端 · 第 (\d+)(?:–(\d+))? 行\n/u.exec(paste); // i18n-ignore: told the AI, read back
	return match ? { from: Number(match[1]), to: Number(match[2] ?? match[1]) } : null;
}
