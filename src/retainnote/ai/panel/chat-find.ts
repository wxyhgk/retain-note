import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cutAnswer } from '@blog/answer-text/fold.ts';
import { thoughtShown } from './activity/model.ts';

/**
 * ⌘F in a conversation (FindBar.tsx), after t3code's thread find (MIT, THIRD_PARTY_NOTICES.md: its
 * `packages/shared/src/threadSearch.ts` and `apps/web/src/components/chat/threadFindHighlights.ts`): where the words
 * are, item by item, from what each says (the list draws only the rows near the screen: what is not drawn is found all
 * the same); in a row drawn, the places themselves, as ranges of its text, marked by the CSS Custom Highlight API.
 */

/** Typed ' finds ’ (an iPad's keyboard types the curly one), ς finds σ. */
const foldCharacters = (text: string) => text.replace(/ς/gu, 'σ').replace(/[‘’]/gu, "'");

/** Lower case, letter for letter: what is found keeps the places of the words as they are. */
export function foldForFind(text: string): string {
	const lowered = foldCharacters(text.toLowerCase());
	if (lowered.length === text.length) return lowered;
	let folded = '';
	for (const character of text) {
		// İ lowered takes a combining dot: dropped, the places kept.
		const one = foldCharacters(character.toLowerCase()).replace('i̇', 'i');
		folded += one.length === character.length ? one : character;
	}
	return folded;
}

/** Where `query` is in `text` (case not minded), each place once, not overlapping. */
export function occurrencesOf(text: string, query: string): number[] {
	if (!text || !query) return [];
	const folded = foldForFind(text);
	const needle = foldForFind(query);
	const found: number[] = [];
	for (let at = folded.indexOf(needle); at !== -1; at = folded.indexOf(needle, at + needle.length)) found.push(at);
	return found;
}

/**
 * The words Markdown shows (as it is drawn: not its marks, not where links go, not formulas, whose TeX is not what is
 * read on the screen): what is looked in, so that how many are found is how many are marked.
 */
