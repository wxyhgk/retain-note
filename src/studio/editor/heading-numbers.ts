import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

/**
 * 标题编号 (SiYuan's): the article's own headings numbered as they are shown, 1, 1.1, 1.1.1, never written in it (a
 * page's `numbered: true` turns it on: ⋯ › 标题编号). Counted from the highest level the article uses, so one whose
 * headings start at `##` is 1, 1.1, not 0.1. An empty heading has none.
 */
type Numbers = { on: boolean; decorations: DecorationSet };

const numbersKey = new PluginKey<Numbers>('heading-numbers');

/** Each of the article's own headings with words, and its number. */
export function headingNumbers(doc: ProseNode): Array<{ pos: number; number: string }> {
	const headings: Array<{ pos: number; level: number }> = [];
	doc.forEach((node, pos) => {
		if (node.type.name === 'heading' && node.textContent.trim()) headings.push({ pos, level: Number(node.attrs.level) || 1 });
	});
	if (!headings.length) return [];
	const top = Math.min(...headings.map((heading) => heading.level));
	const counts: number[] = [];
	return headings.map(({ pos, level }) => {
		const depth = level - top;
		counts.length = depth + 1;
		for (let index = 0; index < depth; index++) counts[index] ??= 0;
		counts[depth] = (counts[depth] ?? 0) + 1;
		// A level skipped (## then ####): counted as 1 there, not 0.
		return { pos, number: counts.map((count) => count || 1).join('.') };
	});
}

function decorate(doc: ProseNode): DecorationSet {
	return DecorationSet.create(
		doc,
		headingNumbers(doc).map(({ pos, number }) => Decoration.node(pos, pos + doc.child(doc.resolve(pos).index()).nodeSize, { 'data-number': number })),
	);
}

const numbersPlugin = new Plugin<Numbers>({
	key: numbersKey,
	state: {
		init: () => ({ on: false, decorations: DecorationSet.empty }),
		apply(tr, value, _old, state): Numbers {
			const on = (tr.getMeta(numbersKey) as boolean | undefined) ?? value.on;
			if (!on) return value.on ? { on, decorations: DecorationSet.empty } : value;
			// Counted again only as the article changes (one heading typed in renumbers those after it).
			if (on !== value.on || tr.docChanged) return { on, decorations: decorate(state.doc) };
			return value;
		},
	},
	props: {
		decorations: (state) => numbersKey.getState(state)?.decorations ?? null,
	},
});

/** The article's headings numbered, or not (the page's `numbered`). */
export function showHeadingNumbers(view: EditorView | null, on: boolean): void {
	if (!view || (numbersKey.getState(view.state)?.on ?? false) === on) return;
	view.dispatch(view.state.tr.setMeta(numbersKey, on).setMeta('addToHistory', false));
}

export const headingNumberPlugins = [$prose(() => numbersPlugin)];
