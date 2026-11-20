import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, prosePluginsCtx } from '@milkdown/kit/core';
import type { Node as ProseMirrorNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin, type EditorState } from '@milkdown/prose/state';
import { DecorationSet } from '@milkdown/prose/view';

import { completionQuery } from './latex-assist.ts';
import { latexCompletion } from './inline/completion.ts';
import { applyExpand, collapseMath } from './inline/edits.ts';
import { inlineMathKeyDown, inlineMathKeys, inlineMathTextInput } from './inline/keys.ts';
import { pasteInlineMath } from './inline/paste.ts';
import { sourceDecorations } from './inline/preview.ts';
import { literalDollarSchema, mathPendingSchema } from './inline/schema.ts';
import { formulaSourceAt, openMathAround, readMathSource } from './inline/source.ts';
import { idleMath, isArmedMeta, isLiveRange, liveMathKey, mapLive, mathPendingMarkName, type InlineMathState } from './inline/state.ts';
import { openEmptyMathPair, planDollarBlock, planMathSource } from './inline/typing.ts';
import { inlineMathViewPlugin } from './inline/view.ts';

/**
 * Inline formulas (`$…$`): their source shown in place, the drawing floating above it, while the caret is in one;
 * drawn as a formula once it leaves. The parts are in `inline/`: the marks and the plugin's state (`state.ts`,
 * `schema.ts`), reading a formula out of the text (`source.ts`), what typing does (`typing.ts`, `keys.ts`), paste
 * (`paste.ts`), the steps dispatched (`edits.ts`), the open source's look (`preview.ts`), the drawn formula
 * (`view.ts`) and the LaTeX completions (`completion.ts`). This file wires them into the editor; the names other
 * files use are exported from here.
 */

export { insertInlineFormula } from './inline/edits.ts';
export { expandInlineMathSlice, splitInlineMath, type InlineMathPiece } from './inline/paste.ts';
export { formulaSourceAt, mathCommandSpans, openMathAround, readMathSource } from './inline/source.ts';
export { literalDollarMarkName, mathPendingMarkName } from './inline/state.ts';
export {
	inlineMathKeyAction,
	openEmptyMathPair,
	planArmedFormula,
	planDollarBlock,
	planDollarEscape,
	planDollarMath,
	planExpandInlineMath,
	planLiteralDollarChar,
	planMathSource,
	planPromoteInlineMath,
	type DollarPlan,
	type InlineMathKeyAction,
	type MathSourcePlan,
} from './inline/typing.ts';

/**
 * Whether Enter where the caret is is a formula's (one being written or its completions, a `$$` line becoming a
 * formula block): an editor that sends with Enter (the AI panel's input) leaves it to the formula then.
 */
export function formulaTakesEnter(state: EditorState): boolean {
	const { selection } = state;
	const live = (liveMathKey.getState(state) ?? idleMath).live;
	// Inside a formula being edited; where commands are offered (Enter chooses one); a `$$` line.
	if (live && selection.from > live.from && selection.from < live.to) return true;
	const source = formulaSourceAt(state, live);
	if (source && completionQuery(source.text, source.caret)) return true;
	return planDollarBlock(state.doc, selection.from) !== null;
}

function rangeFullyMarked(doc: ProseMirrorNode, from: number, to: number, markName: string): boolean {
	let marked = true;
	let seen = false;
	doc.nodesBetween(from, to, (node) => {
		if (!marked) return false;
		if (!node.isText) return undefined;
		seen = true;
		if (!node.marks.some((mark) => mark.type.name === markName)) marked = false;
		return false;
	});
	return seen && marked;
}

