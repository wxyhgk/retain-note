// From Ramet: packages/web/src/editor/list-drag.ts (a drag over a list item's line in three: the top third before it, the
// bottom third after it, the middle one under it; its own line, moved in for 下一级; one step to undo)
import type { Node as ProseNode, NodeType, Schema } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, Selection, type EditorState, type Transaction } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { undoBoundary } from '../undo-boundary.ts';
import { BlockRangeSelection } from './block-range.ts';
import { containerBlock } from './containers.ts';

/**
 * Blocks dragged over a list item's line, as Notion and Ramet take them: the top third of the line puts them before the
 * item, the bottom third after it (after what is under it too), the middle third under it, one level in. Shown by a line
 * of its own (the editor's, between blocks, hidden meanwhile), moved in when they go under the item.
 *
 * What goes where: items, lists (their items) and paragraphs (each an item) are put in as items: before or after the
 * item, in its list; under it, at the head of the list under it (one made, of its list's kind, when there is none). Any
 * other block (a picture, code, a heading) goes under the item as a block of the item's own (as `- 说明\n\n  ![](…)`
 * is written): only in the middle; before or after an item it goes where the editor's own line says (out of the list).
 *
 * The drag is any drag of the editor's blocks (from a handle, blocks selected, a finger: touch-handles.ts makes the
 * same events), taken on the editor before the editor's own drop (a capture listener, after the one of columns-block.ts:
 * a drop beside a block is its); a drop onto a page (move-blocks.ts, on the document) never comes here.
 */

export type ListDropMode = 'before' | 'after' | 'child';

export type ListDrop = {
	/** The list item the drop is about, where it is now. */
	item: number;
	mode: ListDropMode;
	/** Its line on screen, and how far in the line for under it begins. */
	line: { left: number; right: number; top: number; bottom: number; indent: number };
};

const LIST_TYPES = new Set(['bullet_list', 'ordered_list']);
const isList = (node: ProseNode | null | undefined): boolean => Boolean(node && LIST_TYPES.has(node.type.name));
const isItem = (node: ProseNode | null | undefined): boolean => node?.type.name === 'list_item';

/** What the drag carries: the blocks selected (by the handle, as a range); null for words dragged, or nothing. */
export function draggedBlocks(state: EditorState): { from: number; to: number; nodes: ProseNode[] } | null {
	const { selection } = state;
	if (selection instanceof NodeSelection) {
		return selection.node.isBlock ? { from: selection.from, to: selection.to, nodes: [selection.node] } : null;
	}
	if (!(selection instanceof BlockRangeSelection)) return null;
	const nodes: ProseNode[] = [];
	const $from = state.doc.resolve(selection.from);
	const parent = $from.parent;
	let pos = selection.from;
	for (let index = $from.index(); index < parent.childCount && pos < selection.to; index += 1) {
		const node = parent.child(index);
		nodes.push(node);
		pos += node.nodeSize;
	}
	return nodes.length ? { from: selection.from, to: selection.to, nodes } : null;
}

/** Whether the blocks go in as items: items, lists, paragraphs. */
function asItems(nodes: readonly ProseNode[]): boolean {
	return nodes.every((node) => isItem(node) || isList(node) || node.type.name === 'paragraph');
}

/** The blocks as list items: an item as it is, a list's items, a paragraph made an item. */
function itemsOf(schema: Schema, nodes: readonly ProseNode[]): ProseNode[] | null {
	const item = schema.nodes.list_item;
	if (!item) return null;
	const items: ProseNode[] = [];
	for (const node of nodes) {
		if (isItem(node)) items.push(node);
		else if (isList(node)) node.forEach((child) => items.push(child));
		else {
			const made = item.createAndFill(null, node);
			if (!made) return null;
			items.push(made);
		}
	}
	return items;
}

/** What holds blocks side by side (columns): the pointer goes across them, not down. */
const sideBySide = (node: ProseNode): boolean => containerBlock(node.type.name)?.holds === 'side-by-side';

/**
 * The list item whose own line (its first block, and its padding round it: not what is under it) is at height `y`, the
 * deepest; and that line's box.
 */
