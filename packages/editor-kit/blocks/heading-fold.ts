import type { Node as ProseNode } from '@milkdown/prose/model';
import { keymap } from '@milkdown/prose/keymap';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';

import { changedRange } from '../changed-range.ts';
import { isToggleHeading, sectionEnd } from './heading-sections.ts';

/**
 * A heading's section folded away, and one section shown alone (SiYuan's 折叠 and 聚焦, Notion's toggle headings
 * without changing the heading): how the article is looked at, never written in it. Only the article's own
 * headings (not one in a callout or a column), each section running to the next heading as high or higher.
 *
 * Folded: an arrow left of the heading, pointed at (or always, when folded) to fold or unfold; what is under it
 * hidden. The caret going into what is hidden (a search, ↑↓) unfolds it. Kept with the article by its headings'
 * words (`foldedHeadings`, `foldHeadings`: the RetainNote keeps them on this machine).
 *
 * A toggle heading (toggle-heading.ts: the file says it is one) folds the same way, in a callout or a column too, with
 * its arrow always there, in its own line; ⌘↩ in it folds and unfolds it.
 *
 * 只看这一节: the article shown as only that heading and its section, a bar over it to go back to all of it (or Esc).
 */
type Fold = { folded: number[]; focus: number | null };
/** What a step asks: the folded set anew, one heading folded or unfolded, the section shown alone (null: none). */
type FoldMeta = { fold?: number[]; toggle?: number; focus?: number | null };

export const foldKey = new PluginKey<Fold>('heading-fold');

type Section = { pos: number; end: number; node: ProseNode; empty: boolean };

/** The headings that fold, where each is and where its section ends: the article's own, and the toggle headings in what holds blocks. */
function sections(doc: ProseNode): Section[] {
	const found: Section[] = [];
	const add = (node: ProseNode, pos: number) => {
		const end = sectionEnd(doc, pos);
		found.push({ pos, end, node, empty: end === pos + node.nodeSize });
	};
	doc.forEach((top, at) => {
		if (top.type.name === 'heading') add(top, at);
		else if (!top.isTextblock && !top.isAtom) {
			top.descendants((node, inside) => {
				if (isToggleHeading(node)) add(node, at + 1 + inside);
				return !node.isTextblock && !node.isAtom;
			});
		}
	});
	return found;
}

function sectionAt(doc: ProseNode, pos: number) {
	return sections(doc).find((section) => section.pos === pos);
}

/**
 * Where the folded headings are after `tr`: moved with what is around them; one written anew where it was (made a toggle
 * heading, a level higher) or put in elsewhere, there. What another window wrote in a shared page comes as the whole
 * document anew (y-prosemirror): where they are is told then by what is different in it.
 */
export function movedHeadings(tr: Transaction, before: ProseNode, places: readonly number[], after = sections(tr.doc)): number[] {
	const others = tr.getMeta('y-sync$') ? changedRange(before, tr.doc) : null;
	const heads = new Map(after.map((section) => [section.pos, section.node]));
	const lost = new Set<ProseNode>();
	const kept = places.flatMap((pos) => {
		const was = before.nodeAt(pos)!;
		const { pos: mapped, deleted } = tr.mapping.mapResult(pos, 1);
		const [at, sure] = !others ? [mapped, !deleted] : pos < others.from ? [pos, true] : pos >= others.toBefore ? [pos + others.toAfter - others.toBefore, true] : [pos, false];
		const now = heads.get(at);
		if (now && (sure || now.textContent === was.textContent)) return [at];
		lost.add(was);
		return [];
	});
	return lost.size ? [...kept, ...after.flatMap(({ pos, node }) => (lost.has(node) && !kept.includes(pos) ? [pos] : []))] : kept;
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
	const hidden = new Set<number>();
	/** The blocks side by side from `from` to `to`. */
	const hide = (from: number, to: number) => {
		const $from = doc.resolve(from);
		for (let at = from, index = $from.index(); at < to; index += 1) {
			hidden.add(at);
			at += $from.parent.child(index).nodeSize;
		}
	};
	const focused = fold.focus === null ? null : all.find((section) => section.pos === fold.focus);
	if (focused) {
		hide(0, focused.pos);
		hide(focused.end, doc.content.size);
	}
	for (const pos of fold.folded) {
		const section = all.find((each) => each.pos === pos);
		if (!section) continue;
		decorations.push(Decoration.node(section.pos, section.pos + section.node.nodeSize, { class: 'is-folded' }));
		hide(section.pos + section.node.nodeSize, section.end);
	}
	for (const pos of hidden) decorations.push(Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, { class: 'fold-hidden' }));
	const set = DecorationSet.create(doc, decorations);
	drawn.set(fold, { doc, set });
	return set;
}