const inlineMathEditPlugin: MilkdownPlugin = (ctx: Ctx) => async () => {
	await ctx.wait(SchemaReady);
	/** This editor's LaTeX completions. */
	const latex = latexCompletion();

	const plugin = new Plugin<InlineMathState>({
		key: liveMathKey,
		state: {
			init: () => idleMath,
			apply(tr, value) {
				const meta = tr.getMeta(liveMathKey);
				if (meta === null) return idleMath;
				if (isLiveRange(meta)) return { live: { from: meta.from, to: meta.to }, arm: null };
				if (isArmedMeta(meta)) return { live: null, arm: meta.arm };
				let live = value.live;
				let arm = value.arm;
				if (tr.docChanged) {
					if (live) live = mapLive(tr, live);
					if (arm != null) arm = tr.mapping.map(arm, -1);
				}
				return { live, arm };
			},
		},
		appendTransaction(transactions, _oldState, newState) {
			if (transactions.some((transaction) => transaction.getMeta('composition'))) return null;
			const edit = liveMathKey.getState(newState) ?? idleMath;
			const live = edit.live;
			const selection = newState.selection;
			if (!live) {
				if (edit.arm != null) {
					const arm = edit.arm;
					const left =
						!selection.empty ||
						selection.from < arm ||
						!newState.doc.resolve(arm).sameParent(newState.doc.resolve(selection.from));
					if (left) return newState.tr.setMeta(liveMathKey, { arm: null, live: null });
				}
				if (!selection.empty) return null;
				const empty = openEmptyMathPair(newState.doc, selection.from);
				return empty ? newState.tr.setMeta(liveMathKey, empty) : null;
			}
			const plan = planMathSource(newState.doc, live, { from: selection.from, to: selection.to });
			if (plan.action === 'noop') return null;
			if (plan.action === 'clear') {
				let tr = newState.tr.setMeta(liveMathKey, null);
				const pending = newState.schema.marks[mathPendingMarkName];
				if (pending && live.from >= 0 && live.to <= newState.doc.content.size && live.from < live.to) {
					tr = tr.removeMark(live.from, live.to, pending);
				}
				return tr;
			}
			if (plan.action === 'collapse') return collapseMath(newState, plan);
			const pending = newState.schema.marks[mathPendingMarkName];
			const source = readMathSource(newState.doc, live.from, live.to);
			if (!pending || !source || rangeFullyMarked(newState.doc, live.from, live.to, mathPendingMarkName)) return null;
			const marked = newState.tr.addMark(live.from, live.to, pending.create());
			return marked.docChanged ? marked : null;
		},
		props: {
			decorations(state) {
				const edit = liveMathKey.getState(state) ?? idleMath;
				const live = edit.live;
				if (live && live.from >= 0 && live.to <= state.doc.content.size && live.from < live.to) {
					return sourceDecorations(state, live.from, live.to);
				}
				if (!state.selection.empty) return DecorationSet.empty;
				const around = openMathAround(state.doc, state.selection.from);
				if (!around) return DecorationSet.empty;
				return sourceDecorations(state, around.from, around.to);
			},
			handleTextInput(view, from, to, text) {
				return inlineMathTextInput(view, from, to, text);
			},
			handlePaste(view, event, slice) {
				return pasteInlineMath(view, event, slice);
			},
			handleKeyDown(view, event) {
				return inlineMathKeyDown(view, event, latex.key);
			},
			handleDOMEvents: {
				blur: (view) => {
					latex.blur(view);
					return false;
				},
			},
		},
		view(editorView) {
			latex.mount(editorView);
			return {
				destroy() {
					latex.destroy();
				},
				update(view) {
					latex.offer(view);
					const selection = view.state.selection;
					if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'math_inline') return;
					const pos = selection.from;
					queueMicrotask(() => {
						if (view.isDestroyed) return;
						const current = view.state.selection;
						if (!(current instanceof NodeSelection) || current.from !== pos || current.node.type.name !== 'math_inline') return;
						applyExpand(view, pos, 'end');
					});
				},
			};
		},
	});
	ctx.update(prosePluginsCtx, (plugins) => [plugin, ...plugins]);
	return () => {
		ctx.update(prosePluginsCtx, (plugins) => plugins.filter((item) => item !== plugin));
	};
};

export const inlineMathPlugins = [...literalDollarSchema, ...mathPendingSchema, inlineMathEditPlugin, inlineMathViewPlugin, inlineMathKeys];
