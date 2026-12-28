import { t } from '@blog/i18n/index.mjs';

import { isSimple, ownText, readBlockTree, wordsOf, type BlockNode } from './block-tree.ts';

/**
 * What a block is called between reading a page and changing it. Nothing is written in the file for it, so it says what
 * the block was when it was read: what it says, the headings it is under, its neighbours, its section, and which one it
 * was. It finds its block again after the page was changed elsewhere when there can be no doubt; else it is refused,
 * with what may be meant (BlockEditError.candidates). It is not to be kept: a block changed is called something else.
 */

export type BlockCandidate = { id: string; type: string; heading: string; before: string; text: string; after: string };

export type BlockErrorCode = 'INVALID_ARGUMENTS' | 'BLOCK_CHANGED' | 'AMBIGUOUS_TARGET' | 'STRUCTURE_CHANGED';

/** A change to blocks that is not made: why (`code`), what to do about it (`hint`), and what may have been meant. */
export class BlockEditError extends Error {
	readonly code: BlockErrorCode;
	readonly hint: string;
	readonly candidates?: BlockCandidate[];
	constructor(code: BlockErrorCode, message: string, hint: string, candidates?: BlockCandidate[]) {
		super(message);
		this.name = 'BlockEditError';
		this.code = code;
		this.hint = hint;
		if (candidates?.length) this.candidates = candidates;
	}
}

type Entry = {
	node: BlockNode;
	says: string;
	/** The headings it is under. */
	under: string;
	heading: string;
	before: string;
	after: string;
	/** Its section, from the nearest heading to the next: which, and which block of it this is. */
	section: number;
	nth: number;
	order: number;
};

export type BlockIndex = {
	body: string;
	root: BlockNode;
	entries: Entry[];
	of: Map<BlockNode, Entry>;
	page: string;
	/** What each section says, by its number. */
	sections: string[];
	/** How many blocks say this. */
	count: Map<string, number>;
	/** The blocks holding no others, in order; `span`: the first and last of a block's. */
	leaves: Array<{ says: string; node: BlockNode }>;
	leafCount: Map<string, number>;
	span: Map<BlockNode, [number, number]>;
};

/** `length` letters and digits for `text`: the same for the same (cyrb53). */
function digest(text: string, length: number): string {
	let one = 0xdeadbeef;
	let two = 0x41c6ce57;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		one = Math.imul(one ^ code, 2654435761);
		two = Math.imul(two ^ code, 1597334677);
	}
	one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909);
	two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909);
	return (4294967296 * (2097151 & two) + (one >>> 0)).toString(36).padStart(11, '0').slice(-length);
}

const ID = /^b([0-9a-z]{8})([0-9a-z]{4})([0-9a-z]{4})([0-9a-z]{4})([0-9a-z]{5})([0-9a-z]{6})([01])\.([0-9a-z]+)\.([0-9a-z]+)$/u;

