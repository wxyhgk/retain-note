import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import { Plugin, type Selection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { blockAt } from '@blog/editor-kit/blocks/block-at.ts';
import { pointerAnchor } from '@blog/editor-kit/blocks/block-range-drag.ts';
import { BlockRangeSelection, selectableBlock, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';

/**
 * A right click on a block opens its menu at the pointer, as Notion's; the same one as its handle's (⠿). The system's
 * menu stays where it does what this one cannot: on selected words (拷贝, 查询), a link, a picture, a field, and
 * anywhere with ⇧ held (a word's spelling). A page's link has its own (article-links.ts), several blocks selected theirs
 * (block-range-drag.ts), a drawing or a database what they say themselves. ⇧F10: the menu of the block written in.
 */

/** Where a right click is the system's, or belongs to what is under it. */
const OTHERS = 'a[href], img, input, textarea, select, video, audio, iframe, canvas, .database-block, .chem-stage, [data-owns-pointer], .milkdown-block-menu, .milkdown-slash-menu, .milkdown-toolbar, .milkdown-link-preview, .milkdown-link-edit, .milkdown-block-handle';

/** The block `target` is in, as its handle would have it: an item of a list, a line in a callout, a table whole. */
function blockOf(view: EditorView, target: Element): number | null {
	if (target === view.dom || !view.dom.contains(target)) return null;
	let at: number;
	try {
		at = view.posAtDOM(target, 0, -1);
	} catch {
		return null;
	}
	const { doc } = view.state;
	const $at = doc.resolve(Math.max(0, Math.min(at, doc.content.size)));
	return selectableBlock(doc, $at.parent.isTextblock ? $at.before() : $at.pos)?.pos ?? null;
}

export const blockContextMenu = $prose(
	(ctx) =>
		new Plugin({
			props: {
				handleKeyDown(view, event) {
					if (event.key !== 'F10' || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || !view.editable) return false;
					const { selection, doc } = view.state;
					const several = selection instanceof BlockRangeSelection;
					// On selected words, the system's.
					if (!several && !selection.empty && selection.$from.parent.isTextblock) return false;
					const { $from } = selection;
					const pos = several ? selection.from : ($from.parent.isTextblock ? selectableBlock(doc, $from.before())?.pos : blockAt(doc, selection.from)?.pos);
					if (pos === undefined) return false;
					const caret = view.coordsAtPos(selection.from);
					event.preventDefault();
					ctx.get(blockMenuAPI.key).toggle(pos, pointerAnchor(caret.left, caret.bottom), 'below');
					return true;
				},
			},
			view: (view) => {
				const root = view.dom.parentElement;
				/** What was selected as the button went down: a Mac selects the word under it before the menu is asked for. */
				let before: Selection | null = null;
				const down = (event: MouseEvent) => {
					if (event.button === 2 || event.ctrlKey) before = view.state.selection;
				};
				// ⇧ held: the system's, whatever is there (nothing of the page's hears of it).
				const first = (event: MouseEvent) => {
					if (event.shiftKey && event.target instanceof Node && view.dom.contains(event.target)) event.stopPropagation();
				};
				const menu = (event: MouseEvent) => {
					const was = before;
					before = null;
					const target = event.target instanceof Element ? event.target : null;
					// A finger held down selects words (its menu is the handle's).
					if (event.defaultPrevented || !target || !view.editable || view.composing || (event as PointerEvent).pointerType === 'touch') return;
					// A widget, a molecule or an app at rest is a block like any other (block-stage.ts); worked in, its own.
					if (!target.closest('.block-stage') && target.closest(OTHERS)) return;
					const selection = was && was.$from.doc === view.state.doc ? was : view.state.selection;
					const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
					const several = selection instanceof BlockRangeSelection;
					if (!several && !selection.empty && at !== undefined && at >= selection.from && at <= selection.to) return;
					// Words selected in a code block, which has a selection of its own.
					if (target.closest('.cm-editor') && !getSelection()?.isCollapsed) return;
					const pos = blockOf(view, target);
					if (pos === null) return;
					event.preventDefault();
					const anchor = pointerAnchor(event.clientX, event.clientY);
					if (several && pos >= selection.from && pos < selection.to) return ctx.get(blockMenuAPI.key).toggle(selection.from, anchor);
					const chosen = selectBlockForHandle(view.state, pos);
					if (chosen) view.dispatch(view.state.tr.setSelection(chosen).setMeta('addToHistory', false));
					ctx.get(blockMenuAPI.key).toggle(pos, anchor);
				};
				root?.addEventListener('mousedown', down, true);
				root?.addEventListener('contextmenu', first, true);
				root?.addEventListener('contextmenu', menu);
				return {
					destroy: () => {
						root?.removeEventListener('mousedown', down, true);
						root?.removeEventListener('contextmenu', first, true);
						root?.removeEventListener('contextmenu', menu);
					},
				};
			},
		}),
);
