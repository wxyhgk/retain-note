// Behaviour after ArcMD (https://github.com/Ciao1019/ArcMD), internal/editor/livecompile.go, autopair.go and
// autospace.go, MIT License.

import type { Mark, Node as ProseNode, ResolvedPos } from '@milkdown/prose/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { AttrStep, ReplaceAroundStep, type Step } from '@milkdown/prose/transform';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';

import { formulaSourceAt } from '../math/inline/source.ts';
import { idleMath, liveMathKey, mathPendingMarkName } from '../math/inline/state.ts';
import { pipeTableEnter } from './pipe-table.ts';
import { closesPair, INLINE_NODE, inAddress, inOpenHtmlTag, OPTION_LETTER, planDash, planEllipsis, planInlineMarkdown, planPair, planWrap, wantsAutoSpace } from './smart-input.ts';

/**
 * Typing as ArcMD has it: Markdown's inline delimiters taken as soon as they close (`**粗**`), `--` a dash, `...` an
 * ellipsis, a third `-` on a line of its own a divider, a pipe row and ↩ a table; brackets and quotes paired (the pair
 * the caret is in drawn as a soft capsule with a ⇥ badge: Tab jumps out of it). ⌫ right after any of these, or after
 * an input rule's (`# `, `- `, `[] `), gives back what was typed and the caret where it was.
 *
 * Two plugins: `smartRules` is an input-rules plugin in ProseMirror's sense (its state the last conversion, so
 * ProseMirror's own `undoInputRule` and the RetainNote's history steps treat it as one), `autoPairs` keeps the pairs.
 */

export type SmartTypingOptions = {
	/** Brackets and quotes paired as typed (设置 › 编辑). */
	pairs?(): boolean;
	/** A space put between Chinese and Latin as typed (设置 › 编辑; off unless asked). */
	autoSpace?(): boolean;
};

/**
 * What ⌫ takes back: as ProseMirror's input rules keep it (the change, and the text typed over [from, to)), where the
 * caret goes, and what other plugins appended to the change at once (a list's labels set, a table's view): taken back
 * first.
 */
type Undoable = { transform: Transaction; from: number; to: number; text: string; caret: number; dash?: boolean; extra?: Transaction[] };

export const smartRulesKey = new PluginKey<Undoable | null>('smart-rules');

/** Marks inside which nothing typed is converted or paired: code, keys, a formula's source being typed. */
const VERBATIM = new Set(['inlineCode', 'keyboard', mathPendingMarkName]);

/** Inline delimiters the editor's own input rules would take: typed here, so that ours decide. */
const DELIMITERS = new Set(['*', '~', '`']);

const verbatim = (marks: readonly Mark[]) => marks.some((mark) => mark.type.spec.code || VERBATIM.has(mark.type.name));

/** The line the caret is on, up to it (inline nodes one character each, so offsets are positions); and after it. */
export type CaretLine = { start: number; before: string; after: string };

function leafText(node: ProseNode): string {
	return node.type.name === 'hardbreak' ? '\n' : INLINE_NODE;
}

/** The text of the line at `$pos`: where it starts in the document, what is before the caret and after it. */
export function caretLine($pos: ResolvedPos): CaretLine | null {
	const parent = $pos.parent;
	if (!parent.isTextblock) return null;
	const head = parent.textBetween(0, $pos.parentOffset, undefined, leafText);
	const tail = parent.textBetween($pos.parentOffset, parent.content.size, undefined, leafText);
	if (head.length !== $pos.parentOffset) return null;
	const lineFrom = head.lastIndexOf('\n') + 1;
	const lineEnd = tail.indexOf('\n');
	return { start: $pos.start() + lineFrom, before: head.slice(lineFrom), after: lineEnd < 0 ? tail : tail.slice(0, lineEnd) };
}

/** Whether what is typed at [from, to) is prose: a text block that is no code, out of code marks and formulas. */
function inProse(state: EditorState, from: number, to: number): boolean {
	const $from = state.doc.resolve(from);
	if (!$from.parent.isTextblock || $from.parent.type.spec.code || !$from.sameParent(state.doc.resolve(to))) return false;
	if (verbatim(state.storedMarks ?? $from.marks())) return false;
	return !formulaSourceAt(state, (liveMathKey.getState(state) ?? idleMath).live);
}

