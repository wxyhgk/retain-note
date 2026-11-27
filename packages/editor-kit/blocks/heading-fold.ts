import type { Node as ProseNode } from '@milkdown/prose/model';
import { keymap } from '@milkdown/prose/keymap';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';

/**
 * A heading's section folded away, and one section shown alone (SiYuan's 折叠 and 聚焦, Notion's toggle headings
 * without changing the heading): how the article is looked at, never written in it. Only the article's own
 * headings (not one in a callout or a column), each section running to the next heading as high or higher.
 *
 * Folded: an arrow left of the heading, pointed at (or always, when folded) to fold or unfold; what is under it
 * hidden. The caret going into what is hidden (a search, ↑↓) unfolds it. Kept with the article by its headings'
 * words (`foldedHeadings`, `foldHeadings`: the RetainNote keeps them on this machine).
 *
 * 只看这一节: the article shown as only that heading and its section, a bar over it to go back to all of it (or Esc).
 */
type Fold = { folded: number[]; focus: number | null };
/** What a step asks: the folded set anew, one heading folded or unfolded, the section shown alone (null: none). */
type FoldMeta = { fold?: number[]; toggle?: number; focus?: number | null };

export const foldKey = new PluginKey<Fold>('heading-fold');

/** The article's own headings, where each is and where its section ends. */
function sections(doc: ProseNode): Array<{ pos: number; end: number; node: ProseNode; empty: boolean }> {
	const tops: Array<{ pos: number; node: ProseNode }> = [];
	doc.forEach((node, pos) => tops.push({ pos, node }));
	const found = [];
	for (let index = 0; index < tops.length; index++) {
		const { pos, node } = tops[index]!;
		if (node.type.name !== 'heading') continue;
		const level = Number(node.attrs.level) || 1;
		let end = doc.content.size;
		for (let next = index + 1; next < tops.length; next++) {
			const other = tops[next]!.node;
			if (other.type.name === 'heading' && (Number(other.attrs.level) || 1) <= level) {
				end = tops[next]!.pos;
				break;
			}
		}
		found.push({ pos, end, node, empty: end === pos + node.nodeSize });
	}
	return found;
}

function sectionAt(doc: ProseNode, pos: number) {
	return sections(doc).find((section) => section.pos === pos);
}

/** Where the selection's head is hidden, the folded headings it is under (to unfold), or whether it left the section shown alone. */
function keepInSight(state: EditorState, fold: Fold): Fold {
	const head = state.selection.head;
	const folded = fold.folded.filter((pos) => {
		const section = sectionAt(state.doc, pos);
		return section && !(head > pos + section.node.nodeSize && head < section.end);
	});
	let focus = fold.focus;
	if (focus !== null) {
		const section = sectionAt(state.doc, focus);
		if (!section || head < section.pos || head > section.end) focus = null;
	}
	return folded.length === fold.folded.length && focus === fold.focus ? fold : { folded, focus };
}

/** The marks of what is folded (a folded heading's arrow turned, what is under it hidden), drawn once for each fold and article as it is. */
const drawn = new WeakMap<Fold, { doc: ProseNode; set: DecorationSet }>();

function decorationsOf(doc: ProseNode, fold: Fold): DecorationSet {
	const known = drawn.get(fold);
	if (known?.doc === doc) return known.set;
	const decorations: Decoration[] = [];
	const all = sections(doc);
	const hidden: Array<[number, number]> = [];
	const focused = fold.focus === null ? null : all.find((section) => section.pos === fold.focus);
	if (focused) hidden.push([0, focused.pos], [focused.end, doc.content.size]);
	for (const pos of fold.folded) {
		const section = all.find((each) => each.pos === pos);
		if (!section) continue;
		decorations.push(Decoration.node(section.pos, section.pos + section.node.nodeSize, { class: 'is-folded' }));
		hidden.push([section.pos + section.node.nodeSize, section.end]);
	}
	doc.forEach((node, pos) => {
		if (hidden.some(([from, to]) => pos >= from && pos < to)) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fold-hidden' }));
	});
	const set = DecorationSet.create(doc, decorations);
	drawn.set(fold, { doc, set });
	return set;
}

