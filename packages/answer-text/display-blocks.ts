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

/** Markdown as its blocks: each top block (each item of a list too, if `items`), with the link definitions it may need. */
export function displayBlocks(markdown: string, items: boolean): DisplayBlock[] {
	const shown = maskTableMathPipes(markdown);
	const tree = articleParser.parse(shown) as MdastRoot;
	const sliceOf = (input: string) => (node: { position?: { start: { offset?: number }; end: { offset?: number } } }) => {
		const { start, end } = node.position ?? {};
		return start?.offset === undefined || end?.offset === undefined ? '' : input.slice(start.offset, end.offset).trim();
	};
	const sourceOf = sliceOf(markdown);
	const displayOf = sliceOf(shown);
	const definitions = tree.children.filter((node) => node.type === 'definition').map(sourceOf).join('\n');
	const out: DisplayBlock[] = [];
	for (const node of tree.children) {
		if (node.type === 'definition') continue;
		if (node.type !== 'list' || !items) {
			const source = sourceOf(node);
			if (!source) continue;
			const kind = KINDS[node.type] ?? 'other';
			out.push({ kind, source, content: applyRules({ kind, text: shown === markdown ? source : displayOf(node) }, { definitions }, 'display').text });
			continue;
		}
		// A list, an item a block: each a list of one, numbered on from where it is (2. for the second).
		node.children.forEach((item, at) => {
			const source = sourceOf(item);
			if (!source) return;
			const ordinal = node.ordered ? (node.start ?? 1) + at : undefined;
			const content = applyRules({ kind: 'list-item', text: shown === markdown ? source : displayOf(item) }, { definitions, ...(ordinal === undefined ? {} : { ordinal }) }, 'display').text;
			out.push({ kind: 'list-item', source, content, ...(at === node.children.length - 1 ? { lastItem: true } : {}) });
		});
	}
	return out;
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
