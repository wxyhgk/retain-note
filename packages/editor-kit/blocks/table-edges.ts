import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';

import { tableGrowBars, tableTabKeymap, type TableGrow } from './table-grow.ts';

/**
 * Round each table of the editor (the Milkdown fork's table view, Crepe's), from outside it:
 * - a table wider than the text column (its columns dragged wider, or grown: table-grow.ts) scrolls sideways in a box
 *   that reaches out to the editor pane's edges, its left edge still where the text starts: the box is pulled out by
 *   negative margins and the table pushed back in by as much padding (`--bleed-l`, `--bleed-r` on `.table-wrapper`,
 *   `is-bleeding` on the table's block, blocks.css), so the table slides into the margins as it is scrolled, not cut
 *   at the text's edge. Only a table at the top of the article does (one in a list, a quote, a callout would cross
 *   their indent: it scrolls in its own width). A narrow table is left as it was.
 * - its bars for more rows and columns (table-grow.ts).
 * Measured again when the pane changes width (the sidebar, the right panel, the window), and when the table does.
 *
 * From Ramet: packages/web/src/editor/bleed.ts (`trackBleed`), table-scroll.ts. Ramet's pane keeps room on its right
 * for its rail; here the pane is the editor's scrolling box (`pane`), all of it.
 */

export type TableEdgeOptions = {
	/** The editor's pane (the box that scrolls the article): wide tables reach out to its edges. */
	pane: () => HTMLElement | null;
};

type Tracked = { grow: TableGrow; scroller: HTMLElement; table: HTMLElement; onScroll: () => void };

const key = new PluginKey('table-edges');

class TableEdges {
	readonly #view: EditorView;
	readonly #pane: () => HTMLElement | null;
	readonly #tables = new Map<HTMLElement, Tracked>();
	readonly #resize: ResizeObserver;
	readonly #shown: MutationObserver;
	#observedPane: HTMLElement | null = null;
	#frame = 0;
	#looking = false;

	constructor(view: EditorView, options: TableEdgeOptions) {
		this.#view = view;
		this.#pane = options.pane;
		// Measured in the next frame, not in the observer's call: what is measured is written, which would be noticed again.
		this.#resize = new ResizeObserver(() => this.#schedule());
		// A table's view made or put away: by an edit, a part of a long article shown, or the fork's table view made
		// again for the same table (a decoration on it, the block selected), which no change of the document says.
		this.#shown = new MutationObserver((records) => {
			const tables = (nodes: NodeList) => [...nodes].some((node) => node instanceof Element && (node.matches('.milkdown-table-block') || !!node.querySelector('.milkdown-table-block')));
			if (records.some((record) => tables(record.addedNodes) || tables(record.removedNodes))) this.#look();
		});
		this.#shown.observe(view.dom, { childList: true, subtree: true });
		this.#find();
	}

	destroy(): void {
		cancelAnimationFrame(this.#frame);
		this.#resize.disconnect();
		this.#shown.disconnect();
		for (const [block, tracked] of this.#tables) this.#forget(block, tracked);
	}

	/** The tables looked for again, once, after what is changing now. */
	#look(): void {
		if (this.#looking) return;
		this.#looking = true;
		queueMicrotask(() => {
			this.#looking = false;
			if (this.#view.isDestroyed) return;
			this.#find();
		});
	}

	/** The tables shown now: new ones taken up, gone ones let go. */
	#find(): void {
		const blocks = new Set([...this.#view.dom.querySelectorAll<HTMLElement>('.milkdown-table-block')].filter((block) => block.closest('.ProseMirror') === this.#view.dom));
		for (const [block, tracked] of this.#tables) if (!blocks.has(block) || !block.isConnected) this.#forget(block, tracked);
		for (const block of blocks) if (!this.#tables.has(block)) this.#take(block);
		this.#schedule();
	}

	#take(block: HTMLElement): void {
		const scroller = block.querySelector<HTMLElement>('.table-wrapper');
		const body = block.querySelector<HTMLElement>('[data-content-dom]');
		const table = body?.parentElement;
		if (!scroller || !body || !table) return;
		const view = this.#view;
		block.querySelector('.column-width-handle')?.setAttribute('title', t('拖动改列宽，双击按内容定宽'));
		const grow = tableGrowBars({
			view,
			block,
			scroller,
			table,
			body,
			position: () => {
				try {
					// Inside the table's view: one after where the table starts.
					const pos = view.posAtDOM(block, 0) - 1;
					return view.state.doc.nodeAt(pos)?.type.spec.tableRole === 'table' ? pos : null;
				} catch {
					return null;
				}
			},
			edge: () => {
				const pane = this.#pane();
				if (!pane) return Infinity;
				const box = pane.getBoundingClientRect();
				return box.left + pane.clientLeft + pane.clientWidth;
			},
		});
		const onScroll = () => grow.layout();
		scroller.addEventListener('scroll', onScroll, { passive: true });
		this.#tables.set(block, { grow, scroller, table, onScroll });
		this.#resize.observe(block);
		this.#resize.observe(table);
	}

	#forget(block: HTMLElement, tracked: Tracked): void {
		tracked.grow.destroy();
		tracked.scroller.removeEventListener('scroll', tracked.onScroll);
		this.#resize.unobserve(block);
		this.#resize.unobserve(tracked.table);
		this.#tables.delete(block);
	}

	#schedule(): void {
		if (this.#frame) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#measure();
		});
	}

	/** Each table: wider than the text or not, how far its box reaches out, its bars. */
	#measure(): void {
		const pane = this.#pane();
		if (pane !== this.#observedPane) {
			if (this.#observedPane) this.#resize.unobserve(this.#observedPane);
			if (pane) this.#resize.observe(pane);
			this.#observedPane = pane;
		}
		const box = pane?.getBoundingClientRect();
		const paneLeft = box && pane ? box.left + pane.clientLeft : 0;
		const paneRight = box && pane ? paneLeft + pane.clientWidth : 0;
		for (const [block, { grow, scroller, table }] of this.#tables) {
			// Not shown (the source view, another view of the page): measured when it is.
			if (!block.offsetParent) continue;
			const wide = table.offsetWidth > block.clientWidth + 1;
			let left = 0;
			let right = 0;
			if (wide && pane && block.parentElement === this.#view.dom) {
				const at = block.getBoundingClientRect();
				left = Math.max(0, Math.floor(at.left - paneLeft));
				right = Math.max(0, Math.floor(paneRight - at.right));
			}
			block.classList.toggle('is-bleeding', wide);
			scroller.style.setProperty('--bleed-l', `${left}px`);
			scroller.style.setProperty('--bleed-r', `${right}px`);
			grow.layout();
		}
	}
}

/** Wide tables reaching out to the pane's edges, and every table's bars for more rows and columns (above). */
export function tableEdgePlugins(options: TableEdgeOptions) {
	const edges = $prose(() => new Plugin({ key, view: (view) => new TableEdges(view, options) }));
	return [edges, tableTabKeymap].flat();
}