function undoable(tr: Transaction, from: number, to: number, text: string, caret: number, dash = false): Transaction {
	return tr.setMeta(smartRulesKey, { transform: tr, from, to, text, caret, dash } satisfies Undoable);
}

/** The marks the next character is typed with after a conversion: those it was, less the ones just made. */
function marksAfter(state: EditorState, from: number, made: readonly string[]): readonly Mark[] {
	return (state.storedMarks ?? state.doc.resolve(from).marks()).filter((mark) => !made.includes(mark.type.name));
}

/** `**粗**` and the rest closed by `char` typed at `from`, as a transaction; null when nothing closes. */
function inlineMarkdown(state: EditorState, from: number, line: CaretLine, char: string): Transaction | null {
	const plan = planInlineMarkdown(line.before, char);
	if (!plan) return null;
	const open = line.start + plan.open;
	const innerFrom = line.start + plan.from;
	const innerTo = line.start + plan.to;
	// The delimiters and the text between them: none of it code, a link or a formula's source.
	let clash = false;
	state.doc.nodesBetween(open, from, (node) => {
		if (node.isText && node.marks.some((mark) => mark.type.name === 'link' || mark.type.spec.code || VERBATIM.has(mark.type.name))) clash = true;
		return !clash;
	});
	if (clash) return null;
	const types = plan.marks.map((name) => state.schema.marks[name]);
	if (types.some((type) => !type)) return null;
	const length = innerTo - innerFrom;
	const tr = state.tr.delete(innerTo, from).delete(open, innerFrom);
	for (const type of types) tr.addMark(open, open + length, type!.create(type!.spec.attrs && 'marker' in type!.spec.attrs ? { marker: plan.delim[0] } : null));
	// The caret first: setting it lets go of the marks to type with.
	tr.setSelection(TextSelection.create(tr.doc, open + length));
	tr.setStoredMarks(marksAfter(state, from, plan.marks));
	return undoable(tr, from, from, char, from + 1);
}

/** A divider for a third `-` on a line that is only a dash: the paragraph becomes one (a new empty line after it at the end). */
function divider(state: EditorState, from: number): Transaction | null {
	const $from = state.doc.resolve(from);
	const paragraph = $from.parent;
	const hr = state.schema.nodes.hr;
	if (!hr || paragraph.type.name !== 'paragraph' || paragraph.textContent !== '—' || paragraph.childCount !== 1 || $from.parentOffset !== 1) return null;
	const holder = $from.node(-1);
	const index = $from.index(-1);
	if ((holder.type.name === 'list_item' && index === 0) || !holder.canReplaceWith(index, index + 1, hr)) return null;
	const start = $from.before();
	const rule = hr.create('marker' in (hr.spec.attrs ?? {}) ? { marker: '---' } : null);
	// The caret goes on to the block after it, or (at the end) a new empty line: none left empty between two blocks.
	const last = index === holder.childCount - 1;
	const tr = state.tr.replaceWith(start, $from.after(), last ? [rule, paragraph.type.create()] : [rule]);
	tr.setSelection(Selection.near(tr.doc.resolve(start + rule.nodeSize), 1));
	// ⌫ gives back `---`: the dash in place of the line's one character, the caret after it.
	return undoable(tr, start + 1, start + 2, '---', start + 4);
}