/** The blocks of a body that can be told: all but the paragraph that is all there is in an item or quote, and a column. */
export function indexBlocks(body: string): BlockIndex {
	const root = readBlockTree(body);
	const index: BlockIndex = { body, root, entries: [], of: new Map(), page: digest(body, 6), sections: [], count: new Map(), leaves: [], leafCount: new Map(), span: new Map() };
	const says = (node: BlockNode) => digest(`${node.type}\n${ownText(body, node).text}`, 8);
	const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

	const path: Array<{ depth: number; words: string }> = [];
	let from = 0;
	let nth = 0;
	const visit = (node: BlockNode, told: boolean): void => {
		let entry: Entry | null = null;
		if (told && node.type !== 'column') {
			entry = { node, says: says(node), under: path.map(({ depth, words }) => `${depth} ${words}`).join('\n'), heading: path.at(-1)?.words ?? '', before: '', after: '', section: index.sections.length, nth, order: index.entries.length };
			nth += 1;
			index.entries.push(entry);
			index.of.set(node, entry);
			count(index.count, entry.says);
		}
		const first = index.leaves.length;
		if (node.children?.length && !isSimple(node)) node.children.forEach((child) => visit(child, true));
		else index.leaves.push({ says: entry?.says ?? says(node), node });
		index.span.set(node, [first, index.leaves.length - 1]);
	};
	for (const node of root.children!) {
		if (node.type === 'heading') {
			index.sections.push(digest(body.slice(from, node.from).trimEnd(), 5));
			from = node.from;
			nth = 0;
			const depth = Number(node.read.depth);
			while (path.length && path.at(-1)!.depth >= depth) path.pop();
			visit(node, true);
			path.push({ depth, words: wordsOf(node.read).trim() });
		} else visit(node, true);
	}
	index.sections.push(digest(body.slice(from).trimEnd(), 5));
	for (const leaf of index.leaves) count(index.leafCount, leaf.says);
	for (const entry of index.entries) {
		const [first, last] = index.span.get(entry.node)!;
		entry.before = index.leaves[first - 1]?.says ?? '';
		entry.after = index.leaves[last + 1]?.says ?? '';
	}
	return index;
}

/** What `entry`'s block is called. */
export function blockId(index: BlockIndex, entry: Entry): string {
	const alone = index.count.get(entry.says) === 1 ? '1' : '0';
	return `b${entry.says}${digest(entry.under, 4)}${digest(entry.before, 4)}${digest(entry.after, 4)}${index.sections[entry.section]}${index.page}${alone}.${entry.nth.toString(36)}.${entry.order.toString(36)}`;
}

/** What the block `node` is called; that of the block it is told with, for one that is not told by itself. */
export function idOf(index: BlockIndex, node: BlockNode): string {
	let at = node;
	while (!index.of.has(at) && at.parent) at = at.parent;
	const entry = index.of.get(at);
	return entry ? blockId(index, entry) : '';
}

const short = (text: string) => {
	const line = text.trim().split('\n').find((each) => each.trim()) ?? '';
	return line.length > 80 ? `${line.slice(0, 80)}…` : line;
};

/** One line of a block. */
export const firstLine = (index: BlockIndex, node: BlockNode): string => short(ownText(index.body, node).text);

/** Blocks as what may have been meant: what to call each now, where it is, and the line before and after it. */
export function candidatesOf(index: BlockIndex, nodes: readonly BlockNode[]): BlockCandidate[] {
	return nodes.slice(0, 10).map((node) => {
		const entry = index.of.get(node)!;
		const [first, last] = index.span.get(node)!;
		const beside = (at: number) => (index.leaves[at] ? firstLine(index, index.leaves[at]!.node) : '');
		return { id: blockId(index, entry), type: node.type, heading: entry.heading, before: beside(first - 1), text: firstLine(index, node), after: beside(last + 1) };
	});
}

/**
 * The block `id` was given to, in the page as it is now. The page as it was: that block. Changed since: the block, when
 * its section is as it was and there is no other like it; or when it was the only one saying this and still is, under the
 * same headings, with a neighbour it had (one there is one of). Any other is refused. `going`: it is to be deleted; one
 * of several saying the same only in the page as it was.
 */
