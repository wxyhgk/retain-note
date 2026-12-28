import { Plugin, TextSelection } from '@milkdown/prose/state';
import { CellSelection, selectedRect } from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { SHADES, shadeLines, tableShades, type Shade, type ShadeAxis } from '@blog/editor-kit/blocks/table-shades.ts';
import { t } from '@blog/i18n/index.mjs';

const ROOM = 8;
const HANDLE = '.milkdown-table-block .cell-handle';

const axisOf = (handle: HTMLElement): ShadeAxis => (handle.dataset.role === 'col-drag-handle' ? 'col' : 'row');

/** The rows or columns selected (a handle clicked selects its own), and the shade of the first. */
function linesInHand(view: EditorView, axis: ShadeAxis): { pos: number; lines: number[]; shade: Shade | null } | null {
	if (!(view.state.selection instanceof CellSelection)) return null;
	const { table, tableStart, top, bottom, left, right } = selectedRect(view.state);
	const [from, to] = axis === 'row' ? [top, bottom] : [left, right];
	const shades = tableShades(table);
	return { pos: tableStart - 1, lines: Array.from({ length: to - from }, (_, index) => from + index), shade: (axis === 'row' ? shades.rows : shades.columns)[from] ?? null };
}

/** 底色 in a row's or a column's menu, before what deletes it: none, and three grays; the one it has marked. */
function shadesOf(view: EditorView, handle: HTMLElement, menu: HTMLElement): void {
	const axis = axisOf(handle);
	const now = linesInHand(view, axis)?.shade ?? null;
	let row = menu.querySelector<HTMLElement>('.table-shades');
	if (!row) {
		row = document.createElement('div');
		row.className = 'table-shades';
		row.setAttribute('role', 'group');
		row.setAttribute('aria-label', t('底色'));
		const name = document.createElement('span');
		name.textContent = t('底色');
		row.append(name);
		const labels: Record<Shade | 'none', string> = { none: t('无底色'), light: t('浅灰'), medium: t('中灰'), dark: t('深灰') };
		for (const shade of [null, ...SHADES]) {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'table-shade';
			button.dataset.shade = shade ?? 'none';
			button.title = labels[shade ?? 'none'];
			button.setAttribute('aria-label', button.title);
			button.addEventListener('click', () => {
				const held = view.editable ? linesInHand(view, axis) : null;
				if (!held) return;
				const tr = shadeLines(view.state.tr, held.pos, axis, held.lines, shade);
				menu.dataset.show = 'false';
				if (tr.docChanged) {
					// The caret in it, no longer selected: the blue over it would hide the gray just given.
					const { $anchorCell } = view.state.selection as CellSelection;
					view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve($anchorCell.pos + $anchorCell.nodeAfter!.nodeSize - 1), -1)));
				}
				view.focus();
			});
			row.append(button);
		}
		// Not the handle's (a click on it opens and shuts the menu, a drag moves the row), nor the editor's.
		for (const type of ['pointerdown', 'mousedown', 'click'] as const) row.addEventListener(type, (event) => event.stopPropagation());
		row.addEventListener('mousedown', (event) => event.preventDefault());
		menu.insertBefore(row, menu.lastElementChild);
	}
	for (const button of row.querySelectorAll<HTMLElement>('.table-shade')) button.setAttribute('aria-pressed', String(button.dataset.shade === (now ?? 'none')));
}

/**
 * A table's row or column menu (Crepe's, opened by a click on its handle, always under a column's and beside a row's)
 * kept in the window: moved in from its sides, and over the handle where there is no room under it. 底色 is put in it.
 *
 * And a row or a column dragged by its handle let go anywhere in the editor: the table's view takes the drag only while
 * it moves over the table, not as it comes over one thing after another, nor in the margin the row's handle is in. Let
 * go there the browser called it off, and nothing was moved.
 */
export const tableMenus = $prose(
	() =>
		new Plugin({
			view: (view) => {
				const root = view.dom.parentElement;
				// Shown by Crepe: at the click on its handle, or, the row now selected and the table's view made again for it, in
				// the next frame by the new one.
				const shown = new MutationObserver((records) => {
					for (const { target } of records) {
						const menu = target instanceof HTMLElement && target.matches(`${HANDLE} .button-group[data-show="true"]`) ? target : null;
						if (!menu) continue;
						if (view.editable) shadesOf(view, menu.closest<HTMLElement>(HANDLE)!, menu);
						// Once the handle is put where it goes, too.
						requestAnimationFrame(() => place(menu));
					}
				});
				const place = (menu: HTMLElement) => {
					const handle = menu.closest<HTMLElement>(HANDLE)!;
					menu.style.translate = '';
					const box = menu.getBoundingClientRect();
					const grip = handle.getBoundingClientRect();
					const x = Math.max(ROOM - box.left, Math.min(0, window.innerWidth - ROOM - box.right));
					const over = box.bottom - (window.innerHeight - ROOM);
					const y = over <= 0 ? 0 : axisOf(handle) === 'col' ? grip.top - 4 - box.bottom : -over;
					// Over the handle only where it is seen whole there.
					if (x || y) menu.style.translate = `${x}px ${box.top + y < ROOM ? 0 : y}px`;
				};
				let dragging = false;
				const start = (event: Event) => {
					dragging = event.target instanceof Element && event.target.closest(HANDLE) !== null;
				};
				const stop = () => {
					dragging = false;
				};
				const over = (event: Event) => {
					if (dragging) event.preventDefault();
				};
				if (root) shown.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-show'] });
				root?.addEventListener('dragstart', start, true);
				root?.addEventListener('dragenter', over);
				root?.addEventListener('dragover', over);
				window.addEventListener('dragend', stop, true);
				return {
					destroy() {
						shown.disconnect();
						root?.removeEventListener('dragstart', start, true);
						root?.removeEventListener('dragenter', over);
						root?.removeEventListener('dragover', over);
						window.removeEventListener('dragend', stop, true);
					},
				};
			},
		}),
);