/** What `text` typed at [from, to) converts to, if anything: a transaction (made undoable), or null. */
export function smartInput(state: EditorState, from: number, to: number, text: string, options: SmartTypingOptions = {}): Transaction | null {
	if (text.length !== 1 && !(text.length === 2 && text.codePointAt(0)! > 0xffff)) return null;
	if (!inProse(state, from, to)) return null;
	const $from = state.doc.resolve(from);
	const line = caretLine($from);
	if (!line) return null;
	const last = smartRulesKey.getState(state);
	// A letter right after a dash just made: an option (`--gfn`), so `--` it stays.
	if (last?.dash && from === to && from === state.selection.from && OPTION_LETTER.test(text)) {
		const tr = takeBack(state, last);
		if (tr) return tr.insertText(text, tr.selection.from);
	}
	if (from !== to) return null;
	if (inOpenHtmlTag(line.before) && line.before.lastIndexOf('<!--') > line.before.lastIndexOf('-->')) return null;
	if (text === '-') {
		const ruled = divider(state, from);
		if (ruled) return ruled;
		const at = planDash(line.before);
		if (at < 0) return null;
		const start = line.start + at;
		const tr = state.tr.insertText('—', start, from);
		return undoable(tr, from, from, '-', from + 1, true);
	}
	if (text === '.') {
		const at = planEllipsis(line.before);
		if (at < 0) return null;
		const start = line.start + at;
		return undoable(state.tr.insertText('…', start, from), from, from, '.', from + 1);
	}
	if (DELIMITERS.has(text)) return inAddress(line.before) ? null : inlineMarkdown(state, from, line, text);
	// `==高亮==` (no rule of the editor's takes `=`, so one that closes nothing goes on to the others).
	if (text === '=') {
		const tr = inAddress(line.before) ? null : inlineMarkdown(state, from, line, text);
		if (tr) return tr;
	}
	if (options.autoSpace?.() && wantsAutoSpace(line.before[line.before.length - 1], text)) {
		return undoable(state.tr.insertText(` ${text}`, from), from, from, text, from + text.length);
	}
	return null;
}

/** The transaction taking back the conversion `last`: what was there before, with what was typed, the caret after it. */
function takeBack(state: EditorState, last: Undoable): Transaction | null {
	const tr = state.tr;
	for (const done of [...(last.extra ?? [])].reverse().concat(last.transform)) {
		for (let index = done.steps.length - 1; index >= 0; index -= 1) {
			const inverse = done.steps[index]!.invert(done.docs[index]!);
			if (tr.maybeStep(inverse).failed) return null;
		}
	}
	const marks = tr.doc.resolve(last.from).marks();
	if (last.text) tr.replaceWith(last.from, last.to, state.schema.text(last.text, marks));
	else tr.delete(last.from, last.to);
	return tr.setSelection(TextSelection.create(tr.doc, Math.min(last.caret, tr.doc.content.size))).setStoredMarks(marks);
}

/**
 * ⌫ right after a conversion: ours, or another input rule's (`# `, `- `, `[] `, a link; the editor's and the RetainNote's,
 * kept by `smartRules` too): what was typed, back as typed, the caret after it.
 */
export function undoSmartInput(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
	const last = smartRulesKey.getState(state);
	if (!last || !state.selection.empty) return false;
	const tr = takeBack(state, last);
	if (!tr) return false;
	dispatch?.(tr.scrollIntoView());
	return true;
}

/**
 * Whether `tr` only sets blocks' attributes (a list item's label set by its view as it is drawn, a table's widths):
 * not a change of the text, so what ⌫ would take back is still there.
 */
function attributesOnly(tr: Transaction): boolean {
	return tr.steps.every((step) => step instanceof AttrStep || (step instanceof ReplaceAroundStep && step.gapFrom === step.from + 1 && step.gapTo === step.to - 1 && step.slice.size === 2 && (step as unknown as { structure: boolean }).structure));
}

/** Another input-rules plugin's conversion in `tr`, as ⌫ is to take it back (the caret after what was typed; ↩ not put back). */
function otherInputRule(tr: Transaction, plugins: readonly Plugin[]): Undoable | null {
	for (const plugin of plugins) {
		if (!(plugin.spec as { isInputRules?: boolean }).isInputRules || plugin.spec.key === smartRulesKey) continue;
		const made = tr.getMeta(plugin) as { transform?: Transaction; from: number; to: number; text: string } | undefined;
		if (!made?.transform) continue;
		const text = made.text === '\n' ? '' : made.text;
		return { transform: made.transform, from: made.from, to: made.to, text, caret: made.from + text.length };
	}
	return null;
}

const plain = (event: KeyboardEvent) => !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.isComposing;

/** Where Chinese typed through an input method began, and the character before it, to space it from Latin when it is done. */
let composing: { at: number; before: string } | null = null;