const foldPlugin = new Plugin<Fold>({
	key: foldKey,
	state: {
		init: () => ({ folded: [], focus: null }),
		apply(tr, value, _old, state): Fold {
			const meta = tr.getMeta(foldKey) as FoldMeta | undefined;
			let fold = value;
			if (tr.docChanged && (fold.folded.length || fold.focus !== null)) {
				const heads = new Set(sections(state.doc).map((section) => section.pos));
				const mapped = (pos: number) => {
					const result = tr.mapping.mapResult(pos, 1);
					return !result.deleted && heads.has(result.pos) ? result.pos : null;
				};
				const folded = fold.folded.map(mapped).filter((pos): pos is number => pos !== null);
				const focus = fold.focus === null ? null : mapped(fold.focus);
				if (focus !== fold.focus || folded.length !== fold.folded.length || folded.some((pos, index) => pos !== fold.folded[index])) fold = { folded, focus };
			}
			if (meta) {
				let folded = meta.fold ?? fold.folded;
				const toggle = meta.toggle;
				if (toggle !== undefined) folded = folded.includes(toggle) ? folded.filter((pos) => pos !== toggle) : [...folded, toggle];
				return { folded, focus: meta.focus !== undefined ? meta.focus : fold.focus };
			}
			return (tr.selectionSet || tr.docChanged) && (fold.folded.length || fold.focus !== null) ? keepInSight(state, fold) : fold;
		},
	},
	props: {
		// Only while something is folded or shown alone: otherwise none at all, the arrows being the headings' own
		// (CSS), so a long article coming in a part at a time is not gone over at every part.
		decorations(state) {
			const fold = foldKey.getState(state);
			if (!fold || (!fold.folded.length && fold.focus === null)) return null;
			return decorationsOf(state.doc, fold);
		},
	},
	view(view) {
		// The arrow left of a heading (its ::after, out in the margin): a press there folds or unfolds it (the margin's
		// box-select leaves it: block-range-drag.ts).
		const press = (event: MouseEvent) => {
			const heading = foldArrowAt(view, event);
			if (!heading) return;
			event.preventDefault();
			event.stopPropagation();
			toggleFold(view, view.posAtDOM(heading, 0) - 1);
		};
		view.dom.addEventListener('mousedown', press, true);
		const bar = document.createElement('div');
		bar.className = 'fold-focus-bar';
		bar.hidden = true;
		const back = document.createElement('button');
		back.type = 'button';
		back.className = 'fold-focus-back';
		back.textContent = t('‹ 全文');
		back.addEventListener('mousedown', (event) => {
			event.preventDefault();
			focusSection(view, null);
		});
		const title = document.createElement('span');
		title.className = 'fold-focus-title';
		bar.append(back, title);
		view.dom.before(bar);
		let shown: Fold | undefined;
		const update = (view: EditorView) => {
			const fold = foldKey.getState(view.state);
			if (fold === shown) return;
			const wasFocus = shown?.focus ?? null;
			shown = fold;
			const focus = fold?.focus ?? null;
			bar.hidden = focus === null;
			if (focus !== null) title.textContent = view.state.doc.nodeAt(focus)?.textContent ?? '';
			if (focus !== wasFocus) view.dom.closest('.milkdown')?.classList.toggle('is-focused-section', focus !== null);
		};
		update(view);
		return {
			update,
			destroy: () => {
				bar.remove();
				view.dom.removeEventListener('mousedown', press, true);
			},
		};
	},
});

/** What hides `pos` (a folded heading over it, or another section shown alone) opened, so it can be seen (⌘F's match). */
export function revealPos(view: EditorView, pos: number): void {
	const fold = foldKey.getState(view.state);
	if (!fold || (!fold.folded.length && fold.focus === null)) return;
	const all = sections(view.state.doc);
	const folded = fold.folded.filter((each) => {
		const section = all.find((one) => one.pos === each);
		return section && !(pos >= section.pos + section.node.nodeSize && pos < section.end);
	});
	const shown = fold.focus === null ? undefined : all.find((one) => one.pos === fold.focus);
	const focus = shown && pos >= shown.pos && pos < shown.end ? fold.focus : null;
	if (folded.length === fold.folded.length && focus === fold.focus) return;
	view.dispatch(view.state.tr.setMeta(foldKey, { fold: folded, focus } satisfies FoldMeta).setMeta('addToHistory', false));
}

