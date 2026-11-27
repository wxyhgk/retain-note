/**
 * A file of the AIs' memory (server/ai/agent-memory.mjs) as 设置 › AI › 记忆 lists it: its headings, its entries (a
 * line `- 2026-11-22 内容（来源 chat-…；已确认）`: the day, the words, where it was learnt, whether it is confirmed),
 * and what else is in it, as it is. An entry changed is written back as it was written, only what was changed changed.
 */

export type MemoryStatus = 'confirmed' | 'unconfirmed';

export type MemoryEntry = {
	kind: 'entry';
	/** The line as it is in the file (how it is found again to be changed). */
	line: string;
	date: string;
	text: string;
	/** The conversation it was learnt in (chat-…), the note (note:<slug>), or what else it says it is from; null: not said. */
	source: string | null;
	status: MemoryStatus | null;
	/** What else is said in its brackets, kept as it is. */
	notes: string[];
};

export type MemoryBlock = MemoryEntry | { kind: 'heading'; line: string; text: string; level: number } | { kind: 'text'; line: string };

const ENTRY = /^[-*]\s+(.*)$/u;
const DATE = /^(\d{4}-\d{2}-\d{2})\s+/u;
/** Its brackets at the end, when they say where it is from or whether it is confirmed. */
const TAIL = /\s*[（(]([^（）()]*)[）)]\s*$/u;
const SOURCE = /^来源\s*[:：]?\s*(.+)$/u; // i18n-ignore: matched in the file
const CONFIRMED = '已确认'; // i18n-ignore: written into the file
const UNCONFIRMED = '待确认'; // i18n-ignore: written into the file

/** A conversation as the memory names it (chat-20261122-101500). */
export const CHAT_ID = /^chat-\d{8}-\d{6}(?:-\d+)?$/u;
/** A note as the memory names it (note:hf-start, a note's folder): its slug the first group. */
export const NOTE_ID = /^note:([a-z0-9]+(?:-[a-z0-9]+)*)$/u;

/** One line of a memory file, as an entry (null: it is not one, not at the top of a list). */
export function entryOf(line: string): MemoryEntry | null {
	const found = ENTRY.exec(line);
	if (!found) return null;
	let rest = found[1].trim();
	const date = DATE.exec(rest)?.[1] ?? '';
	if (date) rest = rest.replace(DATE, '');
	let source: string | null = null;
	let status: MemoryStatus | null = null;
	const notes: string[] = [];
	const tail = TAIL.exec(rest);
	const parts = tail ? tail[1].split(/[；;]/u).map((part) => part.trim()).filter(Boolean) : [];
	if (tail && parts.some((part) => SOURCE.test(part) || part === CONFIRMED || part === UNCONFIRMED)) {
		rest = rest.slice(0, tail.index).trimEnd();
		for (const part of parts) {
			if (part === CONFIRMED) status = 'confirmed';
			else if (part === UNCONFIRMED) status = 'unconfirmed';
			else if (SOURCE.test(part) && source === null) source = SOURCE.exec(part)![1].trim();
			else notes.push(part);
		}
	}
	return { kind: 'entry', line, date, text: rest, source, status, notes };
}

/** An entry as a line of its file again. */
export function entryLine({ date, text, source, status, notes }: Omit<MemoryEntry, 'kind' | 'line'>): string {
	const parts = [...(source ? [`来源 ${source}`] : []), ...notes, ...(status ? [status === 'confirmed' ? CONFIRMED : UNCONFIRMED] : [])]; // i18n-ignore: written into the file
	return `- ${date ? `${date} ` : ''}${text.replace(/\s*\n\s*/gu, ' ').trim()}${parts.length ? `（${parts.join('；')}）` : ''}`;
}

/** A memory file as it is listed: headings, entries, the rest (blank lines left out). */
export function blocksOf(text: string): MemoryBlock[] {
	const blocks: MemoryBlock[] = [];
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
		if (heading) blocks.push({ kind: 'heading', line, text: heading[2].trim(), level: heading[1].length });
		else blocks.push(entryOf(line) ?? { kind: 'text', line });
	}
	return blocks;
}

/** Whether an entry has `words` in it (its words, its source, its day), case aside. */
export function entryHas(entry: MemoryEntry, words: string): boolean {
	const wanted = words.trim().toLowerCase();
	return !wanted || `${entry.text} ${entry.source ?? ''} ${entry.date} ${entry.notes.join(' ')}`.toLowerCase().includes(wanted);
}