export function smartRulesPlugin(options: SmartTypingOptions): Plugin<Undoable | null> {
	const plugin: Plugin<Undoable | null> = new Plugin<Undoable | null>({
		key: smartRulesKey,
		isInputRules: true,
		state: {
			init: () => null,
			apply(tr, before, old, state) {
				const made = (tr.getMeta(smartRulesKey) as Undoable | undefined) ?? otherInputRule(tr, state.plugins);
				if (made) return made;
				// What other plugins append to a conversion at once (a list's labels) is taken back with it.
				// What other plugins append to a conversion at once (a list's labels), or set on its blocks as they are drawn,
				// is taken back with it.
				if (before && tr.docChanged && (tr.getMeta('appendedTransaction') || (!tr.selectionSet && attributesOnly(tr)))) return { ...before, extra: [...(before.extra ?? []), tr] };
				if (before && !tr.docChanged && tr.getMeta('appendedTransaction')) return before;
				// The caret set where it was (the browser's selection read back once a block's view is drawn) is no move.
				return tr.docChanged || (tr.selectionSet && !tr.selection.eq(old.selection)) ? null : before;
			},
		},
		props: {
			handleTextInput(view, from, to, text) {
				if (view.composing) return false;
				const tr = smartInput(view.state, from, to, text, options);
				if (tr) {
					view.dispatch(tr.scrollIntoView());
					return true;
				}
				// A delimiter that closes nothing of ours stays as typed: the editor's own rules (which would take `\*x*`,
				// `** x**`, or `**x**` out of `***x**`) are not asked.
				if (text.length === 1 && DELIMITERS.has(text) && from === to && view.state.doc.resolve(from).parent.isTextblock && !view.state.doc.resolve(from).parent.type.spec.code) {
					view.dispatch(view.state.tr.insertText(text, from, to).scrollIntoView());
					return true;
				}
				return false;
			},
			handleKeyDown(view, event) {
				if (!plain(event)) return false;
				if (event.key === 'Enter') {
					const tr = pipeTableEnter(view.state);
					if (!tr) return false;
					view.dispatch(undoable(tr, view.state.selection.from, view.state.selection.from, '', view.state.selection.from));
					return true;
				}
				return false;
			},
			handleDOMEvents: {
				compositionstart(view) {
					const { from } = view.state.selection;
					composing = { at: from, before: from > view.state.selection.$from.start() ? view.state.doc.textBetween(from - 1, from, undefined, INLINE_NODE) : '' };
					return false;
				},
				compositionend(view) {
					const started = composing;
					composing = null;
					if (!started || !options.autoSpace?.()) return false;
					// Once the input method's text is in (as the editor's input rules wait for it).
					setTimeout(() => {
						const { state } = view;
						const at = started.at;
						if (view.isDestroyed || at < 1 || at >= state.doc.content.size || !inProse(state, at, at)) return;
						const before = state.doc.textBetween(at - 1, at, undefined, INLINE_NODE);
						const first = state.doc.textBetween(at, at + 1, undefined, INLINE_NODE);
						if (before !== started.before || !wantsAutoSpace(before, first)) return;
						view.dispatch(state.tr.insertText(' ', at));
					});
					return false;
				},
			},
		},
	});
	return plugin;
}

/** A bracket or quote pair typed: where its opener and closer are, and what they are. */
export type Pair = { open: number; close: number; openText: string; closeText: string };

type PairState = { pairs: Pair[]; decorations: DecorationSet };

export const autoPairKey = new PluginKey<PairState>('auto-pairs');

type PairMeta = { add?: Pair; drop?: Pair };

/** Whether the change of `tr` is undoing, redoing or a paste: pairs are let go of. */
function elsewhere(tr: Transaction): boolean {
	const ui = tr.getMeta('uiEvent') as string | undefined;
	return Boolean(tr.getMeta('history$') || tr.getMeta('paste') || ui === 'paste' || ui === 'drop' || ui === 'cut');
}

/**
 * `pair` after `tr`: kept while each change is between its opener and closer (typing in it) or clear of both (a long
 * article's next part put in far away), and both are still there; a change touching either lets it go.
 */
export function mapPair(tr: Transaction, pair: Pair): Pair | null {
	let { open, close } = pair;
	for (const step of tr.steps as Step[]) {
		const map = step.getMap();
		let kept = true;
		map.forEach((oldStart, oldEnd) => {
			const inside = oldStart >= open + 1 && oldEnd <= close;
			const clear = oldEnd <= open || oldStart >= close + 1;
			if (!inside && !clear) kept = false;
		});
		if (!kept) return null;
		open = map.map(open, 1);
		close = map.map(close, 1);
	}
	const { doc } = tr;
	if (close <= open || close + 1 > doc.content.size) return null;
	if (doc.textBetween(open, open + 1) !== pair.openText || doc.textBetween(close, close + 1) !== pair.closeText) return null;
	return { ...pair, open, close };
}

