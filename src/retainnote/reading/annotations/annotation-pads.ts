import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { changedRange } from '@blog/editor-kit/changed-range.ts';
import { ANNOTATION } from './annotation-mark.ts';
import { lookOf } from './looks.ts';

/**
 * The room a circle, brackets or a box opens round the words they mark (the look's `pad`; ArcMD opens it with letter
 * spacing, `padAnnotations`): at the start and the end of the whole stretch, not of each piece the editor draws it in
 * (its words in bold and not are spans of their own). A decoration on its first and its last character; looked for
 * in the blocks an edit changed, not the whole article.
 */

const key = new PluginKey<DecorationSet>('retainnote-annotation-pads');

/** The decorations for the stretches marked with a padded look in a textblock starting at `start` (its content's). */
function padsIn(block: ProseNode, start: number, out: Decoration[]): void {
	let run: { look: string; tone: string; from: number; to: number; firstEnd: number; lastFrom: number } | null = null;
	const close = () => {
		if (!run) return;
		out.push(Decoration.inline(run.from, run.firstEnd, { class: 'annotation-pad-start', 'data-look': run.look }));
		out.push(Decoration.inline(run.lastFrom, run.to, { class: 'annotation-pad-end', 'data-look': run.look }));
		run = null;
	};
	block.forEach((child, offset) => {
		const from = start + offset;
		const mark = child.marks.find((entry) => entry.type.name === ANNOTATION);
		const padded = mark && (lookOf(mark.attrs.look)?.pad ?? 0) > 0 ? mark : null;
		if (!padded) return close();
		const to = from + child.nodeSize;
		// A character, not half of one (an emoji is two units).
		const first = child.isText ? String.fromCodePoint(child.text!.codePointAt(0)!).length : child.nodeSize;
		const last = child.isText ? [...child.text!].at(-1)!.length : child.nodeSize;
		if (run && run.to === from && run.look === padded.attrs.look && run.tone === padded.attrs.tone) {
			run.to = to;
			run.lastFrom = to - last;
			return;
		}
		close();
		run = { look: padded.attrs.look, tone: padded.attrs.tone, from, to, firstEnd: from + first, lastFrom: to - last };
	});
	close();
}

/** The decorations of the textblocks between `from` and `to`. */
function padsBetween(doc: ProseNode, from: number, to: number): Decoration[] {
	const out: Decoration[] = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (!node.isTextblock) return true;
		padsIn(node, pos + 1, out);
		return false;
	});
	return out;
}

/** The pads as decorations: found in the whole article as it is opened, then in what each edit changed. */
export const annotationPads = $prose(
	() =>
		new Plugin<DecorationSet>({
			key,
			state: {
				init: (_, state) => DecorationSet.create(state.doc, state.schema.marks[ANNOTATION] ? padsBetween(state.doc, 0, state.doc.content.size) : []),
				apply(tr, set, before, state) {
					if (!tr.docChanged) return set;
					const range = changedRange(before.doc, state.doc);
					if (!range) return set.map(tr.mapping, state.doc);
					// The top-level blocks the change is in, looked through again.
					const $from = state.doc.resolve(Math.min(range.from, state.doc.content.size));
					const $to = state.doc.resolve(Math.min(range.toAfter, state.doc.content.size));
					const from = $from.depth ? $from.before(1) : $from.pos;
					const to = $to.depth ? $to.after(1) : $to.pos;
					const mapped = set.map(tr.mapping, state.doc);
					return mapped.remove(mapped.find(from, to)).add(state.doc, padsBetween(state.doc, from, to));
				},
			},
			props: { decorations: (state) => key.getState(state) },
		}),
);
