import type { Node } from '@milkdown/prose/model';

type Span = { pm: number; md: number; length: number };

/**
 * Locate visible text in the shared Markdown without serializing the editor.
 * Syntax between runs (heading markers, links, emphasis, tables) is excluded
 * from single-run selections. Both editors and the server count UTF-16 units.
 */
export function positions(doc: Node, source: string) {
	const runs: Span[] = [];
	let cursor = 0;
	const add = (pm: number, md: number, length: number) => {
		runs.push({ pm, md, length });
		cursor = md + length;
	};
	doc.descendants((node, pos) => {
		if (node.isTextblock && !node.content.size) {
			add(pos + 1, pos + node.nodeSize === doc.content.size ? source.length : cursor, 0);
			return;
		}
		const text = node.text;
		if (!text) return;
		// Restrict lookahead when a plugin displays text not present in its
		// source. A failed match must not consume the rest of a long page.
		const limit = Math.min(source.length, cursor + 2048 + 2 * text.length);
		const nearby = source.slice(cursor, limit);
		const at = nearby.indexOf(text);
		if (at !== -1) {
			add(pos, cursor + at, text.length);
		} else {
			// Escaped punctuation, hard wraps and multiline quotations.
			let start = 0;
			while (start < text.length && cursor < limit) {
				const next = source.slice(cursor, Math.min(limit, cursor + 128)).indexOf(text[start]!);
				if (next === -1) { start++; continue; }
				const md = cursor + next;
				let length = 1;
				while (start + length < text.length && text[start + length] === source[md + length]) length++;
				add(pos + start, md, length);
				start += length;
			}
		}
	});
	function convert(pos: number, from: 'pm' | 'md', to: 'pm' | 'md', end: boolean) {
		let lo = 0, hi = runs.length;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			const run = runs[mid]!;
			if (run[from] + run.length < pos || (!end && run[from] + run.length === pos)) lo = mid + 1;
			else hi = mid;
		}
		const prev = runs[lo - 1], next = runs[lo];
		if (prev && (!next || (pos < next[from] && pos - prev[from] - prev.length <= next[from] - pos))) return prev[to] + prev.length;
		if (!next) return to === 'md' ? 0 : Math.min(1, doc.content.size);
		return next[to] + Math.max(0, pos - next[from]);
	}
	return {
		source,
		pm: (offset: number, end = false) => convert(offset, 'md', 'pm', end),
		md: (offset: number, end = false) => convert(offset, 'pm', 'md', end),
	};
}
