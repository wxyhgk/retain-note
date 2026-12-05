import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { LONG_PRESS_MS, movedTooFar } from '../common/touch-gestures';

/**
 * A block's handle with a finger (an iPad, a phone): no hover and no drag of the browser's own there, so the handle
 * (Crepe's `.milkdown-block-handle`, beside the block last tapped: the one the caret is in) is
 * - tapped: the block's menu, as a click (the handle's own, untouched here);
 * - pressed and held (LONG_PRESS_MS), then moved: the block dragged, as with the mouse. Everything that takes a drag of
 *   blocks with the mouse takes this one as it is: the line of where it goes and the drop in the editor (ProseMirror's),
 *   a page block of the page and a page in the tree (移到…, move-blocks.ts, pages/tree/PageTree.tsx), the scrolling
 *   near the edges (the block plugin's). It is given them as the mouse's drag is, as drag events (`dragstart` on the
 *   handle, `dragenter`/`dragover`/`dragleave` where the finger is, `drop`, `dragend`), made here from the finger's
 *   pointer events (as the polyfills for drag and drop on touch screens do), with a copy of the blocks under the finger.
 *   The browser's own drag (iPadOS and Chrome on Android start one on a long press of a draggable element) is kept off.
 *
 * From Ramet: packages/web/src/editor/block-touch.ts (the long press, given up when the finger moves first:
 * common/touch-gestures.ts; the listeners on the window, in its capture, not the pointer captured; the copy of the block
 * under the finger, moved by its transform; no menu after a drag). Ramet moves the block itself; here the mouse's
 * own drop does.
 */

/** How often a drag held still is told it is still over where it is (as the browser's own: the scrolling near the edges goes on). */
const STILL_MS = 60;

