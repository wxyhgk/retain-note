import type { Slice } from '@milkdown/prose/model';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { PAGE_DRAG_TYPE, PAGES_DRAG_TYPE } from '../../common/page-drag.ts';
import { pageLinked } from '../page-line.ts';

/**
 * Pages dragged into a database, as Notion's: a line that is a page (a link to it alone, pm-page-link) dragged by its
 * handle onto a database's table or board, or a page from the tree, becomes a row of it (its page put under the
 * database, where it was let go among the rows); the line is gone from the page (it was the page's place here; the
 * page is the database's now). Anything else dragged there goes where it would have.
 */


/** What a drop asks of the RetainNote: the pages put under the database, in this order, where it was let go. */
export type DatabaseDrop = (database: string, pages: string[], place: { before?: string; after?: string }) => Promise<void>;

let dropInto: DatabaseDrop | null = null;
export function setDatabaseDrop(next: DatabaseDrop | null): void {
	dropInto = next;
}

/**
 * The pages a dragged slice is, when it is lines that are each a page and nothing else (empty lines among them let be:
 * a selection from the margin often takes the empty one at the end); null for anything else.
 */
export function slicePages(slice: Slice): string[] | null {
	const pages: string[] = [];
	let others = false;
	slice.content.forEach((node) => {
		const page = pageLinked(node);
		if (page) pages.push(page);
		else if (!(node.isTextblock && !node.textContent.trim())) others = true;
	});
	return pages.length && !others ? pages : null;
}

/** The database block under the pointer (its folder; a block not yet a database's has none). */
const databaseAt = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>('.database-block[data-database]') : null);

/** Where among the rows a drop goes: before or after the row (or card) under the pointer; else at the end. */
function placeAt(target: EventTarget | null, y: number): { before?: string; after?: string } {
	const row = target instanceof Element ? target.closest<HTMLElement>('[data-row], [data-board-card], [data-list-row], [data-timeline-row]') : null;
	const slug = row?.dataset.row ?? row?.dataset.boardCard ?? row?.dataset.listRow ?? row?.dataset.timelineRow;
	if (!row || !slug) return {};
	const box = row.getBoundingClientRect();
	return y < box.top + box.height / 2 ? { before: slug } : { after: slug };
}

/** The pages a drag carries (from the tree, or lines of this editor); null when it is not pages. */
function draggedPages(view: EditorView, event: DragEvent): { pages: string[] | null; fromTree: boolean } {
	const types = event.dataTransfer?.types ?? [];
	if (types.includes(PAGE_DRAG_TYPE)) {
		// The folders can be read only once it is dropped (not while it is dragged over).
		let pages: string[] | null = null;
		try {
			const list = JSON.parse(event.dataTransfer?.getData(PAGES_DRAG_TYPE) || 'null');
			pages = Array.isArray(list) && list.every((each) => typeof each === 'string') && list.length ? list : null;
		} catch {
			pages = null;
		}
		const one = event.dataTransfer?.getData(PAGE_DRAG_TYPE);
		return { pages: pages ?? (one ? [one] : []), fromTree: true };
	}
	return { pages: view.dragging ? slicePages(view.dragging.slice) : null, fromTree: false };
}

const key = new PluginKey('database-drop');

export const databaseDrop = $prose(
	() =>
		new Plugin({
			key,
			// Listened to on the document first (capture): before the editor's own drop, the columns' (beside a block),
			// and the database's table (which takes its rows' drags).
			view: (editorView) => {
				let marked: HTMLElement | null = null;
				const mark = (block: HTMLElement | null) => {
					if (marked === block) return;
					marked?.classList.remove('is-page-drop');
					marked = block;
					marked?.classList.add('is-page-drop');
				};
				const over = (event: DragEvent) => {
					const block = databaseAt(event.target);
					if (!block || !editorView.dom.contains(block)) return mark(null);
					const { pages } = draggedPages(editorView, event);
					if (!pages) return mark(null);
					event.preventDefault();
					event.stopPropagation();
					if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
					mark(block);
				};
				const drop = (event: DragEvent) => {
					mark(null);
					const block = databaseAt(event.target);
					if (!block || !editorView.dom.contains(block) || !dropInto) return;
					const { pages, fromTree } = draggedPages(editorView, event);
					const database = block.dataset.database!;
					if (!pages?.length) return;
					event.preventDefault();
					event.stopPropagation();
					const place = placeAt(event.target, event.clientY);
					const moved = pages.filter((page) => page !== database && page !== place.before && page !== place.after);
					// The lines that were these pages here: gone (the editor's selection is what was dragged).
					const dragging = editorView.dragging;
					editorView.dragging = null;
					if (!fromTree && dragging?.move) editorView.dispatch(editorView.state.tr.deleteSelection().scrollIntoView());
					if (moved.length) void dropInto(database, moved, place);
				};
				const leave = (event: DragEvent) => {
					if (!(event.relatedTarget instanceof Node) || !marked?.contains(event.relatedTarget)) mark(null);
				};
				const end = () => mark(null);
				// WebKit lets go only where the drag's coming in (dragenter) was taken too, not its moving (dragover) alone.
				document.addEventListener('dragenter', over, true);
				document.addEventListener('dragover', over, true);
				document.addEventListener('drop', drop, true);
				document.addEventListener('dragleave', leave, true);
				document.addEventListener('dragend', end, true);
				return {
					destroy() {
						mark(null);
						document.removeEventListener('dragenter', over, true);
						document.removeEventListener('dragover', over, true);
						document.removeEventListener('drop', drop, true);
						document.removeEventListener('dragleave', leave, true);
						document.removeEventListener('dragend', end, true);
					},
				};
			},
		}),
);
