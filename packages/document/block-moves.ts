import { t } from '@blog/i18n/index.mjs';
import { findArticleReferences, movedPath, rewriteMovedReferences } from '@blog/markdown/articles/article-references.mjs';
import { parseArticle } from '@blog/markdown/syntax.mjs';

import { editBlocks, type BlockEdit, type BlockPlace } from './block-edits.ts';
import { BlockEditError, findBlock, findRun, findSection, idOf, indexBlocks, type BlockIndex } from './block-ids.ts';
import { blocksIn, linePrefix, ownText, readBlockTree, type BlockNode, type MdNode } from './block-tree.ts';

/**
 * Blocks taken from one page to another, with the footnotes and link definitions they use: a definition the page they
 * leave still uses stays there too, and one whose name stands for something else in the other page gets another name.
 * What uses and what defines a name is told by the page as parsed: `[^a]` in a code block is neither. Only texts are
 * worked out here; the files and the pages under these are the caller's.
 */

type Kind = 'footnote' | 'link';
/** A place that uses a name: from where to where in the body. */
type Use = { key: string; from: number; to: number; node: MdNode };
type Definition = { key: string; kind: Kind; block: BlockNode; /** Its name as written, and where. */ label: string; at: number };
type Page = {
	body: string;
	index: BlockIndex;
	uses: Use[];
	definitions: Definition[];
	/** What each name stands for: the first that defines it. */
	first: Map<string, Definition>;
};
/** A name changed as its definition went to another page: `[^a]` to `[^a-2]`, `[r]` to `[r-2]`. */
export type RenamedDefinition = { from: string; to: string };

const keyOf = (kind: Kind, identifier: unknown) => `${kind} ${String(identifier)}`;
const written = (kind: Kind, label: string) => (kind === 'footnote' ? `[^${label}]` : `[${label}]`);
const isDefinition = (node: BlockNode) => node.type === 'footnote_def' || node.type === 'link_def';
const newlineOf = (body: string) => (body.includes('\r\n') ? '\r\n' : '\n');

function usesIn(body: string): Use[] {
	const uses: Use[] = [];
	const look = (node: MdNode): void => {
		const kind = node.type === 'footnoteReference' ? 'footnote' : node.type === 'linkReference' || node.type === 'imageReference' ? 'link' : null;
		if (kind) uses.push({ key: keyOf(kind, node.identifier), from: node.position!.start.offset!, to: node.position!.end.offset!, node });
		node.children?.forEach(look);
	};
	look(parseArticle(body) as unknown as MdNode);
	return uses;
}

function readPage(body: string, index = indexBlocks(body)): Page {
	const definitions = [...blocksIn(index.root)].filter(isDefinition).map((block): Definition => {
		const kind = block.type === 'footnote_def' ? 'footnote' : 'link';
		const label = /^\[\^?((?:\\[\s\S]|[^\]\\])*)\]:/u.exec(body.slice(block.from, block.to))![1]!;
		return { key: keyOf(kind, block.read.identifier), kind, block, label, at: block.from + (kind === 'footnote' ? 2 : 1) };
	});
	const first = new Map<string, Definition>();
	for (const each of definitions) if (!first.has(each.key)) first.set(each.key, each);
	return { body, index, uses: usesIn(body), definitions, first };
}

const holds = (outer: { from: number; to: number }, inner: { from: number; to: number }) => outer.from <= inner.from && inner.to <= outer.to;
const within = (outers: Iterable<BlockNode>, inner: { from: number; to: number }) => [...outers].some((outer) => holds(outer, inner));
const outermost = (nodes: BlockNode[]) => nodes.filter((node) => !nodes.some((other) => other !== node && holds(other, node)));

/** The definitions `nodes` use, and those use in turn. */
function usedBy(page: Page, nodes: readonly BlockNode[]): Set<BlockNode> {
	const found = new Set<BlockNode>();
	const rest = [...nodes];
	for (let node = rest.pop(); node; node = rest.pop()) {
		for (const use of page.uses) {
			const block = holds(node, use) ? page.first.get(use.key)?.block : undefined;
			if (!block || found.has(block)) continue;
			found.add(block);
			rest.push(block);
		}
	}
	return found;
}

