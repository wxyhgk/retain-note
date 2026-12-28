import { Fragment, Slice, type Node as ProseNode, type Schema } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@milkdown/prose/state';
import type { Step } from '@milkdown/prose/transform';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { BlockRangeSelection, coveredRange } from '@blog/editor-kit/blocks/block-range.ts';
import { containerBlock } from '@blog/editor-kit/blocks/containers.ts';
import { undoBoundary } from '@blog/editor-kit/undo-boundary.ts';
import { pageLinked } from './page-line.ts';

/**
 * 移到…: blocks of the page moved to the end of another page, as Notion's「Move to」. Dragged by their handle (or as blocks
 * selected) onto a page block of this page, or onto a page in the tree; or the block menu's「移到…」, which asks which
 * page. The blocks are held here (what they are, as Markdown, the page's files they show, the pages they are blocks
 * of), taken out of the page once the other page has them, and put back where they were (撤销). The other page is
 * written by the RetainNote around the editor (wiring/move-blocks.ts).
 *
 * From Ramet: packages/web/src/editor/page-drop.ts (moveBlockToPage: written to the other page first, taken out here
 * only then; a page block's own page is not where its block goes; the drop's mark on the page block). Ramet moves the
 * Yjs document's nodes; here the page's Markdown, the files it shows copied along.
 */

/** Blocks held to be moved: what is written to the other page, and where they were here. */
export type HeldBlocks = {
	/** The blocks as Markdown, as the page saves them. */
	readonly markdown: string;
	/** The page's files they show (`img/a.png`, `assets/paper.pdf`). */
	readonly files: readonly string[];
	/** The pages they are blocks of (a line that is only a link to one), by folder name. */
	readonly pages: readonly string[];
	/** How many blocks. */
	readonly count: number;
};

/** A place in a document, followed through what is done to it (as the editor's history maps its steps). */
type Place = { doc: ProseNode; from: number; to: number; lost: boolean };

/** What is held, and, once taken out, how to put it back. */
type Held = HeldBlocks & {
	place: Place;
	/** The blocks as they were in the page (their list, when they are a list's items): put back as they were. */
	slice: Slice;
	/** Once taken out: the document after, the steps that took them out (from `before`), where they go back, its index at the top. */
	out?: { before: ProseNode; after: ProseNode; steps: Step[]; back: Place; index: number };
};

/** The places followed now: each mapped through every transaction of the document it is in. */
const followed = new Set<Place>();

function follow(doc: ProseNode, from: number, to: number): Place {
	const place = { doc, from, to, lost: false };
	followed.add(place);
	return place;
}

/** Followed through each transaction (a remote one of 实时协同 replaces the whole document: lost then, found again by its content). */
export const movedBlocksPlugin = () =>
	new Plugin({
		state: {
			init: () => null,
			apply(tr) {
				if (!tr.docChanged) return null;
				for (const place of followed) {
					if (place.doc !== tr.before) continue;
					const from = tr.mapping.mapResult(place.from, 1);
					const to = tr.mapping.mapResult(place.to, -1);
					place.lost ||= from.deleted || to.deleted;
					place.from = from.pos;
					place.to = Math.max(from.pos, to.pos);
					place.doc = tr.doc;
				}
				return null;
			},
		},
	});
/** The same, as the editor takes its plugins. */
export const movedBlocksPlugins = $prose(movedBlocksPlugin);

/** The text of a page with `markdown` at its end, as blocks of their own. */
export function withBlocksAtEnd(source: string, markdown: string): string {
	return `${source.replace(/\s*$/u, '')}\n\n${markdown}\n`;
}

/** The text of a page without `markdown` where it was put at its end (the last place it is), nor the blank lines round it; null when it is not there as put. */
export function withoutBlocks(source: string, markdown: string): string | null {
	// Blocks of their own: from the start of a line after a blank one, to the end of a line.
	let at = source.lastIndexOf(markdown);
	while (at >= 0 && !((at === 0 || source.slice(0, at).endsWith('\n\n')) && /^(?:\n|$)/u.test(source.slice(at + markdown.length)))) at = at ? source.lastIndexOf(markdown, at - 1) : -1;
	if (at < 0) return null;
	const before = source.slice(0, at).replace(/\n+$/u, '');
	const after = source.slice(at + markdown.length).replace(/^\n+/u, '');
	return after ? `${before}\n\n${after}` : `${before}\n`;
}

