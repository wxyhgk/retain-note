// From Kettu: src/renderer/src/features/session/outline/filter.ts and src/shared/markdown-table-columns.ts.
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

export function queryWords(query: string): string[] {
	return query.toLowerCase().split(/\s+/u).filter(Boolean);
}

/** A prompt or a table row is one search unit. Never concatenate separate prompts or separate rows. */
export function matchesWords(lower: string, words: string[]): boolean {
	return words.every((word) => lower.includes(word));
}

/** Keep the original row and its index for jumping, including when older turns arrive. */
export function filterPrompts<T extends { text: string }>(marks: readonly T[], words: string[]) {
	return marks.flatMap((mark, index) => {
		const lower = mark.text.toLowerCase();
		if (!matchesWords(lower, words)) return [];
		const first = mark.text.trim().split('\n', 1)[0]!.trim();
		const characters = Array.from(first);
		const title = characters.length > 160 ? characters.slice(0, 160).join('') + '…' : first;
		const missing = words.find((word) => !title.toLowerCase().includes(word));
		let snippet = '';
		if (missing) {
			const flat = mark.text.replace(/\s+/gu, ' ').trim();
			const before = flat.toLowerCase().indexOf(missing);
			const start = Math.max(0, Array.from(flat.slice(0, before)).length - 12);
			snippet = (start > 0 ? '…' : '') + Array.from(flat).slice(start, start + 80).join('');
		}
		return [{ mark, index, title, snippet }];
	});
}

/** One result per turn. Prefer the question, otherwise show the matching
 * answer in context. Don't search tool output, hidden reasoning or other turns. */
export function filterDialogue<T extends { id: string; text: string }>(marks: readonly T[], items: readonly ConversationItem[], words: string[]) {
	const prompts = filterPrompts(marks, words);
	if (!words.length) return prompts.map(row => ({ ...row, target: row.mark.id }));
	const hits = new Map(prompts.map(row => [row.mark.id, { ...row, target: row.mark.id }]));
	const positions = new Map(marks.map((mark, index) => [mark.id, index]));
	let index: number | undefined;
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) index = positions.get(item.id);
		if (index === undefined || item.kind !== 'message') continue;
		const mark = marks[index]!;
		if (hits.has(mark.id) || !matchesWords(item.text.toLowerCase(), words)) continue;
		const text = item.text.replace(/\s+/gu, ' ').trim();
		const lower = text.toLowerCase();
		const first = words.reduce((min, word) => Math.min(min, lower.indexOf(word)), text.length);
		const start = Math.max(0, first - 14);
		const snippet = (start ? '…' : '') + text.slice(start, start + 100) + (text.length > start + 100 ? '…' : '');
		hits.set(mark.id, { mark, index, target: item.id, title: filterPrompts([mark], [])[0]!.title, snippet });
	}
	return [...hits.values()].sort((a, b) => a.index - b.index);
}

export function markedParts(text: string, words: string[]) {
	const lower = text.toLowerCase();
	if (!words.length || lower.length !== text.length) return [{ text, hit: false }];
	const marked = new Uint8Array(text.length);
	for (const word of words) {
		for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
			marked.fill(1, at, at + word.length);
		}
	}
	const parts = [];
	for (let at = 0; at < text.length;) {
		let end = at + 1;
		while (end < text.length && marked[at] === marked[end]) end++;
		parts.push({ text: text.slice(at, end), hit: Boolean(marked[at]) });
		at = end;
	}
	return parts;
}
