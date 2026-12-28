import { Plugin, PluginKey, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { $prose } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';

/**
 * What an empty block says it is, as Notion's: an empty heading (标题 2), to-do, toggle and quote always, so one left empty is
 * seen and told apart; an empty list item, and a line in a callout, a toggle or a column, while the caret is in it.
 * Crepe's own words (按空格让 AI 写…) stay for an empty line of the page, where a space does ask the AI. Shown, never
 * written: a decoration (`data-word`), drawn by retainnote-page.css.
 */

const word = (text: string) => ({ class: 'pm-empty-word', 'data-word': text });

/** The word an empty block always shows; null for one that shows none, or only while written in. */
function wordOf(node: ProseNode, parent: ProseNode | null): string | null {
	if (!node.isTextblock || node.content.size) return null;
	if (node.type.name === 'heading') return node.attrs.toggle ? t('折叠标题 {level}', { level: node.attrs.level ?? 1 }) : t('标题 {level}', { level: node.attrs.level ?? 1 });
	if (node.type.name === 'toggle_title') return t('折叠块');
	if (node.type.name === 'paragraph' && parent?.type.name === 'toggle' && parent.childCount === 2 && parent.lastChild === node) return t('空的折叠块，在这里写');
	if (node.type.name !== 'paragraph' || parent?.firstChild !== node) return null;
	if (parent.type.name === 'list_item') return parent.attrs.checked == null ? null : t('待办');
	return parent.type.name === 'blockquote' && parent.childCount === 1 ? t('引用') : null;
}

/** The word of the empty line the caret is in, where Crepe's would be wrong or there is none. */
function wordAtCaret(state: EditorState): Decoration | null {
	const { selection } = state;
	const { $from } = selection;
	const line = $from.parent;
	if (!selection.empty || line.type.name !== 'paragraph' || line.content.size || $from.depth < 2) return null;
	const parent = $from.node(-1);
	if (wordOf(line, parent)) return null;
	const text = parent.type.name === 'list_item' ? (parent.firstChild === line ? t('列表') : null) : parent.type.name.startsWith('table') ? null : t('输入 / 插入块');
	return text ? Decoration.node($from.before(), $from.after(), word(text)) : null;
}

/** An empty block that always shows its word, by its place. */
type Empty = { from: number; to: number; text: string };

/** The empty blocks between `from` and `to`. */
function emptyIn(doc: ProseNode, from: number, to: number): Empty[] {
	const found: Empty[] = [];
	doc.nodesBetween(from, to, (node, pos, parent) => {
		const text = wordOf(node, parent);
		if (text) found.push({ from: pos, to: pos + node.nodeSize, text });
		return !node.isTextblock && !node.isAtom;
	});
	return found;
}

/**
 * The empty blocks after a change: looked for again only in the blocks (at the top of the page) it touched, not the
 * whole of a long article. Their places are kept, not a DecorationSet: mapping one through a list taken apart (⌫ right
 * after `[] `) throws in prosemirror-view, and the key was then the browser's.
 */
function emptyAfter(tr: Transaction, before: Empty[]): Empty[] {
	let from = Infinity;
	let to = -1;
	tr.mapping.maps.forEach((map, index) => {
		const rest = tr.mapping.slice(index + 1);
		map.forEach((_from, _to, start, end) => {
			from = Math.min(from, rest.map(start, -1));
			to = Math.max(to, rest.map(end, 1));
		});
	});
	if (to < 0) return before;
	const $from = tr.doc.resolve(from);
	const $to = tr.doc.resolve(to);
	const start = $from.depth ? $from.before(1) : from - ($from.nodeBefore?.nodeSize ?? 0);
	const end = $to.depth ? $to.after(1) : to + ($to.nodeAfter?.nodeSize ?? 0);
	const kept = before.map((empty) => ({ ...empty, from: tr.mapping.map(empty.from, 1), to: tr.mapping.map(empty.to, -1) })).filter((empty) => empty.to <= start || empty.from >= end);
	return [...kept, ...emptyIn(tr.doc, start, end)];
}

type Words = { empty: Empty[]; shown: DecorationSet };

const shownFor = (doc: ProseNode, empty: Empty[]): Words => ({ empty, shown: empty.length ? DecorationSet.create(doc, empty.map((block) => Decoration.node(block.from, block.to, word(block.text)))) : DecorationSet.empty });

export const emptyWords = $prose(() => {
	const key = new PluginKey<Words>('EMPTY_WORDS');
	return new Plugin<Words>({
		key,
		state: {
			init: (_config, state) => shownFor(state.doc, emptyIn(state.doc, 0, state.doc.content.size)),
			apply: (tr, words) => (tr.docChanged ? shownFor(tr.doc, emptyAfter(tr, words.empty)) : words),
		},
		props: {
			decorations(state) {
				const { shown } = key.getState(state)!;
				const caret = wordAtCaret(state);
				return caret ? shown.add(state.doc, [caret]) : shown;
			},
		},
	});
});