/** The blocks selected (as blocks: by their handle, or dragged out from the margin), whole: none for text selected. */
function selectedBlocks(state: EditorState): { from: number; to: number } | null {
	const { selection, doc } = state;
	if (selection instanceof BlockRangeSelection) return coveredRange(doc, selection.from, selection.to);
	if (selection instanceof NodeSelection && selection.node.isBlock) return { from: selection.from, to: selection.to };
	return null;
}

/** The blocks between `from` and `to` (one level of the document), as a page of their own: a list's items in their list. */
export function blocksAsPage(schema: Schema, doc: ProseNode, from: number, to: number): { page: ProseNode; slice: Slice } | null {
	const $from = doc.resolve(from);
	const slice = doc.slice(from, to);
	if (!slice.content.size) return null;
	const top = schema.topNodeType;
	let content = slice.content;
	// Items of a list, rows, columns: in what holds them (its kind, as it was), else they are not blocks of a page.
	if (!top.validContent(content)) content = Fragment.from($from.parent.type.create($from.parent.attrs, content));
	if (!top.validContent(content)) return null;
	return { page: top.create(null, content), slice };
}

/** The pages blocks are blocks of: lines that are only a link to a page, anywhere in them (a list, a callout). */
export function pagesIn(page: Pick<ProseNode, 'descendants'>): string[] {
	const found = new Set<string>();
	page.descendants((node) => {
		const slug = pageLinked(node);
		if (slug) found.add(slug);
		return !node.isTextblock;
	});
	return [...found];
}

/**
 * The blocks selected in `view`, held to be moved: their Markdown (`write`), the files they show (`filesOf`), the pages
 * they are blocks of. Null when no blocks are selected (text is, or nothing).
 */
export function holdBlocks(view: EditorView, write: (page: ProseNode) => string, filesOf: (slice: Slice, markdown: string) => string[]): HeldBlocks | null {
	const range = selectedBlocks(view.state);
	if (!range) return null;
	const made = blocksAsPage(view.state.schema, view.state.doc, range.from, range.to);
	if (!made) return null;
	const markdown = write(made.page).trim();
	if (!markdown) return null;
	let count = 0;
	made.slice.content.forEach(() => (count += 1));
	const held: Held = {
		markdown,
		files: filesOf(made.slice, markdown),
		pages: pagesIn(made.page),
		count,
		place: follow(view.state.doc, range.from, range.to),
		slice: made.slice,
	};
	return held;
}

/** Where `content` is in `doc` now, at any level (found by what it is): null when it is not there as it was. */
function findContent(doc: ProseNode, content: Fragment): { from: number; to: number } | null {
	const first = content.firstChild;
	if (!first) return null;
	let found: { from: number; to: number } | null = null;
	doc.descendants((node, pos) => {
		if (found) return false;
		if (node.eq(first) && pos + content.size <= doc.content.size && doc.slice(pos, pos + content.size).content.eq(content)) {
			found = { from: pos, to: pos + content.size };
			return false;
		}
		return !node.isTextblock;
	});
	return found;
}

/** The index at the top of the document of the block `pos` is in, or before which it is. */
function topIndex(doc: ProseNode, pos: number): number {
	return doc.resolve(Math.max(0, Math.min(pos, doc.content.size))).index(0);
}

/**
 * The blocks held taken out of the page `view` shows, as one step to undo (⌘Z puts them back here only; the page they
 * went to keeps its copy). Found where they are now (moved by what was typed since), else by what they are; false
 * when they are no longer there as they were (changed meanwhile), and nothing is taken out.
 */
