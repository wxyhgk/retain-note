// From Kettu: src/shared/artifact-document-anchors.ts (adapted to ProseMirror transactions).
import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { findPassage, passageAt, type NoteAnchor } from '../ai/panel/annotations';

type Span = { from: number; to: number };
const positions = new PluginKey<Map<string, Span>>('retainnote-annotation-positions');

/** Track only positions, never modify the document or its history. A new editor uses the stored text and context. */
export const annotationPositions = $prose(() => new Plugin({
	key: positions,
	state: {
		init: () => new Map<string, Span>(),
		apply(tr, entries: Map<string, Span>) {
			const add = tr.getMeta(positions) as (Span & { token: string }) | undefined;
			if (!add && (!tr.docChanged || !entries.size)) return entries;
			const mapped = new Map<string, Span>();
			for (const [key, span] of entries) {
				const from = tr.mapping.map(span.from, 1);
				const to = tr.mapping.map(span.to, -1);
				if (from < to) mapped.set(key, { from, to });
			}
			if (add) mapped.set(add.token, add);
			if (mapped.size > 256) mapped.delete(mapped.keys().next().value!);
			return mapped;
		},
	},
}));

/** The flat text has one separator per adjacent pair of text blocks. Map each run back to its real editor position. */
function flatten(view: EditorView) {
	const runs: Array<{ start: number; end: number; pos: number; block: string }> = [];
	let text = '';
	view.state.doc.descendants((node, pos) => {
		if (!node.isTextblock) return;
		if (runs.length) text += '\n';
		const start = text.length;
		text += node.textBetween(0, node.content.size, '\n', ' ');
		runs.push({ start, end: text.length, pos: pos + 1, block: node.type.name });
		return false;
	});
	return { text, runs };
}

export function notePosition(view: EditorView): Pick<NoteAnchor, 'passage' | 'block' | 'token'> | null {
	const { from, to, empty } = view.state.selection;
	if (empty) return null;
	const { text, runs } = flatten(view);
	const first = runs.find(run => run.pos + run.end - run.start >= from);
	const last = runs.findLast(run => run.pos <= to);
	if (!first || !last) return null;
	const offset = first.start + Math.max(0, from - first.pos);
	const selected = text.slice(offset, Math.min(last.end, last.start + to - last.pos));
	if (!selected.trim()) return null;
	const token = crypto.randomUUID();
	view.dispatch(view.state.tr.setMeta(positions, { token, from, to }).setMeta('addToHistory', false));
	return { token, block: first.block, passage: passageAt(text, offset, selected) };
}

export function revealNotePosition(view: EditorView, anchor: NoteAnchor): boolean {
	let span = positions.getState(view.state)?.get(anchor.token);
	if (span && view.state.doc.textBetween(span.from, span.to, '\n', ' ') !== anchor.passage.selected) return false;
	if (!span) {
		const { text, runs } = flatten(view);
		const at = findPassage(text, anchor.passage);
		if (at === null) return false;
		const end = at + anchor.passage.selected.length;
		const first = runs.find(run => run.start <= at && run.end >= at);
		const last = runs.find(run => run.start <= end && run.end >= end);
		if (!first || !last || first.block !== anchor.block) return false;
		span = { from: first.pos + at - first.start, to: last.pos + end - last.start };
	}
	const range = TextSelection.between(view.state.doc.resolve(span.from), view.state.doc.resolve(span.to));
	view.dispatch(view.state.tr.setSelection(range).setMeta(positions, { token: anchor.token, ...span }).setMeta('addToHistory', false).scrollIntoView());
	view.focus();
	return true;
}
