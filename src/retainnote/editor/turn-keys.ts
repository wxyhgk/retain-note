import { Plugin, TextSelection, type Selection, type Transaction } from '@milkdown/prose/state';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { planBlockEdit, planTurn, TURN_DIGITS, type BlockEdit, type BlockTurn } from '@blog/editor-kit/blocks/block-actions.ts';
import { pickedEnd } from '@blog/editor-kit/blocks/block-range.ts';
import { containerBlock, isContainerTitle } from '@blog/editor-kit/blocks/containers.ts';

/**
 * ⌥⌘0–8 (Ctrl+Shift+0–8 elsewhere): the block being written in, or those selected, turned into another kind, as
 * Notion's keys (block-actions.ts names them, and the block menu shows them). The caret stays among the words it was in.
 */

const mac = () => /Mac|iPhone|iPad/u.test(navigator.platform);

function turnOf(event: KeyboardEvent): BlockTurn | null {
	if (event.isComposing) return null;
	const held = mac() ? event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey : event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey;
	// The key, not what it types (⌥1 is `¡`, ⇧1 is `!`).
	const digit = /^Digit(\d)$/u.exec(event.code)?.[1];
	if (!held || digit === undefined) return null;
	return Object.keys(TURN_DIGITS).find((kind) => TURN_DIGITS[kind] === Number(digit)) ?? null;
}

/** The change `kind` makes to what is selected; a line in a callout, a toggle or a column on its own, not the whole of that. */
function planFor(doc: ProseNode, selection: Selection, kind: BlockTurn): BlockEdit | null {
	const { $from, from } = selection;
	for (let depth = $from.depth; depth > 0; depth -= 1) if ($from.node(depth).type.name.startsWith('table')) return null;
	if (selection instanceof TextSelection && $from.sameParent(selection.$to) && $from.depth > 1 && !isContainerTitle($from.parent) && containerBlock($from.node(-1).type.name)) {
		return planBlockEdit(doc, $from.before(), { type: 'turn', kind });
	}
	// In a toggle's title: its toggle.
	if (selection instanceof TextSelection && $from.sameParent(selection.$to) && isContainerTitle($from.parent)) return planBlockEdit(doc, $from.before(-1), { type: 'turn', kind });
	return planTurn(doc, from, pickedEnd(selection), kind);
}

/** The lines of text between `from` and `to`: where each one's words start, and how long they are. */
function linesIn(doc: ProseNode, from: number, to: number): { start: number; size: number }[] {
	const lines: { start: number; size: number }[] = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (node.isTextblock) lines.push({ start: pos + 1, size: node.content.size });
		return !node.isTextblock;
	});
	return lines;
}

/** What `tr` has selected turned into `kind`, in it, the caret kept among the words it was in; null if it is that already. */
export function turnIn(tr: Transaction, kind: BlockTurn): Transaction | null {
	const { doc, selection } = tr;
	const edit = planFor(doc, selection, kind);
	if (!edit) return null;
	const { $from, $to } = selection;
	tr.replaceWith(edit.from, edit.to, edit.nodes);
	const made = linesIn(tr.doc, edit.from, edit.from + edit.nodes.reduce((size, node) => size + node.nodeSize, 0));
	// The words turned are as many lines in as they were (the items over one in its list stay); in one block of code, all in one.
	const at = linesIn(doc, edit.from, edit.to).findIndex((line) => line.start === $from.start());
	const line = made[Math.min(at, made.length - 1)];
	if (selection instanceof TextSelection && $from.sameParent($to) && line) {
		tr.setSelection(TextSelection.create(tr.doc, line.start + Math.min($from.parentOffset, line.size), line.start + Math.min($to.parentOffset, line.size)));
	} else tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(edit.cursor, tr.doc.content.size))));
	return tr.scrollIntoView();
}

export function turn(view: EditorView, kind: BlockTurn): void {
	const tr = turnIn(view.state.tr, kind);
	if (tr) view.dispatch(tr);
}

export const turnKeys = $prose(
	() =>
		new Plugin({
			props: {
				handleDOMEvents: {
					// Before every plugin's keys: Milkdown has ⌥⌘1–8 its own way (7 and 8 for lists, 4–6 for headings).
					keydown(view, event) {
						const kind = event.defaultPrevented ? null : turnOf(event);
						if (!kind || !view.editable) return false;
						event.preventDefault();
						turn(view, kind);
						return true;
					},
				},
			},
		}),
);
