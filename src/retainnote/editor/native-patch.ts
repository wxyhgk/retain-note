import { computeDocDiff } from '@milkdown/kit/plugin/diff';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorState, Transaction } from '@milkdown/prose/state';

/** Minimal native changes for both owner and guest, so remote edits map through local history. */
export function nativePatch(state: EditorState, next: ProseNode): Transaction | null {
	const { doc } = state;
	if (doc.eq(next)) return null;
	// What differs, put in from the last to the first (the places before stay where they are): the caret in a
	// paragraph not changed is mapped along, as it is through any edit.
	const ignoreAttrs = { heading: ['id'] };
	// The same but for the ids the editor gives headings (given again as it is edited).
	const reached = (made: ProseNode) => made.eq(next) || computeDocDiff(made, next, { ignoreAttrs }).length === 0;
	let tr = state.tr;
	try {
		const changes = computeDocDiff(doc, next, { ignoreAttrs });
		if (!changes.length) return null;
		for (let index = changes.length - 1; index >= 0; index -= 1) {
			const change = changes[index]!;
			tr.replace(change.fromA, change.toA, next.slice(change.fromB, change.toB));
		}
	} catch {
		// Not one the differences can be put in by: tried as a whole, below.
	}
	if (!reached(tr.doc)) {
		// The one stretch from the first difference to the last, at least.
		tr = state.tr;
		const start = doc.content.findDiffStart(next.content);
		const end = doc.content.findDiffEnd(next.content);
		if (start !== null && end) {
			const overlap = Math.max(0, start - Math.min(end.a, end.b));
			tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
		}
		if (!reached(tr.doc)) tr = state.tr.replaceWith(0, doc.content.size, next.content);
	}
	return tr;
}
