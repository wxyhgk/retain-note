import type { Node as ProseNode, ResolvedPos } from '@milkdown/prose/model';
import { Plugin, TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

/**
 * ↑↓ out of a table's cell, to the one over or under it: the caret as far across as it was, on the line it comes to
 * (from below, the cell's last), not at the start of the cell's words, where ProseMirror's tables put it. From the
 * table's first or last row to the line of text beside the table, and from that into the table, the same.
 *
 * Over cells with fewer words it stays as far across as it first was (`goal`), until anything else moves the caret.
 */

type Goal = { x: number; doc: ProseNode; head: number };

const isCell = (node: ProseNode) => node.type.name === 'table_cell' || node.type.name === 'table_header';

/** Where in the line of text at `pos` its first line (from above; from below, its last) is at `x`. */
function placeAt(view: EditorView, pos: number, direction: -1 | 1, x: number): number {
	const { doc } = view.state;
	const start = pos + 1;
	const end = start + doc.nodeAt(pos)!.content.size;
	const [from, to] = direction > 0 ? [start, end] : [end, start];
	let line: { top: number; bottom: number } | null = null;
	let best = from;
	let off = Infinity;
	for (let at = from; direction > 0 ? at <= to : at >= to; at += direction) {
		// Not inside a formula, nor between the two halves of one character.
		const $at = doc.resolve(at);
		if ($at.pos - $at.parentOffset !== start || /[\uD800-\uDBFF]$/u.test($at.nodeBefore?.text ?? '')) continue;
		const box = view.coordsAtPos(at, direction);
		line ??= box;
		// Another line, by its middle: words of different heights are on one.
		const middle = (box.top + box.bottom) / 2;
		if (middle < line.top || middle > line.bottom) break;
		if (Math.abs(box.left - x) < off) {
			off = Math.abs(box.left - x);
			best = at;
		}
	}
	return best;
}

/** The words of a cell to come to: its first line of text, or its last. */
const wordsOf = (cell: ProseNode, pos: number, direction: -1 | 1): number => (direction > 0 ? pos + 1 : pos + cell.nodeSize - 1 - cell.lastChild!.nodeSize);

/** The line of text ↑↓ goes to from `$from`, when a table is on either side; null: none of these. */
function lineBeside(view: EditorView, $from: ResolvedPos, direction: -1 | 1, x: number): number | null {
	const { doc } = view.state;
	let depth = $from.depth;
	while (depth > 0 && !isCell($from.node(depth))) depth -= 1;
	const beside = ($at: ResolvedPos) => (direction < 0 ? $at.nodeBefore : $at.nodeAfter);
	if (depth) {
		const table = $from.node(depth - 2);
		const row = $from.index(depth - 2) + direction;
		if (row >= 0 && row < table.childCount) {
			const column = $from.index(depth - 1);
			const cells = table.child(row);
			if (column >= cells.childCount) return null;
			let pos = $from.start(depth - 2) + 1;
			for (let index = 0; index < row; index += 1) pos += table.child(index).nodeSize;
			for (let index = 0; index < column; index += 1) pos += cells.child(index).nodeSize;
			return wordsOf(cells.child(column), pos, direction);
		}
		const edge = direction < 0 ? $from.before(depth - 2) : $from.after(depth - 2);
		const next = beside(doc.resolve(edge));
		return next?.isTextblock && !next.isAtom && !next.type.spec.code ? edge - (direction < 0 ? next.nodeSize : 0) : null;
	}
	const edge = direction < 0 ? $from.before() : $from.after();
	const table = beside(doc.resolve(edge));
	if (table?.type.name !== 'table') return null;
	const row = direction < 0 ? table.lastChild! : table.firstChild!;
	let pos = direction < 0 ? edge - 1 - row.nodeSize + 1 : edge + 2;
	let found: number | null = null;
	for (let index = 0; index < row.childCount; index += 1) {
		const cell = row.child(index);
		const box = view.nodeDOM(pos);
		// The cell under `x`, or the nearest: the last one that starts before it.
		if (found === null || (box instanceof HTMLElement && box.getBoundingClientRect().left <= x)) found = wordsOf(cell, pos, direction);
		pos += cell.nodeSize;
	}
	return found;
}

export const tableArrows = $prose(() => {
	let goal: Goal | null = null;
	/** The caret moved; false when the key is not for this. */
	const move = (view: EditorView, event: KeyboardEvent): boolean => {
		if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
		// The list of LaTeX commands, open: its keys.
		if (document.querySelector('.latex-completion:not([hidden])')) return false;
		const { selection, doc } = view.state;
		if (!(selection instanceof TextSelection) || !selection.empty || !selection.$from.parent.isTextblock || selection.$from.parent.type.spec.code) return false;
		const direction = event.key === 'ArrowUp' ? -1 : 1;
		const x = goal && goal.doc === doc && goal.head === selection.head ? goal.x : view.coordsAtPos(selection.head).left;
		const line = lineBeside(view, selection.$from, direction, x);
		if (line === null || !view.endOfTextblock(direction < 0 ? 'up' : 'down')) return false;
		const head = placeAt(view, line, direction, x);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, head)).scrollIntoView());
		goal = { x, doc, head };
		event.preventDefault();
		return true;
	};
	// Before every plugin's keys: the tables' own ↑↓ are among the first.
	return new Plugin({ props: { handleDOMEvents: { keydown: move } } });
});