/**
 * What goes with blocks and what stays. `run`: the blocks that leave the page; `taken`: those of them whose text is
 * wanted elsewhere. `travels`: these and the definitions they use, in the order they are in; `going`: all that leaves;
 * `copies`: definitions in a block that leaves, which the page still uses, to be written again. A definition among
 * `taken` that only the page left behind uses stays and does not travel.
 */
function divide(page: Page, run: readonly BlockNode[], taken: readonly BlockNode[] = run): { travels: BlockNode[]; going: BlockNode[]; copies: BlockNode[] } {
	const words = taken.filter((node) => !isDefinition(node));
	let travels = words.length ? words : [...taken];
	for (;;) {
		const needed = usedBy(page, travels);
		const carried = outermost([...needed].filter((node) => !within(taken, node)));
		// A footnote the blocks are taken out of stays, as what is left of it.
		const going = new Set([...run, ...carried.filter((node) => !within([node], run[0]!))]);
		const copies = new Set<BlockNode>();
		for (let again = true; again;) {
			again = false;
			for (const use of page.uses) {
				if (within(going, use) && !within(copies, use)) continue;
				const block = page.first.get(use.key)?.block;
				if (!block || !within(going, block) || within(copies, block)) continue;
				if (going.has(block)) going.delete(block);
				else copies.add(block);
				again = true;
			}
		}
		const now = taken.filter((node) => !words.length || !isDefinition(node) || needed.has(node) || going.has(node));
		const order = (one: BlockNode, other: BlockNode) => one.from - other.from;
		if (now.length === travels.length || !words.length) return { travels: [...now, ...carried.sort(order)], going: [...going].sort(order), copies: outermost([...copies]).sort(order) };
		travels = now;
	}
}

/** What a block says, names left out: each stands for what it is defined as. The same in two pages: it reads the same in both. */
function saying(page: Page, node: BlockNode): string {
	const open: string[] = [];
	const blockSays = (block: BlockNode): unknown => {
		const { type, identifier: _identifier, label: _label, title, children, ...read } = block.read;
		return [block.type, plain(read), type === 'callout' ? null : title, block.children ? block.children.map(blockSays) : (children ?? []).map(says)];
	};
	const plain = (read: Record<string, unknown>) => Object.entries(read).filter(([key]) => !['position', 'data', 'spread', 'gap', 'titleNodes'].includes(key)).concat(Array.isArray(read.titleNodes) ? [['titleNodes', (read.titleNodes as MdNode[]).map(says)]] : []);
	const says = (each: MdNode): unknown => {
		const { children, identifier, label: _label, referenceType: _how, ...read } = each;
		const inner = children?.map(says) ?? null;
		if (!/Reference$/u.test(each.type)) return [plain(read), inner];
		const key = keyOf(each.type === 'footnoteReference' ? 'footnote' : 'link', identifier);
		const definition = page.first.get(key);
		const at = open.indexOf(key);
		if (!definition || at >= 0) return [plain(read), inner, at];
		open.push(key);
		const means = blockSays(definition.block);
		open.pop();
		return [plain(read), inner, means];
	};
	return JSON.stringify(blockSays(node), (_key, value) => (typeof value === 'string' ? value.replace(/\r\n?/gu, '\n') : value));
}

type Splice = { from: number; to: number; text: string };

/** The Markdown of `nodes` with `splices` made in it, parted as they are in the page where they are one beside another. */
function textOf(page: Page, nodes: readonly BlockNode[], splices: readonly Splice[]): string {
	const newline = newlineOf(page.body);
	const parts: Array<{ from: number; to: number; last: BlockNode }> = [];
	for (const node of nodes) {
		const part = parts.at(-1);
		const beside = node.parent!.children!;
		if (part && beside[beside.indexOf(node) - 1] === part.last) Object.assign(part, { to: node.to, last: node });
		else parts.push({ from: node.from, to: node.to, last: node });
	}
	return parts.map((part) => {
		const mine = splices.filter((splice) => holds(part, splice)).sort((one, other) => other.from - one.from || other.to - one.to);
		if (!linePrefix(page.body, part.from)) {
			return mine.reduce((text, { from, to, text: put }) => text.slice(0, from - part.from) + put + text.slice(to - part.from), page.body.slice(part.from, part.to));
		}
		const { text, at } = ownText(page.body, part);
		return mine.reduce((own, splice) => own.slice(0, at.indexOf(splice.from)) + splice.text + own.slice(at.indexOf(splice.to)), text).replaceAll('\n', newline);
	}).join(newline.repeat(2));
}

