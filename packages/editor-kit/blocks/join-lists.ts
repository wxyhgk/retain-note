import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, type EditorState, type Transaction } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

/**
 * Two lists of a kind that an edit brought side by side are one list, as in Notion, where a list is only its items one
 * after another: an item copied under itself (⌘D), moved or dropped beside another list, pasted after one, the line
 * between two lists deleted. Left as two they were numbered from 1 again and written with another mark (`*`, `1)`), so
 * that Markdown would not read them as one.
 *
 * Only where the edit made them neighbours: two lists side by side in the file stay as the author wrote them.
 */

const LISTS = new Set(['bullet_list', 'ordered_list']);

/** Whether the two are lists that would be one. */
function sameList(before: ProseNode | null | undefined, after: ProseNode | null | undefined): boolean {
	return Boolean(before && after && LISTS.has(before.type.name) && before.type === after.type);
}

/** Where, in the document after `transactions`, two lists of a kind are neighbours that were not before: last first. */
function newNeighbours(transactions: readonly Transaction[], before: EditorState, state: EditorState): number[] {
	const found = new Set<number>();
	transactions.forEach((tr, index) => {
		tr.mapping.maps.forEach((map, step) => {
			// From the document this step made to the one there is now.
			const on = (pos: number, side: -1 | 1) => {
				let at = tr.mapping.slice(step + 1).map(pos, side);
				for (const later of transactions.slice(index + 1)) at = later.mapping.map(at, side);
				return at;
			};
			map.forEach((_from, _to, start, end) => {
				const from = Math.max(0, on(start, -1));
				const to = Math.min(state.doc.content.size, on(end, 1));
				const look = (pos: number) => {
					const $pos = state.doc.resolve(pos);
					if (!$pos.parent.isTextblock && sameList($pos.nodeBefore, $pos.nodeAfter)) found.add(pos);
				};
				look(from);
				look(to);
				state.doc.nodesBetween(from, to, (node, pos) => {
					if (pos >= from) look(pos);
					return !node.isTextblock;
				});
			});
		});
	});
	if (!found.size) return [];
	// Neighbours already, in the document before: the author's (the same two lists, whatever was written in them).
	const back = (pos: number, side: -1 | 1) => {
		let at = pos;
		for (const tr of [...transactions].reverse()) at = tr.mapping.invert().map(at, side);
		return at;
	};
	return [...found]
		.filter((pos) => {
			const was = back(pos, -1);
			if (was !== back(pos, 1)) return true;
			const $was = before.doc.resolve(Math.max(0, Math.min(was, before.doc.content.size)));
			return !sameList($was.nodeBefore, $was.nodeAfter);
		})
		.sort((a, b) => b - a);
}

/** The lists `transactions` made neighbours, joined; null when there are none. */
export function joinNewNeighbours(transactions: readonly Transaction[], before: EditorState, state: EditorState): Transaction | null {
	// Not on what is not an edit of the author's: undone or redone (it says itself what was there), another's, a page read in.
	const edits = transactions.filter((tr) => tr.docChanged);
	if (!edits.length || edits.some((tr) => tr.getMeta('addToHistory') === false || tr.getMeta('history$') || tr.getMeta('y-sync$'))) return null;
	const places = newNeighbours(transactions, before, state);
	if (!places.length) return null;
	const { tr } = state;
	for (const pos of places) {
		const first = tr.doc.resolve(pos).nodeBefore!;
		const second = tr.doc.resolve(pos).nodeAfter!;
		tr.join(pos);
		// The mark the author wrote (`-`, `1)`) stays when the first is a list just made, which has none of its own.
		for (const mark of ['bullet', 'delimiter']) if (first.attrs[mark] === '' && second.attrs[mark]) tr.setNodeAttribute(pos - first.nodeSize, mark, second.attrs[mark]);
	}
	return tr;
}

export const joinListsPlugin = $prose(() => new Plugin({ appendTransaction: joinNewNeighbours }));