export function findBlock(index: BlockIndex, id: unknown, going = false): BlockNode {
	const parts = typeof id === 'string' ? ID.exec(id) : null;
	if (!parts) {
		throw new BlockEditError('INVALID_ARGUMENTS', t('「{id}」不是块的编号', { id: String(id).slice(0, 80) }), t('用 read_page 加 blocks: true 读出编号，原样填进来'));
	}
	const [, says, under, before, after, section, page, alone, nth, order] = parts as unknown as string[];
	const same = index.entries.filter((entry) => entry.says === says);
	if (page === index.page) {
		const entry = index.entries[Number.parseInt(order!, 36)];
		if (entry?.says === says) return entry.node;
	}
	const only = alone === '1' && same.length === 1;
	const sections = index.sections.flatMap((each, at) => (each === section ? [at] : []));
	if (sections.length === 1 && (only || !going)) {
		const entry = same.find((each) => each.section === sections[0] && each.nth === Number.parseInt(nth!, 36));
		if (entry) return entry.node;
	}
	if (only) {
		const entry = same[0]!;
		const [first, last] = index.span.get(entry.node)!;
		// A neighbour there are several of (「待定」, a divider) tells nothing.
		const beside = (at: number, said: string) => {
			const leaf = index.leaves[at];
			return digest(leaf?.says ?? '', 4) === said && (!leaf || index.leafCount.get(leaf.says) === 1);
		};
		if (digest(entry.under, 4) === under && (beside(first - 1, before!) || beside(last + 1, after!))) return entry.node;
	}
	if (same.length) {
		throw new BlockEditError('AMBIGUOUS_TARGET', t('这一页读过以后改了，认不准是哪一块'), t('从 candidates 里挑出要改的那一块，用它的新编号重发；不用重读整页'), candidatesOf(index, same.map((entry) => entry.node)));
	}
	// It says something else now, or is gone: what is where it was, between its neighbours.
	const near = index.entries.filter((entry) => digest(entry.under, 4) === under && (digest(entry.before, 4) === before || digest(entry.after, 4) === after));
	throw new BlockEditError('BLOCK_CHANGED', t('这一块读过以后改了，或者不在了'), t('重新读这一页（read_page 加 blocks: true，可用 heading 只读一节），看过现在的内容再改'), candidatesOf(index, near.map((entry) => entry.node)));
}

/** The blocks from `id` to `through`, one beside another in the same block (only `id`'s when `through` is not given); each found as one to be taken from where it is. */
export function findRun(index: BlockIndex, id: unknown, through?: unknown): BlockNode[] {
	const first = findBlock(index, id, true);
	if (through === undefined) return [first];
	const last = findBlock(index, through, true);
	const beside = first.parent!.children!;
	if (last.parent !== first.parent || last.from < first.from) throw new BlockEditError('INVALID_ARGUMENTS', t('id 和 through 要在同一层，through 在后面'), t('id 写第一块，through 写挨着的最后一块；不在同一层的分几条移'));
	return beside.slice(beside.indexOf(first), beside.indexOf(last) + 1);
}

/** The heading a section is named by (its words, or its block's id), and the blocks under it: to the next heading as high. */
export function findSection(index: BlockIndex, named: string): { heading: BlockNode; from: number; to: number } {
	const blocks = index.root.children!;
	let heading: BlockNode | undefined;
	if (ID.test(named)) {
		heading = findBlock(index, named);
		if (heading.type !== 'heading' || heading.parent !== index.root) throw new BlockEditError('INVALID_ARGUMENTS', t('section 给的编号不是标题'), t('给标题的文字，或标题那一块的编号'));
	} else {
		const wanted = named.trim();
		const headings = blocks.filter((node) => node.type === 'heading');
		const words = (node: BlockNode) => wordsOf(node.read).trim();
		let found = headings.filter((node) => words(node) === wanted);
		// Written with its #s.
		if (!found.length) found = headings.filter((node) => words(node) === wanted.replace(/^#{1,6}\s+/u, ''));
		if (found.length > 1) throw new BlockEditError('AMBIGUOUS_TARGET', t('这一页有 {count} 个标题叫「{heading}」', { count: found.length, heading: wanted }), t('从 candidates 里挑一个，把它的编号填进 section'), candidatesOf(index, found));
		heading = found[0];
		if (!heading) throw new BlockEditError('INVALID_ARGUMENTS', t('这一页没有标题「{heading}」', { heading: wanted }), t('先用 read_page 加 outline: true 看有哪些标题'));
	}
	const from = blocks.indexOf(heading);
	const next = blocks.findIndex((node, at) => at > from && node.type === 'heading' && Number(node.read.depth) <= Number(heading!.read.depth));
	return { heading, from, to: next < 0 ? blocks.length : next };
}
