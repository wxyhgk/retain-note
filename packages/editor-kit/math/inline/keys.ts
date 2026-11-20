import { TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { keymap } from '@milkdown/prose/keymap';
import { $prose } from '@milkdown/utils';

import { typeBrace } from '../latex-assist.ts';
import { applyExpand, applyFormulaEdit, closeTypedFormula, collapseMath, finishLiveMath, insertInlineFormula } from './edits.ts';
import { formulaSourceAt, readMathSource } from './source.ts';
import { idleMath, literalDollarMarkName, liveMathKey, mathPendingMarkName } from './state.ts';
import { planArmedFormula, planDollarBlock, planDollarEscape, planDollarMath, planLiteralDollarChar } from './typing.ts';

/** What typing and keys do to inline formulas (the plans are in `typing.ts`). */

/** Text typed into the editor: `$` closing or opening a formula, braces paired in one, text typed into an open source. Whether it was taken. */
export function inlineMathTextInput(view: EditorView, from: number, to: number, text: string): boolean {
	if (view.composing) return false;
	const edit = liveMathKey.getState(view.state) ?? idleMath;
	const live = edit.live;
	if ((text === '{' || text === '}') && from === to) {
		const source = formulaSourceAt(view.state, live);
		const brace = source ? typeBrace(source.text, source.caret, source.caret, text) : null;
		if (source && brace) {
			applyFormulaEdit(view, source, brace);
			return true;
		}
	}
	if (live && text !== '$' && text !== '\n' && from === to && from > live.from && from < live.to) {
		view.dispatch(view.state.tr.insertText(text, from).scrollIntoView());
		return true;
	}
	const literalChar = planLiteralDollarChar(view.state.doc, from, to, text);
	if (literalChar) {
		view.dispatch(view.state.tr.insertText(literalChar.text, literalChar.from, literalChar.to).scrollIntoView());
		return true;
	}
	if (text !== '$') return false;
	if (live && from === to && from > live.from && from === live.to - 1) {
		const source = readMathSource(view.state.doc, live.from, live.to);
		if (source) {
			const committed = collapseMath(view.state, {
				from: live.from,
				to: live.to,
				value: source.value,
				cursor: live.from + 1,
			});
			if (committed) {
				view.dispatch(committed.setMeta(liveMathKey, { arm: committed.selection.from, live: null }));
				return true;
			}
		}
	}
	const armed = !live && edit.arm != null && from === to ? planArmedFormula(view.state.doc, edit.arm, from) : null;
	if (armed) return closeTypedFormula(view, armed, true);
	const dropArm = !live && edit.arm != null && from === to;
	const plan = planDollarMath(view.state.doc, from, to);
	if (!plan) return false;
	if (plan.kind === 'literal') {
		const literal = view.state.schema.marks[literalDollarMarkName];
		if (literal && plan.from < from) {
			const base = (view.state.storedMarks ?? view.state.selection.$from.marks()).filter(
				(mark) => mark.type.name !== literalDollarMarkName && mark.type.name !== mathPendingMarkName,
			);
			const dollar = view.state.schema.text('$', [...base, literal.create()]);
			let tr = view.state.tr.replaceWith(plan.from, plan.to, dollar).setStoredMarks(base);
			if (dropArm) tr = tr.setMeta(liveMathKey, { arm: null, live: null });
			view.dispatch(tr.scrollIntoView());
			return true;
		}
		let tr = view.state.tr.insertText('$', plan.from, plan.to);
		if (dropArm) tr = tr.setMeta(liveMathKey, { arm: null, live: null });
		view.dispatch(tr.scrollIntoView());
		return true;
	}
	return closeTypedFormula(view, plan, false);
}

/**
 * A key without modifiers: the LaTeX help's first (`latexKey`), then Esc and Enter finishing a formula or making a
 * formula block, and arrows or deleting into a formula opening its source. Whether it was taken.
 */
export function inlineMathKeyDown(view: EditorView, event: KeyboardEvent, latexKey: (view: EditorView, event: KeyboardEvent) => boolean): boolean {
	if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return false;
	const selection = view.state.selection;
	if (!(selection instanceof TextSelection) || !selection.empty) return false;
	if (latexKey(view, event)) return true;
	const live = (liveMathKey.getState(view.state) ?? idleMath).live;
	const inside = Boolean(live && selection.from > live.from && selection.from < live.to);
	if (event.key === 'Escape') {
		if (inside && live && finishLiveMath(view, live)) return true;
		const escapePlan = planDollarEscape(view.state.doc, selection.from);
		if (!escapePlan) return false;
		const at = escapePlan.at;
		let tr = view.state.tr.insertText('$', at);
		tr = tr
			.setSelection(TextSelection.create(tr.doc, at))
			.setMeta(liveMathKey, { from: at - 1, to: at + 1 })
			.scrollIntoView();
		view.dispatch(tr);
		return true;
	}
	if (event.key === 'Enter') {
		if (inside && live) {
			if (finishLiveMath(view, live)) return true;
			const blockFromInside = planDollarBlock(view.state.doc, live.to);
			if (blockFromInside) {
				let tr = view.state.tr.replaceWith(blockFromInside.from, blockFromInside.to, blockFromInside.nodes);
				const cursor = Math.max(0, Math.min(blockFromInside.cursor, tr.doc.content.size));
				tr = tr
					.setSelection(TextSelection.near(tr.doc.resolve(cursor), 1))
					.setMeta(liveMathKey, null)
					.scrollIntoView();
				view.dispatch(tr);
				return true;
			}
		}
		const blockPlan = planDollarBlock(view.state.doc, selection.from);
		if (!blockPlan) return false;
		let tr = view.state.tr.replaceWith(blockPlan.from, blockPlan.to, blockPlan.nodes);
		const cursor = Math.max(0, Math.min(blockPlan.cursor, tr.doc.content.size));
		tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor), 1)).setMeta(liveMathKey, null).scrollIntoView();
		view.dispatch(tr);
		return true;
	}
	// Moving or deleting into a formula opens its source, rather than passing or deleting it whole.
	if ((event.key === 'ArrowRight' || event.key === 'Delete') && selection.$from.nodeAfter?.type.name === 'math_inline') {
		return applyExpand(view, selection.from, 'start');
	}
	const before = selection.$from.nodeBefore;
	if ((event.key === 'ArrowLeft' || event.key === 'Backspace') && before?.type.name === 'math_inline') {
		return applyExpand(view, selection.from - before.nodeSize, 'end');
	}
	return false;
}

/** ⌘⇧E (Ctrl elsewhere): an inline formula where the caret is. */
export const inlineMathKeys = $prose(() => keymap({ 'Mod-Shift-e': (_state, _dispatch, view) => (view ? insertInlineFormula(view) : false) }));
