// From Kettu: src/shared/markdown-table-math.ts and src/renderer/src/features/session/markdown/maths.ts (adapted).
import { closesFence, openingFence } from './inline-svg.ts';

// Exactly one UTF-16 unit: displayBlocks slices the original Markdown using the parser's offsets.
const PIPE = '\uFDD0';

function cells(line: string): number {
	return line.trim().replace(/\\[\\|]/gu, '_').replace(/^\||\|$/gu, '').split('|').length;
}

/** Closed TeX only. Keep the dollars in adjacent prices ($5 | $7, $5|$7) in separate cells. */
function maskRow(line: string, width: number, header: boolean): string {
	if (!line.includes('|') || !/[$\\]/u.test(line)) return line;
	let excess = cells(line) - width;
	if (header && excess <= 0) return line;
	let out = '';
	let copied = 0;
	for (let at = 0; at < line.length;) {
		const char = line[at]!;
		if (char === '\x60') {
			let end = at + 1;
			while (line[end] === char) end++;
			const ticks = line.slice(at, end);
			const close = line.indexOf(ticks, end);
			at = close === -1 ? end : close + ticks.length;
			continue;
		}
		let closer: string;
		if (char === '$') {
			closer = line[at + 1] === '$' ? '$$' : '$';
			at += closer.length;
			if (closer === '$' && /\s/u.test(line[at] ?? '')) continue;
		} else if (char === '\\' && (line[at + 1] === '(' || line[at + 1] === '[')) {
			closer = line[at + 1] === '(' ? '\\)' : '\\]';
			at += 2;
		} else {
			at += char === '\\' ? 2 : 1;
			continue;
		}
		const start = at;
		const pipes: number[] = [];
		for (; at < line.length && line[at] !== '\x60' && !line.startsWith(closer, at); at++) {
			if (line[at] === '\\') at++;
			else if (line[at] === '|') pipes.push(at);
		}
		if (!line.startsWith(closer, at)) continue;
		if (closer === '$') {
			if (/\s/u.test(line[at - 1]!) || /[$\d]/u.test(line[at + 1] ?? '')) continue;
			const inner = line.slice(start, at);
			if (pipes.length && /^\d[\d,.]*\|$/u.test(inner) && /^[^$|\s]+\$/u.test(line.slice(at + 1))) continue;
			if (pipes.length > excess && !/[\\^_{}()]|^\||\|$|\S\|\S/u.test(inner)) continue;
		}
		at += closer.length;
		for (const pipe of pipes) {
			out += line.slice(copied, pipe) + PIPE;
			copied = pipe + 1;
			excess--;
		}
	}
	return !copied || (header && excess !== 0) ? line : out + line.slice(copied);
}

/** Only a delimiter row with a matching header starts a table. Preserve line endings, quotes and fences. */
export function maskTableMathPipes(markdown: string): string {
	if (!markdown.includes('|') || !/[$\\]/u.test(markdown)) return markdown;
	const lines = markdown.split(/(?<=\n)/u);
	let width = 0;
	let fence: string | null = null;
	let depth = 0;
	let previous: { prefix: string; content: string } | undefined;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const prefix = /^(?: {0,3}>[ \t]?)+/u.exec(line)?.[0] ?? '';
		const content = line.slice(prefix.length);
		const quotes = prefix.split('>').length - 1;
		if (depth !== quotes) {
			if (depth > quotes) fence = null;
			depth = quotes;
			width = 0;
			previous = undefined;
		}
		if (fence) {
			if (closesFence(content, fence)) fence = null;
			continue;
		}
		fence = openingFence(content);
		if (fence || !content.trim() || /^(?: {4}|\t| {0,3}(?:#{1,6}\s|[-+*]\s|\$\$\s*$))/u.test(content)) {
			width = 0;
			previous = undefined;
			continue;
		}
		if (width) {
			lines[i] = prefix + maskRow(content, width, false);
		} else if (previous && /[|:]/u.test(content) && /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/u.test(content.trim())) {
			const count = cells(content);
			const header = maskRow(previous.content, count, true);
			if (cells(header) === count) {
				width = count;
				lines[i - 1] = previous.prefix + header;
			}
		}
		previous = { content, prefix };
	}
	return lines.join('');
}

type MarkdownNode = { value?: unknown; data?: { hChildren?: unknown }; children?: unknown };

/** remark-math stores the TeX twice. Both mdast and the children consumed by remark-rehype need it. */
export function restoreTableMathPipes() {
	function visit(node: MarkdownNode) {
		if (typeof node.value === 'string' && node.value.includes(PIPE)) node.value = node.value.replaceAll(PIPE, '|');
		if (Array.isArray(node.data?.hChildren)) node.data.hChildren.forEach(visit);
		if (Array.isArray(node.children)) node.children.forEach(visit);
	}
	return visit;
}
