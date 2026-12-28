import type { Root as MdastRoot } from 'mdast';

import { articleParser } from '@blog/markdown/syntax.mjs';
import { applyRules } from './rules.ts';
import { maskTableMathPipes } from './table-math.ts';

/**
 * An answer as the AI panel draws it, a block at a time (ai-streamdown.tsx; and the server, drawing it ahead to HTML:
 * docs/backend-render.md): each top block of its Markdown (read as articles are: articleParser), each item of a list a
 * block too (`items`); what each is drawn from (`content`: the rules of the `display` scope applied, rules.ts) and what
 * it is as written (`source`: what its handle drags, copies, puts in the page).
 */

export type DisplayKind = 'heading' | 'rule' | 'list' | 'list-item' | 'paragraph' | 'quote' | 'code' | 'math' | 'table' | 'other';

export type DisplayBlock = {
	kind: DisplayKind;
	/** As written (trimmed). */
	source: string;
	/** What is drawn: as written, an item numbered as itself, the answer's link definitions after it. */
	content: string;
	/** The last item of its list. */
	lastItem?: boolean;
	/** A fold's (回答折叠): `source` is what it stands for as written, not what is drawn. */
	folded?: boolean;
	/** Which part of the answer it is (fold.ts `originals`: `u3`, `b5`, `h2`, `gist`, `topics`). */
	key?: string;
};

const KINDS: Record<string, DisplayKind> = { heading: 'heading', thematicBreak: 'rule', paragraph: 'paragraph', blockquote: 'quote', code: 'code', math: 'math', table: 'table', list: 'list' };

/** A top block (or an item of a list) as read: its words as written, those drawn, before the rules. */
type Part = {
	kind: DisplayKind;
	source: string;
	text: string;
	ordinal?: number;
	lastItem?: boolean;
	/** A link definition: no block of its own, given to every other. */
	definition?: true;
	/** What it was drawn as last (the same object while the answer's definitions are the same). */
	drawn?: { definitions: string; block: DisplayBlock };
};
/** What the parser read from `offset` on: a top node's parts, and where it starts. */
type Read = { start: number; column: number; parts: Part[] };

/** The top nodes of `shown` (`markdown`, its tables' formulas masked) from `offset` on, a line's start. */
function readBlocks(markdown: string, shown: string, offset: number, items: boolean): Read[] {
	const tree = articleParser.parse(offset ? shown.slice(offset) : shown) as MdastRoot;
	const partOf = (kind: DisplayKind, node: { position?: { start: { offset?: number }; end: { offset?: number } } }, more: Partial<Part> = {}): Part[] => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		if (start === undefined || end === undefined) return [];
		const source = markdown.slice(offset + start, offset + end).trim();
		return source ? [{ kind, source, text: shown.slice(offset + start, offset + end).trim(), ...more }] : [];
	};
	return tree.children.map((node) => ({
		start: offset + (node.position?.start.offset ?? 0),
		column: node.position?.start.column ?? 0,
		parts:
			node.type === 'definition'
				? partOf('other', node, { definition: true })
				: node.type === 'list' && items
					? // A list, an item a block: each a list of one, numbered on from where it is (2. for the second).
						node.children.flatMap((item, at) => partOf('list-item', item, { ...(node.ordered ? { ordinal: (node.start ?? 1) + at } : {}), ...(at === node.children.length - 1 ? { lastItem: true } : {}) }))
					: partOf(KINDS[node.type] ?? 'other', node),
	}));
}

/** The parts as blocks: the rules applied, each given all the answer's link definitions. */
function drawn(parts: Part[]): DisplayBlock[] {
	const definitions = parts.filter((part) => part.definition).map((part) => part.source).join('\n');
	const out: DisplayBlock[] = [];
	for (const part of parts) {
		if (part.definition) continue;
		if (part.drawn?.definitions !== definitions) {
			const { kind, source, text, ordinal, lastItem } = part;
			const content = applyRules({ kind, text }, { definitions, ...(ordinal === undefined ? {} : { ordinal }) }, 'display').text;
			part.drawn = { definitions, block: { kind, source, content, ...(lastItem ? { lastItem } : {}) } };
		}
		out.push(part.drawn!.block);
	}
	return out;
}

