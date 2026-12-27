import type { MilkdownPlugin } from '@milkdown/ctx';
import { commandsCtx } from '@milkdown/kit/core';
import { toggleLinkCommand } from '@milkdown/kit/component/link-tooltip';
import { inlineCodeSchema } from '@milkdown/kit/preset/commonmark';
import { extendListItemSchemaForTask } from '@milkdown/kit/preset/gfm';
import { InputRule, inputRules } from '@milkdown/prose/inputrules';
import { splitBlock } from '@milkdown/prose/commands';
import { NodeSelection, Plugin, Selection, TextSelection, type EditorState } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { turnKeys } from './turn-keys.ts';
import { typingRulePlugins } from './typing-rules.ts';
import { smartTyping } from './smart-typing.ts';
import { BLOCK_KEYS } from '@blog/editor-kit/blocks/block-actions.ts';
import { comboKey, EDITOR_KEYS } from '../common/shortcuts.ts';
import { indentLine, outdentLine } from '@blog/editor-kit/blocks/line-nesting.ts';
import { duplicateBlocks, growIntoBlocks, linkInputRule, moveBlocks, selectBlockInHand, selectTextblock, todoInputRule, unlistAtStart, type Dispatch } from '@blog/editor-kit/blocks/block-keys.ts';

/** ⌘ on a Mac, Ctrl elsewhere. */
const modifier = (event: KeyboardEvent) => (navigator.platform.includes('Mac') ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);

/**
 * Notion's keys (see block-keys.ts), plus ⌘K on selected text for a link
 * (⌘K elsewhere finds an article). Put after the
 * editor's other plugins, so Esc goes to what is open first (a formula
 * being typed, a menu).
 */
/** What the keys need from the RetainNote around the editor. */
export type BlockKeysHost = {
	/** ⌘J: the AI in the editor, on the selected blocks. */
	askAI(): void;
	/** Space on an empty line: the AI in the editor, to write there. */
	writeWithAI(): void;
};

/** Selects the block the caret is in when nothing is selected; the copy or cut then goes on with it. */
function wholeBlockIfNothing(view: EditorView): boolean {
	const { selection } = view.state;
	if (selection instanceof TextSelection && selection.empty) selectBlockInHand(view.state, (tr) => view.dispatch(tr));
	return false;
}