/** The pair the caret is in (the innermost) among `pairs`, when nothing is selected. */
function pairAround(pairs: readonly Pair[], selection: EditorState['selection']): Pair | null {
	if (!selection.empty) return null;
	for (let index = pairs.length - 1; index >= 0; index -= 1) {
		const pair = pairs[index]!;
		if (selection.from > pair.open && selection.from <= pair.close) return pair;
	}
	return null;
}

/** The pair the caret is in (the innermost), when nothing is selected. */
export function activePair(state: EditorState): Pair | null {
	return pairAround(autoPairKey.getState(state)?.pairs ?? [], state.selection);
}

/** The ⇥ at the capsule's top right corner: Tab jumps out. */
function tabOutBadge(): HTMLElement {
	const holder = document.createElement('span');
	holder.className = 'pm-tab-out';
	holder.contentEditable = 'false';
	holder.setAttribute('aria-hidden', 'true');
	const badge = document.createElement('span');
	badge.className = 'pm-tab-out-badge';
	// ⇥ drawn, not a character: an arrow to a bar.
	badge.innerHTML = '<svg viewBox="0 0 12 10" width="10" height="8"><path d="M1 5h7.5M5.5 2l3 3-3 3M11 1.5v7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" stroke-linejoin="miter"/></svg>';
	holder.append(badge);
	return holder;
}

/** The capsule round the pair the caret is in, and its badge. */
function pairDecorations(doc: ProseNode, pair: Pair | null): DecorationSet {
	if (!pair) return DecorationSet.empty;
	return DecorationSet.create(doc, [
		Decoration.inline(pair.open, pair.close + 1, { class: 'pm-pair-capsule' }),
		Decoration.widget(pair.close + 1, tabOutBadge, { side: -1, key: 'tab-out', ignoreSelection: true }),
	]);
}

/** Typing an opener: the pair, the caret between; over selected text, the text wrapped and still selected. Null to type it as it is. */
export function pairInput(state: EditorState, from: number, to: number, text: string): Transaction | null {
	if (text.length !== 1 || !inProse(state, from, to)) return null;
	const $from = state.doc.resolve(from);
	const line = caretLine($from);
	if (!line) return null;
	const marks = state.storedMarks ?? $from.marks();
	if (from !== to) {
		const wrap = planWrap(line.before, text);
		if (!wrap) return null;
		const tr = state.tr.insert(to, state.schema.text(wrap.close, marks)).insert(from, state.schema.text(wrap.open, marks));
		tr.setSelection(TextSelection.create(tr.doc, from + 1, to + 1));
		return tr.setMeta(autoPairKey, { add: { open: from, close: to + 1, openText: wrap.open, closeText: wrap.close } } satisfies PairMeta);
	}
	const plan = planPair(line.before, line.after, text);
	if (!plan) return null;
	const tr = state.tr.insertText(plan.open + plan.close, from, to);
	tr.setSelection(TextSelection.create(tr.doc, from + 1));
	return tr.setMeta(autoPairKey, { add: { open: from, close: from + 1, openText: plan.open, closeText: plan.close } } satisfies PairMeta);
}