const foldPlugin = new Plugin<Fold>({
	key: foldKey,
	state: {
		init: () => ({ folded: [], focus: null }),
		apply(tr, value, before, state): Fold {
			const meta = tr.getMeta(foldKey) as FoldMeta | undefined;
			let fold = value;
			if (tr.docChanged && (fold.folded.length || fold.focus !== null)) {
				const after = sections(state.doc);
				const folded = movedHeadings(tr, before.doc, fold.folded, after);
				const focus = fold.focus === null ? null : (movedHeadings(tr, before.doc, [fold.focus], after)[0] ?? null);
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

/** The toggle heading folded over the block at `pos` (the outermost), and where its section ends; null when nothing hides it. */
export function foldedSectionOver(state: EditorState, pos: number): { pos: number; end: number } | null {
	const folded = foldKey.getState(state)?.folded ?? [];
	const over = folded.filter((at) => isToggleHeading(state.doc.nodeAt(at)) && at < pos && sectionEnd(state.doc, at) > pos);
	const first = over.length ? Math.min(...over) : null;
	return first === null ? null : { pos: first, end: sectionEnd(state.doc, first) };
}

/** The heading whose fold arrow (out in the margin, left of it; a toggle heading's, before its words) `event` presses with the main button; null for none. */
export function foldArrowAt(view: EditorView, event: MouseEvent): HTMLElement | null {
	if (event.button !== 0) return null;
	const heading = (event.target as HTMLElement | null)?.closest?.('h1, h2, h3, h4, h5, h6');
	if (!(heading instanceof HTMLElement)) return null;
	const { left, top } = heading.getBoundingClientRect();
	if (heading.hasAttribute('data-toggle-heading')) {
		const style = getComputedStyle(heading);
		return event.clientX >= left && event.clientX < left + parseFloat(style.paddingLeft) && event.clientY < top + parseFloat(style.lineHeight) + 4 ? heading : null;
	}
	if (heading.parentElement !== view.dom) return null;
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

/** Whether the heading at `pos` can be folded (one of `sections`, with something under it), and is. */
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

/** What each heading is known by, to fold it again when the article is opened again: its level and words, and which of those (from the second on). */
function headingKeys(doc: ProseNode): Array<Section & { key: string }> {
	const seen = new Map<string, number>();
	return sections(doc).map((section) => {
		const name = `${section.node.attrs.level}:${section.node.textContent.trim()}`;
		const count = seen.get(name) ?? 0;
		seen.set(name, count + 1);
		return { ...section, key: count ? `${name}#${count}` : name };
	});
}

/** The headings folded, by what they are known by, to keep. */
export function foldedHeadings(state: EditorState): string[] {
	const fold = foldKey.getState(state);
	if (!fold?.folded.length) return [];
	return headingKeys(state.doc).filter((section) => fold.folded.includes(section.pos)).map((section) => section.key);
}

/** The headings kept folded, folded again (those still there, and with something under them). */
export function foldHeadings(view: EditorView, kept: readonly string[]): void {
	if (!kept.length && !foldKey.getState(view.state)?.folded.length) return;
	const folded = headingKeys(view.state.doc)
		.filter((section) => !section.empty && kept.includes(section.key))
		.map((section) => section.pos);
	view.dispatch(view.state.tr.setMeta(foldKey, { fold: folded } satisfies FoldMeta).setMeta('addToHistory', false));
}

/** The toggle headings with something under them, and whether each is folded (⌥⌘T folds them with the toggles: toggle-block.ts). */
export function toggleHeadings(state: EditorState): Array<{ pos: number; folded: boolean }> {
	const folded = foldKey.getState(state)?.folded ?? [];
	return sections(state.doc).flatMap(({ pos, node, empty }) => (isToggleHeading(node) && !empty ? [{ pos, folded: folded.includes(pos) }] : []));
}

/** Every toggle heading folded in `tr`, or none (other headings as they are); the caret, if that hides it, to the heading's end. */
export function foldToggleHeadings(state: EditorState, tr: Transaction, on: boolean): Transaction {
	const toggles = sections(state.doc).filter(({ node, empty }) => isToggleHeading(node) && !empty);
	const others = (foldKey.getState(state)?.folded ?? []).filter((pos) => !toggles.some((section) => section.pos === pos));
	tr.setMeta(foldKey, { fold: on ? [...others, ...toggles.map(({ pos }) => pos)] : others } satisfies FoldMeta);
	const { head } = tr.selection;
	const over = on ? toggles.find(({ pos, node, end }) => head > pos + node.nodeSize && head < end) : undefined;
	return over ? tr.setSelection(TextSelection.create(tr.doc, over.pos + over.node.nodeSize - 1)) : tr;
}

/** The section shown alone: Esc shows all of the article again. In a toggle heading, ⌘↩ folds or unfolds it, as in a toggle's title. */
const foldKeys = keymap({
	'Mod-Enter': (state, _dispatch, view) => {
		const { $from, $to } = state.selection;
		if (!view || !(state.selection instanceof TextSelection) || !$from.sameParent($to) || !isToggleHeading($from.parent)) return false;
		toggleFold(view, $from.before());
		return true;
	},
	Escape: (state, _dispatch, view) => {
		if (foldKey.getState(state)?.focus == null || !view) return false;
		focusSection(view, null);
		return true;
	},
});

export const headingFoldPlugins = [$prose(() => foldPlugin), $prose(() => foldKeys)];
