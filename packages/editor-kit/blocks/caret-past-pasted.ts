import type { Node as ProseMirrorNode } from '@milkdown/prose/model';
import { Plugin, Selection, TextSelection } from '@milkdown/prose/state';

/**
 * A block that opens when the caret comes into it (a formula's editor, a molecule's sheet), pasted or dropped: the
 * caret after it, not in it, as Notion leaves it. A paste ends with the caret at the end of what came in, which for
 * such a block is in its text, and it opened at once over what one was doing.
 * (Milkdown's clipboard plugin dispatches the paste without ProseMirror's `uiEvent`: the DOM event is what says it.)
 */
export function caretPastPasted(opensOnCaret: (node: ProseMirrorNode) => boolean): Plugin {
	let pasting = false;
	const began = () => {
		pasting = true;
		// Taken by nobody (nothing came in): forgotten.
		setTimeout(() => (pasting = false));
		return false;
	};
	return new Plugin({
		props: { handleDOMEvents: { paste: began, drop: began } },
		appendTransaction(transactions, _before, state) {
			const pasted = transactions.some((tr) => tr.docChanged && (pasting || ['paste', 'drop'].includes(String(tr.getMeta('uiEvent')))));
			if (!pasted) return null;
			pasting = false;
			const { selection } = state;
			if (!(selection instanceof TextSelection)) return null;
			const { $from } = selection;
			if ($from.depth < 1 || !opensOnCaret($from.parent)) return null;
			const tr = state.tr;
			const after = $from.after();
			// Last in the document (the AI's input, pasted into empty): a line after it for the caret, which had nowhere
			// to go but back in.
			const $after = state.doc.resolve(after);
			const paragraph = state.schema.nodes.paragraph;
			if (!$after.nodeAfter && paragraph && $after.parent.canReplaceWith($after.index(), $after.index(), paragraph)) {
				tr.insert(after, paragraph.create());
			}
			return tr.setSelection(Selection.near(tr.doc.resolve(after), 1));
		},
	});
}