export function itemLineAt(view: EditorView, x: number, y: number): { pos: number; node: ProseNode; line: DOMRect; indent: number } | null {
	const visit = (container: ProseNode, base: number): ReturnType<typeof itemLineAt> => {
		let found: ReturnType<typeof itemLineAt> = null;
		const across = sideBySide(container);
		container.forEach((node, offset) => {
			if (found || node.isTextblock || node.isAtom || !node.childCount) return;
			const pos = base + offset;
			const dom = view.nodeDOM(pos);
			if (!(dom instanceof HTMLElement)) return;
			const box = dom.getBoundingClientRect();
			if (!box.height || y < box.top || y > box.bottom || (across && (x < box.left || x > box.right))) return;
			if (isItem(node)) {
				const first = view.nodeDOM(pos + 1);
				const under = node.childCount > 1 ? view.nodeDOM(pos + 1 + node.child(0).nodeSize) : null;
				if (first instanceof HTMLElement) {
					const text = first.getBoundingClientRect();
					const bottom = under instanceof HTMLElement ? under.getBoundingClientRect().top : box.bottom;
					if (y >= box.top && y <= bottom) {
						// Under it: one step in from its words (as far as a list under it is in, when it has one).
						const inner = under instanceof HTMLElement ? under.querySelector('p')?.getBoundingClientRect().left : undefined;
						const indent = Math.max(16, Math.min(inner ? inner - text.left : 28, box.right - text.left - 16));
						found = { pos, node, line: new DOMRect(text.left, box.top, Math.max(16, box.right - text.left), Math.max(1, bottom - box.top)), indent };
						return;
					}
				}
			}
			found = visit(node, pos + 1);
		});
		return found;
	};
	return visit(view.state.doc, 0);
}

/** Where a drag at (x, y) goes, if over a list item's line and it can go there; null leaves it to the editor's own drop. */
export function listDropAt(view: EditorView, x: number, y: number): ListDrop | null {
	if (!view.editable || !view.dragging) return null;
	const dragged = draggedBlocks(view.state);
	if (!dragged) return null;
	const found = itemLineAt(view, x, y);
	if (!found) return null;
	const { pos, node, line, indent } = found;
	// Not onto what is dragged, nor into it.
	if (pos >= dragged.from && pos < dragged.to) return null;
	const third = (y - line.top) / line.height;
	const mode: ListDropMode = third < 1 / 3 ? 'before' : third > 2 / 3 ? 'after' : 'child';
	if (mode !== 'child' && !asItems(dragged.nodes)) return null;
	// Where it would go, not on the edge of what is dragged (a drop where it is).
	const at = mode === 'before' ? pos : mode === 'after' ? pos + node.nodeSize : pos + 1 + node.child(0).nodeSize;
	if (at >= dragged.from && at <= dragged.to) return null;
	return { item: pos, mode, line: { left: line.left, right: line.right, top: line.top, bottom: line.bottom, indent } };
}

/** The list a new one under `item` copies: the item's own list's kind (an ordered one starts at 1). */
function listTypeFor(state: EditorState, item: number): { type: NodeType; attrs: Record<string, unknown> | null } | null {
	const parent = state.doc.resolve(item).parent;
	if (!isList(parent)) return null;
	return { type: parent.type, attrs: parent.type.name === 'ordered_list' ? { order: 1 } : null };
}

/**
 * The step that drops what is dragged as `drop` says: taken from where it was (unless `copy`) and put in, one step to
 * undo; null when it cannot go there.
 */