/** Markdown as its blocks: each top block (each item of a list too, if `items`), with the link definitions it may need. */
export function displayBlocks(markdown: string, items: boolean): DisplayBlock[] {
	return drawn(readBlocks(markdown, maskTableMathPipes(markdown), 0, items).flatMap((read) => read.parts));
}

/**
 * A line that starts the same block whatever came before it: words, a heading, a fence, a formula, a table's row. Not a
 * number or a dash: `2. …` is a list at the start of a text, and words after some blocks.
 */
const PLAIN_START = /^(?:[\p{L}（「『《【“$|]|\*\*\S|#{1,6} |`|~~~)/u;
/** Within a line's reach: a blank line ends just before `at`. */
const afterBlank = (text: string, at: number) => /\n[ \t]*\r?\n$/u.test(text.slice(Math.max(0, at - 80), at));

/**
 * `displayBlocks` for an answer as its words come in: called with all of them each time, it reads again only its end
 * (the whole of 20 000 characters took 60 ms, at every word). What it returns is the same as displayBlocks', always:
 * a block is done with (settled) once two others have begun after it, the next after a blank line and with PLAIN_START,
 * where Markdown reads on as from the start of a text. Words changed within what is settled (an answer put
 * otherwise): all read again. A list, a table, a code block still coming is one block, read whole each time.
 */
export function displayBlockReader(items: boolean): (markdown: string) => DisplayBlock[] {
	/** The words settled, and the first line after them (what makes it a block's start). */
	let known = '';
	let offset = 0;
	let settled: Part[] = [];
	return (markdown) => {
		if (!markdown.startsWith(known)) {
			known = '';
			offset = 0;
			settled = [];
		}
		// All of it masked: whether a line is in a table is known from those before (no parse, a fraction of a millisecond).
		const shown = maskTableMathPipes(markdown);
		const reads = readBlocks(markdown, shown, offset, items);
		const parts = [...settled, ...reads.flatMap((read) => read.parts)];
		for (let at = reads.length - 2; at > 0; at -= 1) {
			const { start, column } = reads[at]!;
			const line = markdown.indexOf('\n', start);
			if (column !== 1 || line < 0 || !PLAIN_START.test(markdown.slice(start, start + 8)) || !afterBlank(markdown, start)) continue;
			settled = [...settled, ...reads.slice(0, at).flatMap((read) => read.parts)];
			offset = start;
			known = markdown.slice(0, line + 1);
			break;
		}
		return drawn(parts);
	};
}

/** A block's class in the panel (`.ai-block`; what follows a heading or a rule comes close under it: ai-prose.css). */
export function blockClass(block: Pick<DisplayBlock, 'kind' | 'lastItem'>): string {
	if (block.kind === 'heading') return 'ai-block is-heading';
	if (block.kind === 'rule') return 'ai-block is-rule';
	if (block.kind === 'list-item') return `ai-block is-item${block.lastItem ? ' is-last-item' : ''}`;
	return 'ai-block';
}

/**
 * Each block of a fold (回答折叠, fold.ts `originals`: in order, by its first line) given what it stands for as written
 * and its key; one not found, as it is.
 */
export function withOriginals<T extends { source: string; folded?: boolean; key?: string }>(blocks: T[], originals: readonly { folded: string; original: string; key?: string }[]): T[] {
	const first = (text: string) => text.trim().split('\n')[0]!.trim();
	let at = 0;
	return blocks.map((block) => {
		const found = originals.findIndex((each, index) => index >= at && first(each.folded) === first(block.source));
		if (found < 0) return block;
		at = found + 1;
		const { original, key } = originals[found]!;
		// Its key: which part of the answer it is (a click on it opens that part: AnswerFold.tsx).
		return original === block.source ? { ...block, key } : { ...block, source: original, folded: true, key };
	});
}
