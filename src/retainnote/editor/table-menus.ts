import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

const ROOM = 8;

/**
 * A table's row or column menu (Crepe's, opened by a click on its handle, always under a column's and beside a row's)
 * kept in the window: moved in from its sides, and over the handle where there is no room under it.
 */
export const tableMenus = $prose(
	() =>
		new Plugin({
			view: (view) => {
				const root = view.dom.parentElement;
				const click = (event: Event) => {
					const handle = event.target instanceof Element ? event.target.closest<HTMLElement>('.milkdown-table-block .cell-handle') : null;
					if (!handle) return;
					// Once Crepe has shown it.
					requestAnimationFrame(() => {
						const menu = handle.querySelector<HTMLElement>('.button-group[data-show="true"]');
						if (!menu) return;
						menu.style.translate = '';
						const box = menu.getBoundingClientRect();
						const grip = handle.getBoundingClientRect();
						const x = Math.max(ROOM - box.left, Math.min(0, window.innerWidth - ROOM - box.right));
						const over = box.bottom - (window.innerHeight - ROOM);
						const column = handle.dataset.role === 'col-drag-handle';
						const y = over <= 0 ? 0 : column ? grip.top - 4 - box.bottom : -over;
						// Over the handle only where it is seen whole there.
						if (x || y) menu.style.translate = `${x}px ${box.top + y < ROOM ? 0 : y}px`;
					});
				};
				root?.addEventListener('click', click, true);
				return { destroy: () => root?.removeEventListener('click', click, true) };
			},
		}),
);