/** Whether this is a touch screen with no pointer that hovers (an iPad, a phone): as the page's CSS asks it (touch.css). */
export function isTouchScreen(): boolean {
	return typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** Whether a pointer is a finger or a pencil, not a mouse or a trackpad (an iPad can have both). */
export function isTouchPointer(event: PointerEvent): boolean {
	return event.pointerType === 'touch' || event.pointerType === 'pen';
}

/** Whether this browser can make drag events of its own (DragEvent and DataTransfer constructed: Chromium, Safari 14.1, Firefox). */
function canMakeDrags(): boolean {
	try {
		return typeof DragEvent === 'function' && new DragEvent('dragover', { dataTransfer: new DataTransfer() }).dataTransfer !== null;
	} catch {
		return false;
	}
}

type Point = { x: number; y: number };

/** A drag made from a finger: the drag events, sent where the finger is. */
class FingerDrag {
	readonly data = new DataTransfer();
	/** What the finger is over, and whether it took the drag there (its dragover was prevented). */
	#over: Element | null = null;
	#taken = false;
	#at: Point;
	#still = 0;

	constructor(
		readonly source: HTMLElement,
		at: Point,
	) {
		this.#at = at;
	}

	#send(type: string, target: EventTarget, at: Point, related: Element | null = null): boolean {
		const event = new DragEvent(type, {
			bubbles: true,
			cancelable: type !== 'dragleave' && type !== 'dragend',
			composed: true,
			clientX: at.x,
			clientY: at.y,
			screenX: at.x + window.screenX,
			screenY: at.y + window.screenY,
			dataTransfer: this.data,
			relatedTarget: related,
		});
		return target.dispatchEvent(event);
	}

	/** Begun: false when nothing took it (no blocks to drag there). */
	start(): boolean {
		this.data.effectAllowed = 'copyMove';
		const went = this.#send('dragstart', this.source, this.#at);
		if (!went) return false;
		this.move(this.#at);
		this.#still = window.setInterval(() => this.#overAt(this.#at), STILL_MS);
		return true;
	}

	/** The finger moved to `at`: entered and left as it goes, then over what it is over. */
	move(at: Point): void {
		this.#at = at;
		this.#overAt(at);
	}

	#overAt(at: Point): void {
		const target = document.elementFromPoint(at.x, at.y);
		if (target !== this.#over) {
			const before = this.#over;
			if (target) this.#send('dragenter', target, at, before);
			if (before?.isConnected) this.#send('dragleave', before, at, target);
			this.#over = target;
		}
		if (!target) {
			this.#taken = false;
			return;
		}
		this.data.dropEffect = 'none';
		this.#taken = !this.#send('dragover', target, at);
	}

	/** Let go: dropped where it is when that took it, then over. */
	end(drop: boolean): void {
		window.clearInterval(this.#still);
		const target = this.#over;
		if (drop && target?.isConnected && this.#taken) {
			if (this.data.dropEffect === 'none') this.data.dropEffect = 'move';
			this.#send('drop', target, this.#at);
		} else if (target?.isConnected) this.#send('dragleave', target, this.#at);
		this.#over = null;
		this.#send('dragend', this.source.isConnected ? this.source : document, this.#at);
	}
}

/** A copy of the blocks being dragged, under the finger: drawn as the editor draws them. */
function ghostOf(view: EditorView): HTMLElement | null {
	const { from, to } = view.state.selection;
	const blocks: HTMLElement[] = [];
	view.state.doc.nodesBetween(from, to, (node, pos) => {
		if (pos < from || pos + node.nodeSize > to) return true;
		const dom = view.nodeDOM(pos);
		if (dom instanceof HTMLElement) blocks.push(dom);
		return false;
	});
	if (!blocks.length) return null;
	const ghost = document.createElement('div');
	ghost.className = 'touch-drag-ghost';
	// In the editor's classes: its blocks are drawn by rules under them (`.milkdown .ProseMirror p`).
	const milkdown = document.createElement('div');
	milkdown.className = 'milkdown';
	const prose = document.createElement('div');
	prose.className = 'ProseMirror';
	for (const block of blocks) {
		const copy = block.cloneNode(true) as HTMLElement;
		copy.querySelectorAll('iframe').forEach((frame) => frame.remove());
		prose.append(copy);
	}
	milkdown.append(prose);
	ghost.append(milkdown);
	const { font, color } = getComputedStyle(view.dom);
	Object.assign(ghost.style, { width: `${Math.min(blocks[0]!.getBoundingClientRect().width, window.innerWidth - 24)}px`, font, color });
	document.body.append(ghost);
	return ghost;
}

/** The handles of this editor (its own, not a side article's): pressed with a finger, the blocks dragged. */
function fingerDrags(view: EditorView): { destroy(): void } {
	const makes = canMakeDrags();
	/** A press on a handle, not yet a drag. */
	let press: { handle: HTMLElement; pointer: number; at: Point; timer: number } | null = null;
	/** The drag, once the press became one. */
	let drag: { drag: FingerDrag; ghost: HTMLElement | null; offset: Point; pointer: number; focused: boolean } | null = null;
	/** The click that follows a drag let go on the handle: not the menu. */
	let swallowClick = false;

	const handleAt = (target: EventTarget | null): HTMLElement | null => {
		const handle = target instanceof Element ? target.closest<HTMLElement>('.milkdown-block-handle') : null;
		return handle && view.dom.parentElement?.contains(handle) ? handle : null;
	};
	/** The grip of the handle (⋮⋮, its last item), not its ＋. */
	const onGrip = (target: EventTarget | null, handle: HTMLElement) => {
		const item = target instanceof Element ? target.closest('.operation-item') : null;
		return Boolean(item && item === handle.querySelector('.operation-item:last-child'));
	};

	const giveUp = () => {
		if (press) window.clearTimeout(press.timer);
		press = null;
	};

	const begin = () => {
		const held = press;
		press = null;
		if (!held || view.isDestroyed || !view.editable) return;
		const focused = view.hasFocus();
		const finger = new FingerDrag(held.handle, held.at);
		if (!finger.start()) return;
		// The handle had no block (hidden meanwhile): nothing to drag.
		if (!view.dragging) {
			finger.end(false);
			return;
		}
		navigator.vibrate?.(10);
		const ghost = ghostOf(view);
		const box = ghost?.getBoundingClientRect();
		// Above the finger, not under it: the finger hides what is under it, and the line of where the blocks go is there.
		drag = { drag: finger, ghost, offset: { x: Math.min(32, (box?.width ?? 0) / 2), y: (box?.height ?? 0) + 20 }, pointer: held.pointer, focused };
		place(held.at);
		document.documentElement.classList.add('is-finger-dragging');
	};

	const place = (at: Point) => {
		if (!drag?.ghost) return;
		// Below the finger when there is no room above it.
		const top = at.y - drag.offset.y < 4 ? at.y + 28 : at.y - drag.offset.y;
		drag.ghost.style.transform = `translate3d(${at.x - drag.offset.x}px, ${top}px, 0)`;
	};

	/**
	 * The drag over: dropped or not. Dropped a moment later, not while the finger is let go: the editor takes the focus
	 * at a drop, and iOS brings its keyboard out only for a focus while a touch is being handled. Not wanted for a move.
	 */
	const finish = (drop: boolean) => {
		const held = drag;
		drag = null;
		if (!held) return;
		held.ghost?.remove();
		document.documentElement.classList.remove('is-finger-dragging');
		const end = () => {
			held.drag.end(drop);
			// The editor had no focus (no keyboard out): none after the move either (Chrome on Android would bring it out).
			if (!held.focused && view.hasFocus() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
		};
		if (drop) window.setTimeout(end, 0);
		else end();
	};

	const onDown = (event: PointerEvent) => {
		if (!isTouchPointer(event)) {
			// A mouse on an iPad: the browser's own drag, as on a Mac.
			const handle = handleAt(event.target);
			if (handle) handle.draggable = true;
			return;
		}
		if (press || drag) return;
		const handle = handleAt(event.target);
		if (!handle || !onGrip(event.target, handle) || !view.editable) return;
		// No drag events to be made here (an old browser): the browser's own long press, if it has one.
		if (!makes) return;
		// Not the browser's drag on a long press (iPadOS, Chrome on Android): this one.
		handle.draggable = false;
		// No mouse events made of the touch: the editor keeps the focus (the keyboard stays as it was), no text selected.
		event.preventDefault();
		const at = { x: event.clientX, y: event.clientY };
		press = { handle, pointer: event.pointerId, at, timer: window.setTimeout(begin, LONG_PRESS_MS) };
	};

	const onMove = (event: PointerEvent) => {
		if (drag) {
			if (event.pointerId !== drag.pointer) return;
			event.preventDefault();
			const at = { x: event.clientX, y: event.clientY };
			place(at);
			drag.drag.move(at);
			return;
		}
		if (press && event.pointerId === press.pointer && movedTooFar(press.at, { x: event.clientX, y: event.clientY })) giveUp();
	};

	const onUp = (event: PointerEvent) => {
		if (press && event.pointerId === press.pointer) {
			// A tap: the handle's own (its menu).
			giveUp();
			return;
		}
		if (!drag || event.pointerId !== drag.pointer) return;
		// Not to the handle: a press let go where it was would open the menu.
		event.stopPropagation();
		swallowClick = true;
		window.setTimeout(() => (swallowClick = false), 400);
		finish(true);
	};

	const onCancel = (event: PointerEvent) => {
		if (press && event.pointerId === press.pointer) giveUp();
		if (drag && event.pointerId === drag.pointer) finish(false);
	};

	const onClick = (event: MouseEvent) => {
		if (!swallowClick) return;
		swallowClick = false;
		event.stopPropagation();
		event.preventDefault();
	};

	// Held on the handle: not the system's menu (Chrome on Android) nor the handle's own (its right click), and no
	// drag of the browser's own if one began all the same.
	const onContextMenu = (event: Event) => {
		if (!press && !drag) return;
		event.preventDefault();
		event.stopPropagation();
	};
	const onDragStart = (event: DragEvent) => {
		if (event.isTrusted && (press || drag)) {
			event.preventDefault();
			event.stopPropagation();
		}
	};

	window.addEventListener('pointerdown', onDown, true);
	window.addEventListener('pointermove', onMove, true);
	window.addEventListener('pointerup', onUp, true);
	window.addEventListener('pointercancel', onCancel, true);
	window.addEventListener('click', onClick, true);
	window.addEventListener('contextmenu', onContextMenu, true);
	window.addEventListener('dragstart', onDragStart, true);
	return {
		destroy() {
			giveUp();
			finish(false);
			window.removeEventListener('pointerdown', onDown, true);
			window.removeEventListener('pointermove', onMove, true);
			window.removeEventListener('pointerup', onUp, true);
			window.removeEventListener('pointercancel', onCancel, true);
			window.removeEventListener('click', onClick, true);
			window.removeEventListener('contextmenu', onContextMenu, true);
			window.removeEventListener('dragstart', onDragStart, true);
		},
	};
}

/**
 * A table tapped with a finger: its row's and column's grips (Crepe's, put where the pointer moves over a cell) at the
 * cell tapped. A tap moves no pointer, so the move is told to the table as the mouse's would be.
 */
function tableTaps(view: EditorView): { destroy(): void } {
	const onUp = (event: PointerEvent) => {
		if (!isTouchPointer(event) || !(event.target instanceof Element)) return;
		const cell = event.target.closest('td, th');
		if (!cell || !cell.closest('.milkdown-table-block')) return;
		cell.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: true }));
	};
	view.dom.addEventListener('pointerup', onUp);
	return { destroy: () => view.dom.removeEventListener('pointerup', onUp) };
}

/** The editor's handles (and a table's grips) taken by a finger (see above). */
export const touchHandlePlugins = $prose(
	() =>
		new Plugin({
			key: new PluginKey('retainnote-touch-handles'),
			view: (view) => {
				const drags = fingerDrags(view);
				const tables = tableTaps(view);
				return {
					destroy() {
						drags.destroy();
						tables.destroy();
					},
				};
			},
		}),
);