export function takeOut(view: EditorView, blocks: HeldBlocks): boolean {
	const held = blocks as Held;
	const { place } = held;
	const { doc } = view.state;
	let range: { from: number; to: number } | null = null;
	if (place.doc === doc && !place.lost && doc.slice(place.from, place.to).content.eq(held.slice.content)) range = { from: place.from, to: place.to };
	range ??= findContent(doc, held.slice.content);
	followed.delete(place);
	if (!range) return false;
	const cover = coveredRange(doc, range.from, range.to);
	// The last blocks of a column: the column goes too.
	const holder = containerBlock(doc.resolve(cover.from).parent.type.name);
	const tr = holder?.takeOut?.(view.state.tr, cover.from, cover.to) ?? view.state.tr.deleteRange(cover.from, cover.to);
	// The page emptied: an empty paragraph left to write in (as deleting every block leaves it).
	if (!tr.doc.childCount && view.state.schema.nodes.paragraph) tr.insert(0, view.state.schema.nodes.paragraph.create());
	const at = tr.mapping.map(cover.from, -1);
	undoBoundary(view.state, tr);
	view.dispatch(tr.scrollIntoView());
	held.out = { before: doc, after: tr.doc, steps: [...tr.steps], back: follow(tr.doc, at, at), index: topIndex(doc, cover.from) };
	return true;
}

/**
 * The blocks taken out put back in the page `view` shows (it is theirs: the caller sees to it), as one step to undo:
 * nothing done since, exactly as they were; else where they were (moved by what was done since), or, that not known
 * (the page shown anew), before the block that was where they were at the top. `parse` makes the blocks of their
 * Markdown, for a page shown anew (its nodes are another editor's). Whether they are back.
 */
export function putBack(view: EditorView, blocks: HeldBlocks, parse: (markdown: string) => ProseNode | null): boolean {
	const held = blocks as Held;
	const out = held.out;
	if (!out) return false;
	followed.delete(out.back);
	held.out = undefined;
	const { state } = view;
	let tr = state.tr;
	if (state.doc === out.after) {
		// Nothing done since: the steps undone, last first.
		const docs = [out.before];
		for (const step of out.steps.slice(0, -1)) docs.push(step.apply(docs[docs.length - 1]!).doc!);
		for (let index = out.steps.length - 1; index >= 0; index -= 1) tr.step(out.steps[index]!.invert(docs[index]!));
	} else if (out.back.doc === state.doc && !out.back.lost && state.schema === held.slice.content.firstChild?.type.schema) {
		tr = tr.replace(out.back.from, out.back.from, held.slice);
	} else {
		const parsed = parse(held.markdown);
		if (!parsed?.content.size) return false;
		const index = Math.min(out.index, state.doc.childCount);
		let at = 0;
		for (let child = 0; child < index; child += 1) at += state.doc.child(child).nodeSize;
		tr = tr.insert(at, parsed.content);
	}
	if (!tr.docChanged) return false;
	undoBoundary(state, tr);
	view.dispatch(tr.scrollIntoView());
	return true;
}

/** Lets go of blocks held and not moved (the move given up). */
export function letGo(blocks: HeldBlocks): void {
	followed.delete((blocks as Held).place);
}

/** What the editor asks of the RetainNote around it when blocks are dropped on a page block of the page. */
export type PageBlockDrop = {
	/** Whether the blocks being dragged can go to the page `slug` (not the page they are in, nor one of theirs or under it). */
	accepts(slug: string): boolean;
	/** The blocks dragged moved to the page `slug`. */
	drop(slug: string): void;
};

/** The page block (where it is, its page's folder name) under the pointer, in `view`, when the drop is into it: its middle, not its edges. */
function pageBlockAt(view: EditorView, event: DragEvent): { pos: number; slug: string } | null {
	const element = event.target instanceof Element ? event.target.closest<HTMLElement>('p.pm-page-link') : null;
	if (!element || !view.dom.contains(element)) return null;
	// Near its top or bottom edge: above it or below it, as any block (the drop's line), not into it.
	const box = element.getBoundingClientRect();
	const at = box.height ? (event.clientY - box.top) / box.height : 0.5;
	if (at < 0.2 || at > 0.8) return null;
	let pos: number;
	try {
		pos = view.posAtDOM(element, 0) - 1;
	} catch {
		return null;
	}
	const node = view.state.doc.nodeAt(pos);
	const slug = node ? pageLinked(node) : null;
	return slug ? { pos, slug } : null;
}