export function listDropStep(state: EditorState, drop: ListDrop, copy = false): Transaction | null {
	const dragged = draggedBlocks(state);
	const target = state.doc.nodeAt(drop.item);
	if (!dragged || !isItem(target) || !target) return null;
	const items = asItems(dragged.nodes) ? itemsOf(state.schema, dragged.nodes) : null;
	// Before or after an item only what goes in as items.
	if (drop.mode !== 'child' && !items) return null;
	const sublist = listTypeFor(state, drop.item);
	const tr = state.tr;
	if (!copy) tr.deleteRange(dragged.from, dragged.to);
	// The item where it is now (the blocks taken from before it moved it).
	const item = tr.mapping.map(drop.item, 1);
	const now = tr.doc.nodeAt(item);
	if (!isItem(now) || !now) return null;
	let from: number;
	let content: ProseNode[];
	if (drop.mode === 'before' || drop.mode === 'after') {
		from = drop.mode === 'before' ? item : item + now.nodeSize;
		content = items!;
	} else {
		const afterText = item + 1 + now.child(0).nodeSize;
		const under = now.childCount > 1 ? now.child(1) : null;
		if (items && isList(under)) {
			// At the head of the list under it.
			from = afterText + 1;
			content = items;
		} else if (items) {
			if (!sublist) return null;
			from = afterText;
			content = [sublist.type.create(sublist.attrs, items)];
		} else {
			// Blocks of the item's own, right under its line.
			from = afterText;
			content = dragged.nodes.map((node) => (isItem(node) ? (sublist ? sublist.type.create(sublist.attrs, node) : node) : node));
		}
	}
	try {
		tr.insert(from, content);
	} catch {
		return null;
	}
	const end = tr.mapping.slice(tr.mapping.maps.length - 1).map(from) + content.reduce((size, node) => size + node.nodeSize, 0);
	const caret = Selection.findFrom(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1, true);
	if (caret) tr.setSelection(caret);
	return tr.setMeta('uiEvent', 'drop').scrollIntoView();
}

/** ⌥ held (Ctrl elsewhere) as the drop is made: a copy goes there, as the editor's other drops do. */
const copying = (event: DragEvent) => (navigator.platform.includes('Mac') ? event.altKey : event.ctrlKey);

export const listDropKey = new PluginKey('list-drop');

/** The three parts of a list item's line, shown by a line of its own; the drop made there. */
export const listDropPlugin = $prose(() => {
	let line: HTMLElement | null = null;
	let over: ListDrop | null = null;
	const hide = (view: EditorView) => {
		over = null;
		line?.remove();
		line = null;
		view.dom.closest('.milkdown')?.classList.remove('list-zone-drop');
	};
	const show = (view: EditorView, drop: ListDrop) => {
		over = drop;
		line ??= Object.assign(document.createElement('div'), { className: 'list-drop-line' });
		if (!line.isConnected) document.body.append(line);
		const { left, right, top, bottom, indent } = drop.line;
		const inset = drop.mode === 'child' ? indent : 0;
		line.dataset.mode = drop.mode;
		Object.assign(line.style, { left: `${left + inset}px`, width: `${Math.max(16, right - left - inset)}px`, top: `${(drop.mode === 'before' ? top : bottom) - 1}px` });
		// The editor's line, between blocks, is not where these go.
		view.dom.closest('.milkdown')?.classList.add('list-zone-drop');
	};
	return new Plugin({
		key: listDropKey,
		props: {
			handleDOMEvents: {
				dragleave(view, event) {
					const into = event.relatedTarget;
					if (!(into instanceof Node) || !view.dom.contains(into)) hide(view);
					return false;
				},
				dragend(view) {
					hide(view);
					return false;
				},
			},
		},
		view: (editorView) => {
			const dom = editorView.dom;
			// On the editor itself, first (capture), after a drop beside a block (columns-block.ts) has had its say.
			const onOver = (event: DragEvent) => {
				const drop = event.defaultPrevented ? null : listDropAt(editorView, event.clientX, event.clientY);
				if (!drop) {
					if (over) hide(editorView);
					return;
				}
				show(editorView, drop);
				event.preventDefault();
				if (event.dataTransfer) event.dataTransfer.dropEffect = copying(event) ? 'copy' : 'move';
			};
			const onDrop = (event: DragEvent) => {
				const drop = event.defaultPrevented ? null : listDropAt(editorView, event.clientX, event.clientY);
				hide(editorView);
				if (!drop) return;
				const tr = listDropStep(editorView.state, drop, copying(event));
				event.preventDefault();
				event.stopPropagation();
				// As the editor does once a drop is done.
				editorView.dragging = null;
				if (!tr) return;
				// A step of its own to undo.
				editorView.dispatch(undoBoundary(editorView.state, tr));
				editorView.focus();
			};
			const onScroll = () => {
				if (over && line) hide(editorView);
			};
			dom.addEventListener('dragover', onOver, true);
			dom.addEventListener('drop', onDrop, true);
			document.addEventListener('scroll', onScroll, true);
			return {
				destroy: () => {
					hide(editorView);
					dom.removeEventListener('dragover', onOver, true);
					dom.removeEventListener('drop', onDrop, true);
					document.removeEventListener('scroll', onScroll, true);
				},
			};
		},
	});
});
