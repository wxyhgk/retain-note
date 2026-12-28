import { schemaCtx } from '@milkdown/kit/core';
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from '@milkdown/prose/inputrules';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

import { todoInputRule } from '@blog/editor-kit/blocks/block-keys.ts';
import { turnIn } from './turn-keys.ts';
import { undoBoundary } from '@blog/editor-kit/undo-boundary.ts';

/**
 * The Markdown shortcuts as a Chinese input method types them (as SiYuan
 * takes them), so they need no switch to English: `》` at the start of a line
 * is a quote, `【】` a to-do, `···` (the backtick key) a code block.
 */
export const fullWidthRules = $prose((ctx) => {
	const schema = ctx.get(schemaCtx);
	const rules: InputRule[] = [new InputRule(/^【( |x|X)?】\s?$/u, todoInputRule)];
	const quote = schema.nodes.blockquote;
	if (quote) rules.push(wrappingInputRule(/^\s*》$/u, quote));
	const code = schema.nodes.code_block;
	if (code) rules.push(textblockTypeInputRule(/^···([\w+#-]*)\s$/u, code, (match) => ({ language: match[1] ?? '' })));
	return inputRules({ rules });
});

/**
 * A shortcut typed at the start of a line that is something already (a heading, a list's item): the line is that now, as
 * Notion's, and not `- ` left in its words. `# ` in a heading says its level, not how much deeper. Null in a plain line:
 * the rules after this one.
 */
function turnedByRule(state: EditorState, start: number, end: number, kind: string): Transaction | null {
	const $start = state.doc.resolve(start);
	const line = $start.parent;
	const item = $start.depth > 1 && $start.node(-1).type.name === 'list_item' && $start.index(-1) === 0 ? $start.node(-1) : null;
	if ($start.parentOffset !== 0 || (line.type.name !== 'heading' && !item)) return null;
	const now = line.type.name === 'heading' ? `h${line.attrs.level}` : item!.attrs.checked != null ? 'task' : $start.node(-2).type.name === 'ordered_list' ? 'ordered' : 'bullet';
	const tr = state.tr.delete(start, end);
	tr.setSelection(TextSelection.create(tr.doc, start));
	if (now === kind) return line.type.name === 'heading' ? tr : null;
	// A toggle heading's level: it stays one.
	return turnIn(tr, line.attrs.toggle && /^h\d$/u.test(kind) ? `toggle-${kind}` : kind);
}

const turnRules = $prose(() =>
	inputRules({
		rules: [
			new InputRule(/^(#{1,3})\s$/u, (state, match, start, end) => turnedByRule(state, start, end, `h${match[1]!.length}`)),
			new InputRule(/^[-+*]\s$/u, (state, _match, start, end) => turnedByRule(state, start, end, 'bullet')),
			new InputRule(/^1\.\s$/u, (state, _match, start, end) => turnedByRule(state, start, end, 'ordered')),
			new InputRule(/^\[ ?\]\s$/u, (state, _match, start, end) => (state.doc.resolve(start).parent.type.name === 'heading' ? turnedByRule(state, start, end, 'task') : null)),
			new InputRule(/^>\s$/u, (state, _match, start, end) => turnedByRule(state, start, end, 'quote')),
		],
	}),
);

const apartKey = new PluginKey<boolean>('typing-rule-apart');

/** Whether an input rule (`# `, `> `, `$…$`) made this change. */
function byInputRule(tr: Transaction, plugins: readonly Plugin[]): boolean {
	return plugins.some((plugin) => (plugin.spec as { isInputRules?: boolean }).isInputRules && tr.getMeta(plugin) != null);
}

/**
 * What an input rule makes of what is typed is a step of its own to undo: ⌘Z
 * after `# ` and a heading typed fast takes back the heading's text, then the
 * heading, then the `#`, not all of them at once (they are less than half a
 * second apart, which joins them).
 */
export const ruleStepApart = $prose(
	() =>
		new Plugin({
			key: apartKey,
			state: {
				init: () => false,
				apply: (tr, after, _old, state) => (tr.docChanged ? byInputRule(tr, state.plugins) : after),
			},
			filterTransaction(tr, state) {
				if (tr.docChanged && (apartKey.getState(state) || byInputRule(tr, state.plugins))) undoBoundary(state, tr);
				return true;
			},
		}),
);

export const typingRulePlugins = [turnRules, fullWidthRules, ruleStepApart];