/** Whether blocks of `view` are being dragged (by their handle, or selected as blocks), not text nor anything from elsewhere. */
export function draggingBlocks(view: EditorView): boolean {
	return Boolean(view.dragging?.move && selectedBlocks(view.state));
}

const markKey = new PluginKey<number | null>('retainnote-blocks-into-page');

/**
 * Blocks dragged onto a page block of the page: into that page, the page block marked (a decoration: a class put on the
 * paragraph itself is the editor's to redraw), no line of where they would go here, as Ramet's page_ref drop. Listened
 * to on the document first (capture), before the editor's own drop and its line. Dragged onto one of themselves, or a
 * page that cannot take them (the page they are in, one of theirs, one under it): as before.
 */
export const pageBlockDropPlugins = (host: PageBlockDrop) =>
	$prose(
		() =>
			new Plugin<number | null>({
				key: markKey,
				state: {
					init: () => null,
					apply: (tr, marked) => {
						const next = tr.getMeta(markKey) as number | null | undefined;
						if (next !== undefined) return next;
						return marked === null || !tr.docChanged ? marked : null;
					},
				},
				props: {
					decorations(state) {
						const pos = markKey.getState(state);
						const node = pos === null || pos === undefined ? null : state.doc.nodeAt(pos);
						return node && pos !== null && pos !== undefined ? DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'is-blocks-drop' })]) : null;
					},
				},
				view: (editorView) => {
					/** The editor's line of where the blocks would go, not shown (retainnote-page.css): into a page, or out over the tree. */
					const hideLine = (hidden: boolean) => editorView.dom.parentElement?.classList.toggle('pm-dropping-into-page', hidden);
					const mark = (pos: number | null) => {
						hideLine(pos !== null);
						if (editorView.isDestroyed || markKey.getState(editorView.state) === pos) return;
						editorView.dispatch(editorView.state.tr.setMeta(markKey, pos).setMeta('addToHistory', false));
					};
					const target = (event: DragEvent) => {
						if (!editorView.editable || !draggingBlocks(editorView)) return null;
						const found = pageBlockAt(editorView, event);
						if (!found) return null;
						const { from, to } = editorView.state.selection;
						if (found.pos >= from && found.pos < to) return null;
						return host.accepts(found.slug) ? found : null;
					};
					const over = (event: DragEvent) => {
						const found = target(event);
						if (!found) {
							mark(null);
							// Out of the editor (over a page in the tree): its line was left where the pointer went out.
							const area = editorView.dom.closest('.crepe-host') ?? editorView.dom.parentElement;
							if (draggingBlocks(editorView) && event.target instanceof Node && !area?.contains(event.target)) hideLine(true);
							return;
						}
						event.preventDefault();
						event.stopPropagation();
						if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
						mark(found.pos);
					};
					const drop = (event: DragEvent) => {
						const found = target(event);
						mark(null);
						if (!found) return;
						event.preventDefault();
						event.stopPropagation();
						host.drop(found.slug);
					};
					const end = () => {
						mark(null);
						hideLine(false);
					};
					// WebKit lets go only where the drag's coming in (dragenter) was taken too, not its moving (dragover) alone.
					document.addEventListener('dragenter', over, true);
					document.addEventListener('dragover', over, true);
					document.addEventListener('drop', drop, true);
					document.addEventListener('dragend', end, true);
					return {
						destroy() {
							editorView.dom.parentElement?.classList.remove('pm-dropping-into-page');
							document.removeEventListener('dragenter', over, true);
							document.removeEventListener('dragover', over, true);
							document.removeEventListener('drop', drop, true);
							document.removeEventListener('dragend', end, true);
						},
					};
				},
			}),
	);