/** The heading whose fold arrow (out in the margin, left of it) `event` presses with the main button; null for none. */
export function foldArrowAt(view: EditorView, event: MouseEvent): HTMLElement | null {
	if (event.button !== 0) return null;
	const heading = (event.target as HTMLElement | null)?.closest?.('h1, h2, h3, h4, h5, h6');
	if (!(heading instanceof HTMLElement) || heading.parentElement !== view.dom) return null;
	const left = heading.getBoundingClientRect().left;
	return event.clientX < left && event.clientX >= left - 28 ? heading : null;
}

/** The heading at `pos` folded, or unfolded; folded with the caret under it, the caret to its end (not left hidden). */
export function toggleFold(view: EditorView, pos: number): void {
	const section = sectionAt(view.state.doc, pos);
	if (!section || section.empty) return;
	const tr = view.state.tr.setMeta(foldKey, { toggle: pos } satisfies FoldMeta);
	const head = view.state.selection.head;
	const folding = !foldKey.getState(view.state)?.folded.includes(pos);
	if (folding && head > pos + section.node.nodeSize && head < section.end) tr.setSelection(TextSelection.create(view.state.doc, pos + section.node.nodeSize - 1));
	view.dispatch(tr);
}

/** Whether the heading at `pos` can be folded (the article's own, with something under it), and is. */
export function foldAt(state: EditorState, pos: number): 'folded' | 'open' | null {
	const section = sectionAt(state.doc, pos);
	if (!section || section.empty) return null;
	return foldKey.getState(state)?.folded.includes(pos) ? 'folded' : 'open';
}

/** Only the section of the heading at `pos` shown, unfolded, the caret at the end of its heading (null: all of the article again, where it was). */
export function focusSection(view: EditorView, pos: number | null): void {
	const { state } = view;
	const fold = foldKey.getState(state);
	if (pos === null) {
		const was = fold?.focus;
		view.dispatch(state.tr.setMeta(foldKey, { focus: null } satisfies FoldMeta));
		if (was != null) (view.nodeDOM(was) as HTMLElement | null)?.scrollIntoView({ block: 'start' });
		view.focus();
		return;
	}
	const section = sectionAt(state.doc, pos);
	if (!section) return;
	const folded = (fold?.folded ?? []).filter((each) => each < section.pos || each >= section.end);
	const caret = TextSelection.create(state.doc, pos + section.node.nodeSize - 1);
	view.dispatch(state.tr.setSelection(caret).setMeta(foldKey, { fold: folded, focus: pos } satisfies FoldMeta));
	(view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'start' });
	view.focus();
}

/** The headings folded, by their words (a heading's level and text), to keep. */
export function foldedHeadings(state: EditorState): string[] {
	const fold = foldKey.getState(state);
	if (!fold) return [];
	return sections(state.doc)
		.filter((section) => fold.folded.includes(section.pos))
		.map((section) => `${section.node.attrs.level}:${section.node.textContent.trim()}`);
}

/** The headings kept folded, folded again (those still there, and with something under them). */
export function foldHeadings(view: EditorView, kept: readonly string[]): void {
	if (!kept.length && !foldKey.getState(view.state)?.folded.length) return;
	const wanted = new Set(kept);
	const folded = sections(view.state.doc)
		.filter((section) => !section.empty && wanted.has(`${section.node.attrs.level}:${section.node.textContent.trim()}`))
		.map((section) => section.pos);
	view.dispatch(view.state.tr.setMeta(foldKey, { fold: folded } satisfies FoldMeta).setMeta('addToHistory', false));
}

/** The section shown alone: Esc shows all of the article again. */
const focusKeys = keymap({
	Escape: (state, _dispatch, view) => {
		if (foldKey.getState(state)?.focus == null || !view) return false;
		focusSection(view, null);
		return true;
	},
});

export const headingFoldPlugins = [$prose(() => foldPlugin), $prose(() => focusKeys)];
