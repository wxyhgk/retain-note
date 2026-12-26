import { ChangeSet, type ChangeSpec } from '@codemirror/state';
import * as Y from 'yjs';

/** Y.Text stores just the Markdown body. All positions here are UTF-16 offsets, with LF between lines. */
export function editBody(body: Y.Text, changes: ChangeSet) {
	changes.iterChanges((from, to, start, _end, inserted) => {
		if (to > from) body.delete(start, to - from);
		if (inserted.length) body.insert(start, inserted.toString());
	});
}

/** Observe the actual merge, including a concurrent insertion or a deletion already applied. */
export function mergeBody(doc: Y.Doc, data: Uint8Array): ChangeSet {
	const body = doc.getText('body');
	const length = body.length;
	const edits: ChangeSpec[] = [];
	function change(event: Y.YTextEvent) {
		let offset = 0;
		for (const part of event.delta) {
			if (part.attributes || (part.insert != null && typeof part.insert !== 'string')) throw new Error('Expected plain Markdown');
			if (part.retain) offset += part.retain;
			if (typeof part.insert === 'string') edits.push({ from: offset, insert: part.insert });
			if (part.delete) {
				edits.push({ from: offset, to: offset + part.delete });
				offset += part.delete;
			}
		}
	}
	body.observe(change);
	try {
		Y.applyUpdate(doc, data, 'remote');
	} finally {
		body.unobserve(change);
	}
	return ChangeSet.of(edits, length);
}
