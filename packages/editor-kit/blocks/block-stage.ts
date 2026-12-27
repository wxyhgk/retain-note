import type { Node as ProseNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';
import { STAGE_LEAVE } from '@blog/markdown/widgets/fence-size.mjs';

/**
 * A block that holds something to work in (a page in a frame, a 3D molecule, an app), as Notion has its HTML blocks: at
 * rest it is a picture of itself. The wheel scrolls the article over it, a click selects it, and nothing in it is moved
 * by mistake; 点击操作, shown as it is pointed at, lets one in, and a click elsewhere or Esc takes one out again.
 * Its bottom edge is dragged for its height, its two bottom corners for its width too.
 *
 * It is a layer over the block's picture (`stage`), in the box whose width is dragged (`box`): what is under it is not
 * touched, so a frame is never loaded again by it. Its look: blocks.css (`.block-stage`).
 */

export type StageSize = {
	/** In pixels; null: as tall as it is by itself. */
	height: number | null;
	/** In percent of the text's width; null: as wide as the text. */
	width: number | null;
};

export type StageOptions = {
	/** What is covered: looked up again as the block draws itself anew. */
	stage(): HTMLElement | null;
	/** Whether there is something to work in now (not in one that only shows). */
	live(): boolean;
	/** Selects the block (a click on it at rest). Left out: the block does that by itself. */
	select?(): void;
	/** A double click lets one in, unless it means something else in this block (a molecule: its sheet). */
	doubleClick?: boolean;
	size?: {
		least: number;
		most: number;
		/** Shows a size, as it is dragged. */
		show(size: StageSize): void;
		/** Writes it in the article. */
		write(size: StageSize): void;
		/** What is written now. */
		read(): StageSize;
	};
};

export type Stage = { sync(): void; leave(): void; destroy(): void };

const LEAST_WIDTH = 20;
// @blog/icons: actions.mousePointerClick (tools/icon-copies.mjs).
const POINT_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M8.25 8.25L22.5 13L16.25 16.25L13 22.5zM7.49 1.5L9.74 1.5L9.74 5.5L7.49 5.5zM1.5 7.49L5.5 7.49L5.5 9.74L1.5 9.74zM1.95 3.55L4.95 6.55L6.55 4.95L3.55 1.95z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** The one being worked in: there is one at a time. */
let entered: { leave(): void } | null = null;

export function stageBlock(box: HTMLElement, options: StageOptions): Stage {
	const layer = document.createElement('div');
	layer.className = 'block-stage';
	layer.contentEditable = 'false';
	// Its presses are its own, not the start of a selecting drag.
	layer.dataset.ownsPointer = '';

	const shield = document.createElement('div');
	shield.className = 'block-stage-shield';
	const enterButton = document.createElement('button');
	enterButton.type = 'button';
	enterButton.className = 'block-stage-enter';
	enterButton.innerHTML = POINT_ICON;
	enterButton.append(t('点击操作'));
	enterButton.title = t('在里面操作；点别处或按 Esc 退出');
	shield.append(enterButton);
	layer.append(shield);
	box.classList.add('has-block-stage');
	box.append(layer);

	const stop = new AbortController();
	let away: AbortController | null = null;

	const leave = () => {
		if (!away) return;
		away.abort();
		away = null;
		if (entered === self) entered = null;
		layer.classList.remove('is-entered');
	};
	/** Esc: out, the block selected and the keys the editor's again. */
	const escape = () => {
		if (!away) return;
		leave();
		if (options.select) options.select();
		else enterButton.focus();
	};
	const enter = () => {
		if (away || !options.live()) return;
		entered?.leave();
		entered = self;
		away = new AbortController();
		const { signal } = away;
		layer.classList.add('is-entered');
		const elsewhere = (event: Event) => {
			if (event.target instanceof Node && !box.contains(event.target)) leave();
		};
		document.addEventListener('pointerdown', elsewhere, { capture: true, signal });
		document.addEventListener('focusin', elsewhere, { capture: true, signal });
		document.addEventListener('keydown', (event) => {
			if (event.key !== 'Escape' || event.isComposing) return;
			event.preventDefault();
			event.stopPropagation();
			escape();
		}, { capture: true, signal });
		const frame = options.stage();
		const inside = frame instanceof HTMLIFrameElement ? frame : frame?.querySelector('iframe');
		if (!inside) {
			enterButton.blur();
			return;
		}
		inside.focus();
		try {
			// A page of this site (an app's): its Esc, unless the page has a use for it.
			inside.contentWindow?.addEventListener('keydown', (event) => {
				if (event.key === 'Escape' && !event.defaultPrevented) escape();
			}, { signal });
		} catch {
			// Another site's page: it keeps its keys; a click elsewhere takes one out.
		}
	};
	const self = { leave };
	const { signal } = stop;
	box.addEventListener(STAGE_LEAVE, escape, { signal });
	enterButton.addEventListener('click', (event) => {
		event.stopPropagation();
		enter();
	}, { signal });
	enterButton.addEventListener('dblclick', (event) => event.stopPropagation(), { signal });
	if (options.select) {
		shield.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
		shield.addEventListener('click', () => options.select?.(), { signal });
	}
	if (options.doubleClick !== false) shield.addEventListener('dblclick', enter, { signal });

	const { size } = options;
	if (size) {
		const now = (): StageSize => ({ height: Math.round(options.stage()?.getBoundingClientRect().height ?? size.least), width: Math.round((box.getBoundingClientRect().width / (box.parentElement?.clientWidth || 1)) * 100) });
		const heightWithin = (value: number) => Math.round(Math.max(size.least, Math.min(size.most, value)));
		const widthWithin = (value: number): number | null => {
			const percent = Math.round(Math.max(LEAST_WIDTH, value));
			return percent >= 98 ? null : percent;
		};
		const handle = (side: 'bottom' | 'left' | 'right', label: string) => {
			const element = document.createElement('div');
			element.className = `block-stage-handle is-${side}`;
			element.title = side === 'bottom' ? t('拖动调高度，双击还原') : t('拖动调大小，双击还原');
			// Two are enough for the keys: the edge for the height, one corner for the width.
			if (side === 'left') element.setAttribute('aria-hidden', 'true');
			else {
				element.tabIndex = 0;
				element.setAttribute('role', 'separator');
				element.setAttribute('aria-orientation', side === 'bottom' ? 'horizontal' : 'vertical');
				element.setAttribute('aria-label', label);
			}
			const says = () => {
				if (side === 'left') return;
				const { height, width } = now();
				element.setAttribute('aria-valuemin', String(side === 'bottom' ? size.least : LEAST_WIDTH));
				element.setAttribute('aria-valuemax', String(side === 'bottom' ? size.most : 100));
				element.setAttribute('aria-valuenow', String(side === 'bottom' ? height : width));
			};
			element.addEventListener('focus', says, { signal });
			element.addEventListener('mousedown', (event) => {
				event.preventDefault();
				event.stopPropagation();
			}, { signal });
			element.addEventListener('pointerdown', (event) => {
				if (event.button !== 0) return;
				event.stopPropagation();
				const written = size.read();
				const start = now();
				const room = box.parentElement?.clientWidth || 1;
				const from = { x: event.clientX, y: event.clientY };
				const drag = new AbortController();
				let next: StageSize | null = null;
				// Held by the handle: the frame it is dragged over does not take the pointer.
				element.setPointerCapture(event.pointerId);
				const over = (keep: boolean) => {
					drag.abort();
					layer.classList.remove('is-sizing');
					if (!next) return;
					if (keep) size.write(next);
					else size.show(written);
				};
				element.addEventListener('pointermove', (move) => {
					const [dx, dy] = [move.clientX - from.x, move.clientY - from.y];
					if (!next && Math.hypot(dx, dy) < 3) return;
					layer.classList.add('is-sizing');
					// The block sits in the middle: its width changes on both sides.
					const wider = side === 'left' ? -2 * dx : 2 * dx;
					next = {
						height: heightWithin(start.height! + dy),
						width: side === 'bottom' ? written.width : widthWithin(start.width! + (wider / room) * 100),
					};
					size.show(next);
				}, { signal: drag.signal });
				element.addEventListener('pointerup', () => over(true), { signal: drag.signal });
				element.addEventListener('pointercancel', () => over(false), { signal: drag.signal });
				document.addEventListener('keydown', (key) => {
					if (key.key !== 'Escape') return;
					key.preventDefault();
					key.stopPropagation();
					over(false);
				}, { capture: true, signal: drag.signal });
			}, { signal });
			element.addEventListener('dblclick', (event) => {
				event.stopPropagation();
				const written = size.read();
				const next = { height: null, width: side === 'bottom' ? written.width : null };
				size.show(next);
				size.write(next);
			}, { signal });
			element.addEventListener('keydown', (event) => {
				const step = event.shiftKey ? 4 : 1;
				const written = size.read();
				let next: StageSize | null = null;
				if (side === 'bottom' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) next = { ...written, height: heightWithin(now().height! + (event.key === 'ArrowDown' ? 16 : -16) * step) };
				else if (side === 'right' && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) next = { ...written, width: widthWithin((written.width ?? 100) + (event.key === 'ArrowRight' ? 5 : -5) * step) };
				else if (event.key === 'Escape') options.select?.();
				else return;
				event.preventDefault();
				event.stopPropagation();
				if (!next) return;
				size.show(next);
				size.write(next);
				says();
			}, { signal });
			layer.append(element);
		};
		handle('left', '');
		handle('right', t('块的宽度'));
		handle('bottom', t('块的高度'));
	}

	let watched: HTMLElement | null = null;
	/** The layer over the stage, wherever the block has it now. */
	const place = () => {
		const stage = options.stage();
		if (stage !== watched) {
			if (watched) sized.unobserve(watched);
			watched = stage;
			if (stage) sized.observe(stage);
		}
		layer.hidden = !stage;
		if (!stage) return leave();
		const [outer, inner] = [box.getBoundingClientRect(), stage.getBoundingClientRect()];
		layer.style.top = `${Math.round(inner.top - outer.top - box.clientTop)}px`;
		layer.style.height = `${Math.round(inner.height)}px`;
		const live = options.live();
		shield.hidden = !live;
		if (!live) leave();
	};
	const sized = new ResizeObserver(place);
	sized.observe(box);
	// Drawn anew (a file of the article changed): another view in the same box.
	const drawn = new MutationObserver(() => {
		if (!layer.isConnected && box.isConnected) box.append(layer);
		place();
	});
	drawn.observe(box, { childList: true, attributes: true, attributeFilter: ['class'] });
	place();

	return {
		sync: place,
		leave,
		destroy() {
			leave();
			stop.abort();
			sized.disconnect();
			drawn.disconnect();
			layer.remove();
			box.classList.remove('has-block-stage');
		},
	};
}

/* ---- Blocks drawn from outside their node's view (a code block's preview): the editor they are in ---- */

const views = new WeakMap<Element, EditorView>();

/**
 * Knows the editor a block's picture is in (`blockAround`), and gives the keys a way to 点击操作: Tab on a selected
 * block goes to it. For a block's `milkdown`; made anew for each that takes it.
 */
export const stageViews = () =>
	$prose(
		() =>
			new Plugin({
				view(view) {
					views.set(view.dom, view);
					const tab = (event: KeyboardEvent) => {
						if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented || event.isComposing || event.target !== view.dom) return;
						const { selection } = view.state;
						if (!(selection instanceof NodeSelection)) return;
						const dom = view.nodeDOM(selection.from);
						const button = dom instanceof Element ? dom.querySelector<HTMLElement>('.block-stage:not([hidden]) .block-stage-shield:not([hidden]) .block-stage-enter') : null;
						if (!button) return;
						event.preventDefault();
						event.stopPropagation();
						button.focus();
					};
					view.dom.addEventListener('keydown', tab, { capture: true });
					return {
						destroy() {
							view.dom.removeEventListener('keydown', tab, { capture: true });
							views.delete(view.dom);
						},
					};
				},
			}),
	);

export type BlockAround = { view: EditorView; node: ProseNode; pos: number };

/** The code block whose picture `element` is in; null outside an editor (an AI's answer). */
export function blockAround(element: Element): BlockAround | null {
	const root = element.closest('.ProseMirror');
	const view = root ? views.get(root) : undefined;
	if (!view) return null;
	let found: BlockAround | null = null;
	view.state.doc.descendants((node, pos) => {
		if (found) return false;
		if (node.type.name !== 'code_block') return true;
		const dom = view.nodeDOM(pos);
		if (dom instanceof Element && dom.contains(element)) found = { view, node, pos };
		return false;
	});
	return found;
}

/** Selects the code block `element` is in. */
export function selectAround(element: Element): void {
	const at = blockAround(element);
	if (!at) return;
	at.view.dispatch(at.view.state.tr.setSelection(NodeSelection.create(at.view.state.doc, at.pos)).setMeta('addToHistory', false));
	at.view.focus();
}