/** Where a use of a name is written anew to use `label`. */
function useAs(body: string, { from, to, node }: Use, label: string): Splice {
	if (node.type === 'footnoteReference') return { from: from + 2, to: to - 1, text: label };
	// `[words]` alone uses its words as the name: they stay, the name is put after them.
	if (node.referenceType === 'shortcut') return { from: to, to, text: `[${label}]` };
	if (node.referenceType === 'collapsed') return { from: to - 1, to: to - 1, text: label };
	const name = /\[((?:\\[\s\S]|[^[\]\\])*)\]$/u.exec(body.slice(from, to))![1]!;
	return { from: to - 1 - name.length, to: to - 1, text: label };
}

/** The names of `definitions` that `target` writes without defining them: with a definition put in, those words would become a link or a footnote. */
function wouldWake(target: Page, definitions: readonly Definition[]): Set<string> {
	const missing = definitions.filter(({ key }) => !target.first.has(key));
	if (!missing.length) return new Set();
	const above = `${missing.map(({ kind, label }) => `${written(kind, label)}: x`).join('\n\n')}\n\n<!---->\n\n`;
	const keys = new Set(missing.map(({ key }) => key));
	return new Set(usesIn(above + target.body).filter(({ key, from }) => from >= above.length && keys.has(key)).map(({ key }) => key));
}

/**
 * The names of what travels, made to fit another page: a definition that page has already, the same, is not written
 * twice; one of the same name that says something else gets the next free name (`a-2`), and what uses it follows.
 */
function fit(page: Page, travels: readonly BlockNode[], target: Page): { nodes: BlockNode[]; splices: Splice[]; renamed: RenamedDefinition[]; shared: Definition[] } {
	const shares = new Map<Definition, Definition>();
	const mine = page.definitions.filter(({ block }) => within(travels, block));
	// What a name stands for keeps it before another of the same name that nothing uses.
	mine.sort((one, other) => Number(page.first.get(other.key) === other) - Number(page.first.get(one.key) === one));
	const wakes = travels.every(isDefinition) ? new Set<string>() : wouldWake(target, mine);
	const labels = new Map<Definition, string>();
	const taken = new Set<string>();
	const texts = [page.body, target.body].map((text) => text.toLowerCase());
	for (const definition of mine) {
		const { key, kind, block, label } = definition;
		const same = (name: string) => {
			const there = target.first.get(name);
			return there !== undefined && travels.includes(block) && page.first.get(key) === definition && !taken.has(name) && saying(target, there.block) === saying(page, block) ? there : null;
		};
		let there = same(key);
		if (!there && (target.first.has(key) || taken.has(key) || wakes.has(key))) {
			for (let number = 2; ; number += 1) {
				const name = `${key}-${number}`;
				there = same(name);
				// Written anywhere, even as mere words, it is left alone.
				if (!there && (target.first.has(name) || taken.has(name) || texts.some((text) => text.includes(written(kind, `${label}-${number}`).toLowerCase())))) continue;
				labels.set(definition, `${label}-${number}`);
				if (!there) taken.add(name);
				break;
			}
		} else if (!there) taken.add(key);
		if (there) shares.set(definition, there);
	}
	const splices: Splice[] = [...labels].map(([{ at, label }, name]) => ({ from: at, to: at + label.length, text: name }));
	for (const use of page.uses) {
		const label = within(travels, use) ? labels.get(page.first.get(use.key)!) : undefined;
		if (label !== undefined) splices.push(useAs(page.body, use, label));
	}
	return {
		nodes: travels.filter((node) => !mine.some((definition) => definition.block === node && shares.has(definition))),
		splices,
		renamed: [...labels].map(([{ kind, label }, name]) => ({ from: written(kind, label), to: written(kind, name) })),
		shared: [...shares.values()],
	};
}

/** The end of a page, for definitions: before a code block never closed, in which all would be code. */
function endOf(index: BlockIndex): BlockPlace {
	const blocks = index.root.children!;
	const last = blocks.at(-1);
	const open = last && readBlockTree(`${index.body.trimEnd()}\n\n.`).children!.length === blocks.length;
	return open ? { before: idOf(index, last) } : { at: 'end' };
}