const blockKeysPlugin = (host?: BlockKeysHost) => $prose(
	(ctx) =>
		new Plugin({
			props: {
				handleKeyDown(view, event) {
					if (event.isComposing || event.defaultPrevented) return false;
					const run = (command: (state: EditorState, dispatch?: Dispatch) => boolean) => command(view.state, (tr) => view.dispatch(tr));
					const plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
					if (event.key === 'Escape' && plain) return run(selectBlockInHand);
					// Space on an empty line of its own (not in a list or quote): the AI writes there, as Notion's.
					if (host && event.key === ' ' && plain) {
						const { selection } = view.state;
						const { $from } = selection;
						if (selection instanceof TextSelection && selection.empty && $from.depth === 1 && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
							host.writeWithAI();
							return true;
						}
					}
					// After what else Tab is for (out of a pair of brackets, a formula: smart-typing.ts, before this).
					if (event.key === 'Tab' && !event.altKey && !event.metaKey && !event.ctrlKey) return run(event.shiftKey ? outdentLine : indentLine);
					if (event.key === 'Backspace' && plain) return run(unlistAtStart);
					// ⇧Enter in a heading: the line after it, as Enter (SiYuan's): a heading has no line breaks (one was
					// written as a setext heading, `标题\` over `-`).
					if (event.key === 'Enter' && event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && view.state.selection.$from.parent.type.name === 'heading') {
						return run(splitBlock);
					}
					if (event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
						const up = event.key === 'ArrowUp';
						return run((state, dispatch) => growIntoBlocks(state, up ? -1 : 1, view.endOfTextblock(up ? 'up' : 'down'), dispatch));
					}
					if (!modifier(event) || event.altKey) return false;
					const key = event.key.toLowerCase();
					if (event.shiftKey && (event.key === comboKey(BLOCK_KEYS.moveUp) || event.key === comboKey(BLOCK_KEYS.moveDown))) return run((state, dispatch) => moveBlocks(state, event.key === comboKey(BLOCK_KEYS.moveUp) ? -1 : 1, dispatch));
					if (event.shiftKey) return false;
					// Their names in common/shortcuts.ts and block-actions.ts (BLOCK_KEYS), where 设置 › 快捷键 lists them.
					if (key === comboKey(EDITOR_KEYS.selectAll)) return run(selectTextblock);
					if (key === comboKey(BLOCK_KEYS.duplicate)) return run(duplicateBlocks);
					if (host && key === comboKey(EDITOR_KEYS.askAI)) {
						host.askAI();
						return true;
					}
					if (key === comboKey(EDITOR_KEYS.link)) {
						const { selection } = view.state;
						if (!(selection instanceof TextSelection) || selection.empty) return false;
						return ctx.get(commandsCtx).call(toggleLinkCommand.key);
					}
					return false;
				},
				handleDOMEvents: {
					// ⌘C or ⌘X with nothing selected: the block being written in, as
					// SiYuan has it (shown selected), not nothing.
					copy: (view) => wholeBlockIfNothing(view),
					cut: (view) => wholeBlockIfNothing(view),
				},
			},
			view(editorView) {
				// Tab or ⇧Tab that nothing took (blocks selected, a line out of a
				// list): kept in the editor, as SiYuan has it, not moving the focus
				// out of it to the next field on the page.
				const keepTab = (event: KeyboardEvent) => {
					if (event.key !== 'Tab' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
					if (event.target instanceof Element && event.target.closest('input, textarea, select, .cm-editor')) return;
					event.preventDefault();
				};
				editorView.dom.addEventListener('keydown', keepTab);
				return { destroy: () => editorView.dom.removeEventListener('keydown', keepTab) };
			},
		}),
);

export const todoPlugin = $prose(() =>
	inputRules({
		rules: [
			new InputRule(/^\[( |x|X)?\]\s$/u, todoInputRule),
			new InputRule(/(?<!!)\[([^[\]]+)\]\(([^()\s]+)\)$/u, linkInputRule, { inCodeMark: false }),
		],
	}),
);

/**
 * Blocks dropped where they were dragged: the caret at the end of their text,
 * as after typing them there. Not the block selected whole, nor the text of
 * several blocks, which shows them gray or highlighted until a click elsewhere
 * (one that seemed not to take, or began to drag the text) and which a key
 * typed would replace. A block with no text in it (a picture, a molecule)
 * stays selected.
 */
export const dropCaret = $prose(
	() =>
		new Plugin({
			appendTransaction(transactions, _before, state) {
				if (!transactions.some((tr) => tr.getMeta('uiEvent') === 'drop')) return null;
				const { selection } = state;
				if (selection.empty || (selection instanceof NodeSelection && !selection.node.isBlock)) return null;
				const end = Selection.findFrom(state.doc.resolve(selection.to), -1, true);
				if (!end || end.from <= selection.from) return null;
				return state.tr.setSelection(end);
			},
		}),
);

/**
 * A list item made in the editor is tight, as one typed by hand: a list put in it (Tab) is written without a
 * blank line before it, which would make the whole list loose and spaced out on the blog. Items read from the
 * file keep what it says. (On top of GFM's list item, the one with to-dos.)
 */
const tightListItems = extendListItemSchemaForTask.extendSchema((schema) => (ctx) => {
	const base = schema(ctx);
	return { ...base, attrs: { ...base.attrs, spread: { ...base.attrs?.spread, default: false } } };
});

/**
 * Inline code ends where it ends: what is typed or pasted right after it is plain text, as after a link (SiYuan's);
 * it went into the code, `代码后`. Inside it, it is code still.
 */
const inlineCodeEnds = inlineCodeSchema.extendSchema((schema) => (ctx) => ({ ...schema(ctx), inclusive: false }));

export function blockKeyPlugins(host?: BlockKeysHost): MilkdownPlugin[] {
	return [...smartTyping, turnKeys, blockKeysPlugin(host), todoPlugin, ...typingRulePlugins, tightListItems, inlineCodeEnds, dropCaret].flat();
}
