import { menuAPI } from '@milkdown/crepe/feature/block-edit';
import { $prose } from '@milkdown/kit/utils';
import type { ReplaceStep } from '@milkdown/prose/transform';
import { Plugin, Selection, type EditorState, type Transaction } from '@milkdown/prose/state';

import { t } from '@blog/i18n/index.mjs';

/**
 * Where Notion's ＋ puts what is added, when that is not under the block that ends at `end`: with ⌥ held (`above`),
 * a new line over it; an empty line, that line itself. Null where a new line under it is right.
 */
export function placeAdded(state: EditorState, end: number, above: boolean): Transaction | null {
	const block = state.doc.resolve(end).nodeBefore;
	if (!block) return null;
	let start = end - block.nodeSize;
	if (block.type.name === 'paragraph' && !block.content.size) return state.tr.setSelection(Selection.near(state.doc.resolve(start + 1)));
	if (!above) return null;
	// Over a list's first item is over the list.
	for (let $start = state.doc.resolve(start); /_list$/u.test($start.parent.type.name) && $start.index() === 0; $start = state.doc.resolve(start)) start = $start.before();
	const tr = state.tr.insert(start, state.schema.nodes.paragraph!.create());
	// (Between two items the list is parted there: the first words after `start` are the new line's.)
	return tr.setSelection(Selection.near(tr.doc.resolve(start), 1)).scrollIntoView();
}

/**
 * The handle's ＋ and grip (they are the Milkdown fork's): what each says it does, and where the ＋ adds. The fork always
 * adds under the block; where that is not the place, its line is not let in and ours is made, the menu opened at it.
 */
export const addButtonPlugins = $prose((ctx) => {
	/** The ＋ let go just now: with ⌥ or not. */
	let pressed: { above: boolean } | null = null;
	let view: { dispatch(tr: Transaction): void; state: EditorState } | null = null;
	return new Plugin({
		filterTransaction: (tr, state) => {
			if (!pressed || !tr.docChanged) return true;
			const { above } = pressed;
			pressed = null;
			const placed = placeAdded(state, (tr.steps[0] as ReplaceStep).from, above);
			if (!placed) return true;
			// Right after the fork is done with its own (it opens the menu where its line would be).
			queueMicrotask(() => {
				if (!view || view.state.doc !== state.doc) return;
				view.dispatch(placeAdded(view.state, (tr.steps[0] as ReplaceStep).from, above)!);
				ctx.get(menuAPI.key).show(view.state.selection.from);
			});
			return false;
		},
		view: (editor) => {
			view = editor;
			const root = editor.dom.parentElement;
			const itemAt = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>('.milkdown-block-handle .operation-item') : null);
			const isAdd = (item: HTMLElement) => item === item.parentElement?.firstElementChild;
			const over = (event: Event) => {
				const item = itemAt(event);
				if (!item || item.title) return;
				const key = navigator.platform.startsWith('Mac') ? '⌥' : 'Alt';
				item.title = isAdd(item) ? t('点一下在下面加一块，按住 {key} 点加在上面', { key }) : t('拖动来移动，点一下打开菜单');
			};
			const up = (event: PointerEvent) => {
				const item = itemAt(event);
				if (!item || !isAdd(item)) return;
				pressed = { above: event.altKey };
				window.setTimeout(() => (pressed = null));
			};
			root?.addEventListener('pointerover', over);
			root?.addEventListener('pointerup', up, true);
			return {
				destroy: () => {
					view = null;
					root?.removeEventListener('pointerover', over);
					root?.removeEventListener('pointerup', up, true);
				},
			};
		},
	});
});