export function shownWords(markdown: string): string {
	return (
		markdown
			// Formulas: not their TeX.
			.replace(/\$\$[\s\S]*?\$\$/gu, ' ')
			.replace(/(?<![\\$])\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)/gu, ' ')
			// A code block's fences, not its code.
			.replace(/^\s*(`{3,}|~{3,})[^\n]*$/gmu, '')
			// Pictures: their words only; links: their words.
			.replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
			.replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
			// Headings, quotes, list marks at the start of a line; a table's bars.
			.replace(/^\s{0,3}#{1,6}\s+/gmu, '')
			.replace(/^\s*>\s?/gmu, '')
			.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gmu, '')
			.replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/gmu, '')
			.replace(/\|/gu, ' ')
			// Emphasis and code marks.
			.replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/gu, '$2')
			.replace(/(?<![\w*])([*_])(?=\S)([^*_\n]*?\S)\1(?![\w*])/gu, '$2')
			.replace(/`+([^`]+)`+/gu, '$1')
	);
}

/** What of an item ⌘F looks in: what the author said, what the AI answered, what it thought. */
export function findableText(item: ConversationItem): string {
	if (item.kind === 'user') return item.text;
	if (item.kind === 'message') return item.quiet ? '' : shownWords(item.text);
	// A thought as it is shown: a paragraph said twice in a row, once (thoughtShown).
	if (item.kind === 'thought') return shownWords(thoughtShown(item.text));
	return '';
}

/** One place found: the item it is in, and which of the places in it (0: its first). */
export type ChatMatch = { id: string; kind: ConversationItem['kind']; occurrence: number };

/** Every place `query` is in the conversation, in order. */
export function chatMatches(items: readonly ConversationItem[], query: string): ChatMatch[] {
	if (!query.trim()) return [];
	const found: ChatMatch[] = [];
	for (const item of items) {
		const count = occurrencesOf(findableText(item), query).length;
		for (let occurrence = 0; occurrence < count; occurrence += 1) found.push({ id: item.id, kind: item.kind, occurrence });
	}
	return found;
}

/**
 * Which part of an answer (@blog/answer-text/fold.ts: its key, `u3`, `b5`, `h2`) holds the `occurrence`th place `query` is in it,
 * and which place in that part it is: for ⌘F to open that part in place when the answer is folded (as TextFold's reader
 * opens a paragraph at Full for words its level leaves out). Null: not in one part (a phrase across two).
 */
export function foldedPartOf(text: string, query: string, occurrence: number): { key: string; inner: number } | null {
	const cut = cutAnswer(text);
	const parts: { key: string; source: string }[] = [];
	cut.blocks.forEach((block, at) => {
		if (block.kind === 'kept' || block.kind === 'rule') return;
		const units = cut.units.filter((unit) => unit.block === at);
		if (block.kind === 'list') for (const unit of units.filter((each) => !each.depth)) parts.push({ key: `u${unit.id}`, source: unit.source });
		else if (block.kind === 'heading') parts.push({ key: `h${at}`, source: block.source });
		else if (block.kind === 'para' || block.kind === 'quote') parts.push({ key: `u${units[0]?.id ?? at}`, source: block.source });
		else parts.push({ key: `b${at}`, source: block.source });
	});
	let left = occurrence;
	for (const part of parts) {
		const count = occurrencesOf(shownWords(part.source), query).length;
		if (left < count) return { key: part.key, inner: left };
		left -= count;
	}
	return null;
}

/** Where an item is drawn (Items.tsx): what was said, an answer, a thought. */
export function itemSelector(match: Pick<ChatMatch, 'id' | 'kind'>): string {
	const id = CSS.escape(match.id);
	if (match.kind === 'user') return `.ai-user[data-said="${id}"] .ai-bubble`;
	if (match.kind === 'thought') return `.ai-thought[data-thought="${id}"] .ai-thought-text`;
	return `.ai-answer[data-item="${id}"] .ai-message`;
}

/** Not looked in on the screen: buttons, icons, formulas (their glyphs and TeX), what is said for screen readers only. */
const SKIPPED = 'button, svg, script, style, .katex, .ai-math, .ai-math-display, .ai-block-handle, .ai-message-actions, [aria-hidden="true"], .sr-only';
/** Elements whose words do not run on into the next ones' (a search phrase is not found across them). */
const BLOCKS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL']);

/**
 * The places `query` is in what `element` shows, as ranges of its text, in order (a phrase across a bold word found:
 * the text of a block taken as one run).
 */
export function rangesIn(element: Element, query: string): Range[] {
	if (!query) return [];
	const ranges: Range[] = [];
	let text = '';
	let nodes: Array<{ node: Text; start: number; end: number }> = [];
	const flush = () => {
		let first = 0;
		let last = 0;
		for (const offset of occurrencesOf(text, query)) {
			while (first < nodes.length && nodes[first]!.end <= offset) first += 1;
			if (last < first) last = first;
			while (last < nodes.length && nodes[last]!.end < offset + query.length) last += 1;
			const start = nodes[first];
			const end = nodes[last];
			if (!start || !end) continue;
			const range = element.ownerDocument.createRange();
			range.setStart(start.node, offset - start.start);
			range.setEnd(end.node, offset + query.length - end.start);
			ranges.push(range);
		}
		text = '';
		nodes = [];
	};
	const visit = (node: Node, inPre: boolean) => {
		if (node.nodeType === Node.TEXT_NODE) {
			const value = (node as Text).data;
			const start = text.length;
			// Line breaks are spaces outside code, as they are drawn (one character for one: the places kept).
			text += inPre ? value : value.replace(/\r|\n/gu, ' ');
			nodes.push({ node: node as Text, start, end: text.length });
			return;
		}
		if (!(node instanceof Element)) return;
		if (node.matches(SKIPPED)) {
			flush();
			return;
		}
		const block = BLOCKS.has(node.tagName);
		if (block) flush();
		for (const child of node.childNodes) visit(child, inPre || node.tagName === 'PRE');
		if (block) flush();
	};
	visit(element, false);
	flush();
	return ranges;
}

const MARKED = 'ai-find';
const CURRENT = 'ai-find-current';

/** Whether the browser marks ranges (the CSS Custom Highlight API: Chrome 105, Safari 17.2). */
export function canMark(): boolean {
	return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
}

/** The places found marked, the current one darker (nothing marked: `ranges` empty). */
export function mark(ranges: Range[], current: Range | null): void {
	if (!canMark()) return;
	if (!ranges.length && !current) {
		CSS.highlights.delete(MARKED);
		CSS.highlights.delete(CURRENT);
		return;
	}
	CSS.highlights.set(MARKED, new Highlight(...ranges.filter((range) => range !== current)));
	CSS.highlights.set(CURRENT, current ? new Highlight(current) : new Highlight());
}