export function autoPairsPlugin(options: SmartTypingOptions): Plugin<PairState> {
	return new Plugin<PairState>({
		key: autoPairKey,
		state: {
			init: () => ({ pairs: [], decorations: DecorationSet.empty }),
			apply(tr, before, _old, state) {
				const meta = (tr.getMeta(autoPairKey) ?? {}) as PairMeta;
				let pairs = before.pairs;
				if (tr.docChanged) pairs = elsewhere(tr) ? [] : pairs.flatMap((pair) => mapPair(tr, pair) ?? []);
				if (meta.drop) pairs = pairs.filter((pair) => pair.open !== meta.drop!.open || pair.close !== meta.drop!.close);
				if (meta.add) pairs = [...pairs, meta.add];
				// The caret gone out of a pair: it is let go of.
				const { selection } = state;
				pairs = pairs.filter((pair) => selection.from > pair.open && selection.to <= pair.close);
				// While an input method writes, the capsule only moves with the text (redrawn, it would break the writing).
				const decorations = tr.getMeta('composition') && pairs.length ? before.decorations.map(tr.mapping, tr.doc) : pairDecorations(tr.doc, pairAround(pairs, selection));
				const next = { pairs, decorations };
				return next;
			},
		},
		appendTransaction(transactions, old, state) {
			// An empty pair whose opener went (`[[` asking for a page, `[@` for a work to cite, ⌫): its closer goes too.
			if (transactions.some((tr) => elsewhere(tr) || tr.getMeta('composition')) || !transactions.some((tr) => tr.docChanged)) return null;
			const pairs = autoPairKey.getState(old)?.pairs ?? [];
			let tr: Transaction | null = null;
			for (const pair of pairs) {
				if (pair.close !== pair.open + 1) continue;
				let at: number | null = pair.close;
				let gone = false;
				for (const each of transactions) {
					if (at == null) break;
					const opener = each.mapping.mapResult(pair.open, 1);
					if (opener.deletedAfter) gone = true;
					const closer = each.mapping.mapResult(at, 1);
					at = closer.deletedAfter ? null : closer.pos;
				}
				if (!gone || at == null) continue;
				if (state.doc.textBetween(at, Math.min(at + 1, state.doc.content.size)) !== pair.closeText) continue;
				if (at > 0 && state.doc.textBetween(at - 1, at) === pair.openText) continue;
				tr = (tr ?? state.tr).delete(at, at + 1);
			}
			return tr;
		},
		props: {
			decorations: (state) => autoPairKey.getState(state)?.decorations,
			handleTextInput(view, from, to, text) {
				if (view.composing || options.pairs?.() === false) return false;
				const { state } = view;
				const pair = from === to ? activePair(state) : null;
				if (pair && from === pair.close && closesPair(pair.closeText, text)) {
					// A straight quote over its curly closer: the caret goes past it.
					if (text !== pair.closeText) {
						view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pair.close + 1)).setMeta(autoPairKey, { drop: pair } satisfies PairMeta));
						return true;
					}
					// The closer typed: the one put in goes, and the one typed comes in its place as typed (so that `)` still
					// ends a link `[文字](地址)`, `】` a to-do `【】`).
					view.dispatch(state.tr.delete(pair.close, pair.close + 1).setMeta(autoPairKey, { drop: pair } satisfies PairMeta).setMeta('addToHistory', false));
					return false;
				}
				const tr = pairInput(state, from, to, text);
				if (!tr) return false;
				view.dispatch(tr.scrollIntoView());
				return true;
			},
			handleKeyDown(view, event) {
				if (!plain(event) || event.key !== 'Tab') return false;
				const pair = activePair(view.state);
				if (!pair) return false;
				const { state } = view;
				view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pair.close + 1)).setMeta(autoPairKey, { drop: pair } satisfies PairMeta).scrollIntoView());
				return true;
			},
		},
	});
}

/** ⌫ in an empty pair: both go. */
export function deleteEmptyPair(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
	const pair = activePair(state);
	if (!pair || pair.close !== pair.open + 1 || state.selection.from !== pair.close) return false;
	dispatch?.(state.tr.delete(pair.open, pair.close + 1).setMeta(autoPairKey, { drop: pair } satisfies PairMeta).scrollIntoView());
	return true;
}

/**
 * ⌫ right after a conversion (ours, or another input rule's), or in an empty pair. Asked before the editor's other
 * keys (put first among its plugins): those at a block's edge would otherwise take ⌫ after `# `, `- ` or a divider.
 */
export function smartBackspacePlugin(): Plugin {
	return new Plugin({
		props: {
			handleKeyDown(view, event) {
				if (!plain(event) || event.key !== 'Backspace') return false;
				const run = (command: (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean) => command(view.state, (tr) => view.dispatch(tr));
				return run(undoSmartInput) || run(deleteEmptyPair);
			},
		},
	});
}

/** The plugins, in the order they are to be asked: the pairs, then the conversions. */
export function smartTypingPlugins(options: SmartTypingOptions = {}): Plugin[] {
	return [smartBackspacePlugin(), autoPairsPlugin(options), smartRulesPlugin(options)];
}

/** For tests: whether the editor would pair or convert here at all. */
export const typingInProse = (state: EditorState, from: number, to = from) => inProse(state, from, to);

export type { EditorView };