/** The article's own files `nodes` name (`img/a.png`), their definitions' too. */
function filesOf(body: string, nodes: readonly BlockNode[]): string[] {
	// A body that begins with a divider is not one with properties: a line before it.
	const found = findArticleReferences(`\n${body}`).filter(({ start, end }) => within(nodes, { from: start - 1, to: end - 1 }));
	return [...new Set(found.map(({ path }) => path))];
}

export type TakenBlocks = {
	/** Their Markdown, with the definitions they use (after them) and without those only the rest of the page uses. */
	markdown: string;
	/** The pages they have a block of. */
	pages: string[];
	/** The article's own files they name. */
	files: string[];
	/** The changes that take them out of their page (editBlocks): with the definitions nothing uses then; one still used stays. */
	leave: BlockEdit[];
};

function takenFrom(page: Page, { travels, going, copies }: ReturnType<typeof divide>): TakenBlocks {
	const { index, body } = page;
	return {
		markdown: textOf(page, travels, []),
		pages: [...new Set(travels.flatMap((node) => [node, ...blocksIn(node)]).flatMap((node) => node.page ?? []))],
		files: filesOf(body, travels),
		leave: [
			...going.map((node): BlockEdit => ({ op: 'delete', id: idOf(index, node) })),
			...(copies.length ? [{ op: 'insert', markdown: copies.map((node) => ownText(body, node).text).join('\n\n'), ...endOf(index) } satisfies BlockEdit] : []),
		],
	};
}

/** What taking the blocks `run` out of their page takes with it; `taken`: those of them whose text is wanted (a section without its heading). */
export function takeBlocks(index: BlockIndex, run: readonly BlockNode[], taken: readonly BlockNode[] = run): TakenBlocks {
	const page = readPage(index.body, index);
	return takenFrom(page, divide(page, run, taken));
}

/**
 * `markdown` with its footnotes and link definitions made to fit `target`, the page it is to be put in: see `fit`. The
 * rest of it is as it was. For a page's text put in the page above it.
 */
export function withDefinitionsFor(target: string, markdown: string): { markdown: string; renamed: RenamedDefinition[] } {
	const page = readPage(markdown);
	const blocks = page.index.root.children!;
	if (!page.definitions.length) return { markdown, renamed: [] };
	const { nodes, splices, renamed } = fit(page, blocks, readPage(target));
	if (nodes.length === blocks.length && !splices.length) return { markdown, renamed };
	return { markdown: textOf(page, nodes, splices), renamed };
}

/** `body` with what it says of its own files changed: `files[path]` in place of `path`, all at once. */
function relinked(body: string, files: Readonly<Record<string, string>>): string {
	const rest = new Map(Object.entries(files).filter(([from, to]) => from !== to));
	let next = `\n${body}`;
	while (rest.size) {
		// `a` to `b` and `b` to `c`: `b` first, or what was `a` would end as `c`.
		const one = [...rest].find(([from, to]) => ![...rest.keys()].some((other) => other !== from && movedPath(to, other, '') !== null));
		if (!one) throw new BlockEditError('INVALID_ARGUMENTS', t('文件的新名字互相占用'), t('给搬过去的文件换成没用过的名字'));
		next = rewriteMovedReferences(next, ...one).source;
		rest.delete(one[0]);
	}
	return next.slice(1);
}

/** The blocks to move: from `id` to `through` (one beside another; only `id`'s without it), or a section with its heading. */
export type BlocksToMove = { id: string; through?: string; section?: undefined } | { section: string; id?: undefined; through?: undefined };

export type BlocksMoved = {
	/** The page they leave; `merged`: as in BlockEditPlan. */
	source: { body: string; merged: string[] };
	/** The page they go to: what they are called there, the line the first is on; `activated`: blocks where a name written without a definition has one now. */
	target: { body: string; ids: string[]; line?: number; merged: string[]; activated: string[] };
	/** The pages they have a block of: one under the page they leave goes under the other. */
	pages: string[];
	/** The files of the page they leave that they name, to be copied. */
	files: string[];
	renamed: RenamedDefinition[];
};

/** A list as its items, as one moved beside another becomes part of it. */
const loose = (nodes: readonly BlockNode[]) => nodes.flatMap((node) => (node.type === 'list' ? node.children! : [node]));

/**
 * The two pages once the blocks `what` of `source` are put at `place` in `target`, each block named as in its own body.
 * They say there what they said, or nothing is moved (STRUCTURE_CHANGED). `files`: the names their files have in the
 * other page, where they are not the same; `files` in the result says which to copy, so it is asked first without.
 */
export function moveBlocksToPage(source: string, target: string, what: BlocksToMove, place: BlockPlace, { files = {} }: { files?: Readonly<Record<string, string>> } = {}): BlocksMoved {
	const from = readPage(source);
	const { index } = from;
	const section = what.section === undefined ? null : findSection(index, what.section);
	const run = section ? index.root.children!.slice(section.from, section.to) : findRun(index, what.id, what.through);
	const parted = divide(from, run);
	const taken = takenFrom(from, parted);
	const left = editBlocks(source, taken.leave);

	// The same blocks in the page with its files' new names: a block's place among all of them does not change.
	const page = Object.keys(files).length ? readPage(relinked(source, files)) : from;
	const [mine, theirs] = [from, page].map((each) => [...blocksIn(each.index.root)]) as [BlockNode[], BlockNode[]];
	const travels = parted.travels.map((node) => theirs[mine.indexOf(node)]!);
	const others = new Set(Object.values(files));
	const missed = filesOf(page.body, travels).filter((path) => files[path] !== undefined && files[path] !== path && !others.has(path));
	if (missed.length) throw new BlockEditError('STRUCTURE_CHANGED', t('没有移：指向「{path}」的写法改不了名字', { path: missed[0]! }), t('先把这个链接的地址写成普通的相对路径'));

	const there = readPage(target);
	const { nodes, splices, renamed, shared } = fit(page, travels, there);
	const own = nodes.filter((node) => run.includes(mine[theirs.indexOf(node)]!));
	const carried = nodes.filter((node) => !own.includes(node));
	const edits: BlockEdit[] = [];
	if (own.length) edits.push({ op: 'insert', markdown: textOf(page, own, splices), ...place });
	if (carried.length) edits.push({ op: 'insert', markdown: carried.map((node) => textOf(page, [node], splices)).join('\n\n'), ...endOf(there.index) });
	const put = editBlocks(target, edits);
	const now = readPage(put.body);
	const pages = { source: { body: left.body, merged: left.merged }, pages: taken.pages, files: taken.files, renamed };
	// Only definitions, all there already.
	if (!own.length) return { ...pages, target: { body: put.body, ids: shared.map(({ key }) => idOf(now.index, now.first.get(key)!.block)), merged: [], activated: [] } };

	const [{ ids, line }] = put.results as [(typeof put.results)[number]];
	const is = loose(ids.map((id) => findBlock(now.index, id))).map((node) => ({ node, says: saying(now, node) }));
	const start = (says: string[]) => is.findIndex((_, at) => says.every((each, order) => is[at + order]?.says === each));
	const was = loose(own).map((node) => saying(page, node));
	let activated: string[] = [];
	if (start(was) < 0) {
		// Words like `[^b]`, no footnote where they were, are one where the page defines it.
		const known = outermost(now.definitions.filter(({ key }) => !page.first.has(key)).map(({ block }) => block));
		const awake = readPage(`${known.map((node) => ownText(now.body, node).text).join('\n\n')}\n\n<!---->\n\n${page.body}`);
		const blocks = [...blocksIn(awake.index.root)].slice(-theirs.length);
		const could = loose(own.map((node) => blocks[theirs.indexOf(node)]!)).map((node) => saying(awake, node));
		const at = known.length ? start(could) : -1;
		if (at < 0) throw new BlockEditError('STRUCTURE_CHANGED', t('没有移：这些内容放到那一页会读成别的样子'), t('换一个位置，例如那一节的末尾，或者检查内容里有没有没合上的代码块、公式或 HTML'));
		activated = could.flatMap((says, order) => (says === was[order] ? [] : [idOf(now.index, is[at + order]!.node)]));
	}
	return { ...pages, target: { body: put.body, ids, ...(line ? { line } : {}), merged: put.merged, activated: [...new Set([...put.activated, ...activated])] } };
}
