import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import { TextSelection } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';
import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

import { writeAtEnd } from './block-keys.ts';
import { BlockRangeSelection, blockRangeKey, selectableBlock } from './block-range.ts';
import { containerBlock, isContainerTitle } from './containers.ts';
import { foldArrowAt } from './heading-fold.ts';

/** What the selecting by dragging needs from the page round the editor. */
export type BlockRangeOptions = {
	/**
	 * The box that scrolls the editor (the page's, round the editor and what is over it): a press anywhere in it, out
	 * in the margin too, may begin a selection; it scrolls near its edges as blocks are selected, holds the box drawn,
	 * and has `pm-block-dragging` while a selection is being dragged out (blocks.css). Null: the editor's own parent
	 * takes the presses, nothing scrolls.
	 */
	scroller?: () => HTMLElement | null;
	/** Where a press is never the margin's nor a selection's (selectors): what the page puts in the scroller over the editor. */
	ignore?: readonly string[];
};

const IGNORED_TARGET = [
	'.milkdown-block-handle',
	'.milkdown-block-menu',
	'.milkdown-slash-menu',
	'.milkdown-toolbar',
	'.cm-editor',
	'.pm-inline-math',
	'.pm-math-capsule',
	'.pm-math-bar',
	'.chem-stage',
	// Formula blocks, and blocks of plugins that say so (chemistry), select themselves and open their source.
	'.pm-display-math',
	'[data-owns-pointer]',
	// The gap between columns is pressed to make one wider (columns-block.ts).
	'.columns-block.is-over-gap',
	'button',
	'a',
	'input',
	'textarea',
	'select',
];

/** How near the top or bottom of the editor a selecting drag scrolls it, and how fast at the edge (px a second). */
const EDGE_PX = 32;
const EDGE_SPEED = 720;

/**
 * A press in the margin; `end` when it was below the last block; `top`, where it was in the scrolled page. `text`: a
 * press among the blocks, a selection of text till it goes into another block (then blocks, as Notion has it).
 */
type Press = { x: number; y: number; top: number; anchor: number; moved: boolean; end: boolean; text?: boolean; fromText?: boolean };

/** Where a press among the blocks is not one that selects (a button, a field, a link, a menu). */
const NOT_SELECTING = [
	'.milkdown-block-handle',
	'.milkdown-block-menu',
	'.milkdown-slash-menu',
	'.milkdown-toolbar',
	'.pm-math-capsule',
	'.pm-math-bar',
	'.pm-source-popup',
	'[data-owns-pointer]',
	'.columns-block.is-over-gap',
	'button',
	'a',
	'input',
	'textarea',
	'select',
];

function contentBox(view: EditorView) {
	const rect = view.dom.getBoundingClientRect();
	const style = getComputedStyle(view.dom);
	return {
		top: rect.top,
		bottom: rect.bottom,
		contentLeft: rect.left + (parseFloat(style.paddingLeft) || 0),
		contentRight: rect.right - (parseFloat(style.paddingRight) || 0),
		contentTop: rect.top + (parseFloat(style.paddingTop) || 0),
		contentBottom: rect.bottom - (parseFloat(style.paddingBottom) || 0),
	};
}

/** An editor's options as the drag uses them: IGNORED_TARGET and NOT_SELECTING with the page's own (`ignore`) as selectors. */
type Setup = { ignored: string; notSelecting: string; scroller: () => HTMLElement | null };

function setupOf(options: BlockRangeOptions): Setup {
	const ignore = options.ignore ?? [];
	return {
		ignored: [...ignore, ...IGNORED_TARGET].join(', '),
		notSelecting: [...ignore, ...NOT_SELECTING].join(', '),
		scroller: options.scroller ?? (() => null),
	};
}

function ignoredTarget(setup: Setup, event: MouseEvent): boolean {
	return event.composedPath().some((node) => node instanceof Element && node.matches(setup.ignored));
}

/**
 * True when the pointer is in the margin round the blocks, not among them. A
 * press among the blocks (on text, or the blank beside a short line) is the
 * browser's: the caret goes there at once, a drag selects text (as SiYuan has
 * it; Esc then makes blocks of what is selected).
 */
function isBlockPointer(view: EditorView, event: MouseEvent, setup: Setup): boolean {
	if (event.button !== 0 || ignoredTarget(setup, event)) return false;
	const scroll = setup.scroller();
	const onEditor = event.composedPath().includes(view.dom);
	const onScroll = scroll ? event.composedPath().includes(scroll) : onEditor;
	if (!onScroll) return false;
	const box = contentBox(view);
	if (event.clientY < box.top || event.clientY > box.bottom) return false;
	if (event.clientX < box.contentLeft || event.clientX > box.contentRight) return true;
	return event.clientY < box.contentTop || event.clientY > box.contentBottom;
}

/** Whether the pointer is in the blank space below the last block (in the editor's scrolling area). */
function isBelowLastBlock(view: EditorView, event: MouseEvent, setup: Setup): boolean {
	if (event.button !== 0 || ignoredTarget(setup, event)) return false;
	const scroll = setup.scroller();
	if (!(scroll ? event.composedPath().includes(scroll) : event.composedPath().includes(view.dom))) return false;
	const last = lastShownBlock(view);
	return last !== null && event.clientY > last.getBoundingClientRect().bottom + 2;
}

/** The last of the article's blocks that is on the page (those after a section shown alone are hidden: heading-fold.ts). */
function lastShownBlock(view: EditorView): HTMLElement | null {
	const { doc } = view.state;
	let end = doc.content.size;
	for (let index = doc.childCount - 1; index >= 0; index--) {
		end -= doc.child(index).nodeSize;
		const dom = view.nodeDOM(end);
		if (dom instanceof HTMLElement && dom.getClientRects().length) return dom;
	}
	return null;
}

function pointerCoords(view: EditorView, clientX: number, clientY: number) {
	const box = contentBox(view);
	const x = Math.min(Math.max(clientX, box.contentLeft + 4), Math.max(box.contentLeft + 4, box.contentRight - 4));
	const y = Math.min(Math.max(clientY, box.contentTop + 2), Math.max(box.contentTop + 2, box.contentBottom - 2));
	return view.posAtCoords({ left: x, top: y });
}

function blockPosAt(view: EditorView, clientX: number, clientY: number): number | null {
	const doc = view.state.doc;
	if (!doc.lastChild) return null;
	const rect = view.dom.getBoundingClientRect();
	if (clientY <= rect.top) return selectableBlock(doc, 0)?.pos ?? 0;
	if (clientY >= rect.bottom) return selectableBlock(doc, doc.content.size)?.pos ?? doc.content.size - doc.lastChild.nodeSize;
	const coords = pointerCoords(view, clientX, clientY);
	if (!coords) return selectableBlock(doc, doc.content.size)?.pos ?? null;
	return selectableBlock(doc, coords.pos)?.pos ?? null;
}

/** Markdown's blocks that hold blocks one after another; and the article. */
const STACKS = new Set(['doc', 'blockquote', 'bullet_list', 'ordered_list']);

/** What holds blocks one after another, whose blocks a drag can select on their own (a column, a callout, a toggle: containers.ts). */
function holdsBlocks(node: ProseNode): boolean {
	return STACKS.has(node.type.name) || containerBlock(node.type.name)?.holds === 'stack';
}

/** What holds blocks side by side (columns: containers.ts): the block under the pointer in it is the one across from it. */
function sideBySide(node: ProseNode): boolean {
	return containerBlock(node.type.name)?.holds === 'side-by-side';
}

/**
 * The block on screen at (x, y), as deep in the blocks as it goes (into a callout, a toggle, a list, a column), as
 * Notion finds it: by where each block is drawn, not by the text there. So a picture, code, a formula, a widget is
 * found as any line is. Between two blocks, the nearer; above the first or below the last, that one.
 */
export function blockAtPoint(view: EditorView, x: number, y: number): number | null {
	let container: ProseNode = view.state.doc;
	let base = 0;
	let found: number | null = null;
	for (;;) {
		const across = sideBySide(container);
		let best: { pos: number; node: ProseNode; distance: number } | null = null;
		container.forEach((node, offset) => {
			const pos = base + offset;
			const dom = view.nodeDOM(pos);
			if (!(dom instanceof HTMLElement)) return;
			const box = dom.getBoundingClientRect();
			// Not drawn (in a toggle that is shut): not there to be found.
			if (!box.width && !box.height) return;
			const side = away(box.left, box.right, x);
			const down = away(box.top, box.bottom, y);
			// Across the page, the one the pointer is in line with; of columns one under another (a phone), the nearer.
			const distance = across ? side * 10_000 + down : down;
			if (!best || distance < best.distance) best = { pos, node, distance };
		});
		if (!best) return found;
		const chosen: { pos: number; node: ProseNode } = best;
		// Beside its title: the toggle whole.
		if (isContainerTitle(chosen.node)) return found;
		found = chosen.pos;
		if (!chosen.node.childCount || !(holdsBlocks(chosen.node) || sideBySide(chosen.node))) return found;
		container = chosen.node;
		base = chosen.pos + 1;
	}
}

/** How far `at` is outside `low`–`high`. */
const away = (low: number, high: number, at: number): number => (at < low ? low - at : at > high ? at - high : 0);

/** The blocks from the one at `a` to the one at `b`, at the deepest level that holds both (holdsBlocks). */
export function blocksBetween(doc: ProseNode, a: number, b: number): BlockRangeSelection | null {
	const $a = doc.resolve(a);
	const $b = doc.resolve(b);
	let depth = $a.sharedDepth(b);
	while (depth > 0 && !holdsBlocks($a.node(depth))) depth -= 1;
	const anchor = depth < $a.depth ? $a.before(depth + 1) : a;
	const head = depth < $b.depth ? $b.before(depth + 1) : b;
	return BlockRangeSelection.tryCreate(doc, anchor, head);
}

/** A block of lines of text (a paragraph, a heading, a list's item): what text is selected across. Not code. */
function holdsText(node: ProseNode | null): boolean {
	if (!node) return false;
	if (node.type.name === 'list_item') return Boolean(node.firstChild?.isTextblock);
	return node.isTextblock && !node.type.spec.code;
}

/**
 * While a drag begun among the blocks selects blocks: the browser goes on selecting text as the pointer moves (the press
 * was its own), and ProseMirror would take that as the selection; it is not taken, till the button is let go.
 */
let holdingBlocks = false;
/** A press selecting blocks is going on (begun in the margin, or in a block and gone into others). */
let selecting = false;

class BlockRangeDrag {
	readonly root: HTMLElement;
	readonly view: EditorView;
	private readonly setup: Setup;
	private press: Press | null = null;

	constructor(view: EditorView, setup: Setup) {
		this.view = view;
		this.setup = setup;
		this.root = setup.scroller() ?? view.dom.parentElement ?? view.dom;
		this.root.addEventListener('mousedown', this.onMouseDown, true);
	}

	destroy(): void {
		this.root.removeEventListener('mousedown', this.onMouseDown, true);
		this.stop();
	}

	private onMouseDown = (event: MouseEvent): void => {
		if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
		// A heading's fold arrow, out in the margin: the heading's (heading-fold.ts), not a box begun.
		if (foldArrowAt(this.view, event)) return;
		// In blocks selected: theirs to be dragged, or a click there (blockRangePlugin), not a selection begun.
		if (inSelectedBlocks(this.view, event)) return;
		const end = isBelowLastBlock(this.view, event, this.setup);
		if (!end && !isBlockPointer(this.view, event, this.setup)) {
			this.watchTextPress(event);
			return;
		}
		const anchor = blockPosAt(this.view, event.clientX, event.clientY);
		if (anchor == null) return;
		event.preventDefault();
		event.stopPropagation();
		const scroller = this.scroller();
		const top = scroller ? event.clientY - scroller.getBoundingClientRect().top + scroller.scrollTop : event.clientY;
		this.press = { x: event.clientX, y: event.clientY, top, anchor, moved: false, end };
		selecting = true;
		this.scroller()?.classList.add('pm-block-dragging');
		this.scroller()?.addEventListener('scroll', this.onScroll);
		document.addEventListener('mousemove', this.onMouseMove, true);
		document.addEventListener('mouseup', this.onMouseUp, true);
		document.addEventListener('selectstart', this.onSelectStart, true);
		this.view.focus();
	};

	/**
	 * A press among the blocks: the browser's (text selected, the caret put), till the pointer goes into a block that is
	 * not lines of text (code, a picture, a formula), or from one into another. The blocks from the one pressed in to
	 * that one are then selected, whole, as Notion has them. The browser is let go on with the press; it is not let
	 * select further.
	 */
	private watchTextPress(event: MouseEvent): void {
		if (event.button !== 0 || event.composedPath().some((node) => node instanceof Element && node.matches(this.setup.notSelecting))) return;
		if (!event.composedPath().includes(this.view.dom)) return;
		const anchor = blockAtPoint(this.view, event.clientX, event.clientY);
		if (anchor == null) return;
		const scroller = this.scroller();
		const top = scroller ? event.clientY - scroller.getBoundingClientRect().top + scroller.scrollTop : event.clientY;
		this.press = { x: event.clientX, y: event.clientY, top, anchor, moved: false, end: false, text: true };
		selecting = true;
		this.scroller()?.addEventListener('scroll', this.onScroll);
		document.addEventListener('mousemove', this.onMouseMove, true);
		document.addEventListener('mouseup', this.onMouseUp, true);
	}

	private onMouseMove = (event: MouseEvent): void => {
		const press = this.press;
		if (!press) return;
		if (press.text) {
			if (!event.buttons) {
				this.stop();
				return;
			}
			const at = blockAtPoint(this.view, event.clientX, event.clientY);
			if (at === null || at === press.anchor) return;
			// From a line to another, text still (the end of one paragraph and the start of the next, as SiYuan has it).
			if (holdsText(this.view.state.doc.nodeAt(at)) && holdsText(this.view.state.doc.nodeAt(press.anchor))) return;
			// Into a block that is not lines of text (code, a picture, a formula, a table), or from one: blocks from now on.
			press.text = false;
			press.fromText = true;
			press.moved = true;
			holdingBlocks = true;
			this.scroller()?.classList.add('pm-block-dragging');
			document.addEventListener('selectstart', this.onSelectStart, true);
			getSelection()?.removeAllRanges();
			this.view.focus();
			this.pointer = { x: event.clientX, y: event.clientY };
			this.extendTo(event.clientX, event.clientY);
			this.scrollNearEdge();
			return;
		}
		if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) return;
		press.moved = true;
		event.preventDefault();
		this.pointer = { x: event.clientX, y: event.clientY };
		this.extendTo(event.clientX, event.clientY);
		this.drawMarquee();
		this.scrollNearEdge();
	};

	/** The box being dragged out, as Notion draws it: from the press to the pointer, in the page as it scrolls. */
	private marquee: HTMLElement | null = null;

	/** Drawn for a drag begun in the margin (one begun in a block, as Notion has it, draws none). */
	private drawMarquee(): void {
		const press = this.press;
		const pointer = this.pointer;
		const scroller = this.scroller();
		if (!press?.moved || press.fromText || !pointer || !scroller) return;
		const box = scroller.getBoundingClientRect();
		const top = pointer.y - box.top + scroller.scrollTop;
		const left = Math.min(press.x, pointer.x) - box.left + scroller.scrollLeft;
		if (!this.marquee) {
			this.marquee = document.createElement('div');
			this.marquee.className = 'pm-block-marquee';
			scroller.append(this.marquee);
		}
		Object.assign(this.marquee.style, {
			left: `${left}px`,
			top: `${Math.min(press.top, top)}px`,
			width: `${Math.abs(pointer.x - press.x)}px`,
			height: `${Math.abs(top - press.top)}px`,
		});
	}

	/** Where the pointer was last seen while blocks are being selected. */
	private pointer: { x: number; y: number } | null = null;
	private frame = 0;

	/**
	 * The selection taken to the block at (x, y), as deep in the blocks as
	 * both ends are (as SiYuan has it): both in one column, callout, toggle,
	 * quote or list, the blocks in it; otherwise the blocks holding them
	 * (from one column into the next, the columns whole).
	 */
	private extendTo(x: number, y: number): void {
		const press = this.press;
		if (!press) return;
		// The press where it is in the page now (it may have scrolled since), inside the blocks' column.
		const scroller = this.scroller();
		const pressY = scroller ? press.top - scroller.scrollTop + scroller.getBoundingClientRect().top : press.y;
		const box = contentBox(this.view);
		const inside = (at: number) => Math.min(Math.max(at, box.contentLeft + 1), box.contentRight - 1);
		const anchor = blockAtPoint(this.view, inside(press.x), pressY);
		const head = blockAtPoint(this.view, inside(x), y);
		const next = anchor == null || head == null ? null : blocksBetween(this.view.state.doc, anchor, head);
		if (!next || this.view.state.selection.eq(next)) return;
		this.view.dispatch(this.view.state.tr.setSelection(next));
	}

	/** The box that scrolls the editor (BlockRangeOptions.scroller). */
	private scroller(): HTMLElement | null {
		return this.setup.scroller();
	}

	/**
	 * Near the top or bottom of the editor, it scrolls for as long as the
	 * pointer is held there (as SiYuan has it), faster nearer the edge, the
	 * selection going on with it; not a step at each move of the pointer.
	 */
	private scrollNearEdge(): void {
		if (this.frame) return;
		let last = 0;
		const step = (time: number) => {
			this.frame = 0;
			const scroller = this.scroller();
			const pointer = this.pointer;
			if (!this.press?.moved || !pointer || !scroller) return;
			const box = scroller.getBoundingClientRect();
			const depth = pointer.y < box.top + EDGE_PX ? pointer.y - (box.top + EDGE_PX) : pointer.y > box.bottom - EDGE_PX ? pointer.y - (box.bottom - EDGE_PX) : 0;
			if (!depth) return;
			const elapsed = last ? Math.min(50, time - last) : 16;
			last = time;
			const speed = Math.max(-1, Math.min(1, depth / EDGE_PX)) * EDGE_SPEED;
			scroller.scrollTop += (speed * elapsed) / 1000;
			this.frame = requestAnimationFrame(step);
		};
		this.frame = requestAnimationFrame(step);
	}

	/** The editor scrolled under the pointer (by the wheel, or near the edge): the selection follows to the block now there. */
	private onScroll = (): void => {
		if (!this.press?.moved || !this.pointer) return;
		this.extendTo(this.pointer.x, this.pointer.y);
		this.drawMarquee();
	};

	private onMouseUp = (event: MouseEvent): void => {
		const press = this.press;
		this.stop();
		if (press?.text) return;
		// Begun among the blocks, the press is the browser's and ProseMirror's too: they read the selection back once it
		// is over; the blocks are selected again after.
		if (press?.fromText) {
			// After ProseMirror has read the browser's selection back (which is let go of then): the blocks still.
			setTimeout(() => {
				holdingBlocks = false;
				getSelection()?.removeAllRanges();
				this.view.focus();
			});
		}

		if (!press || press.moved) {
			this.view.focus();
			return;
		}
		// A click below the last block: writing goes on in an empty paragraph at the end.
		if (press.end) {
			writeAtEnd(this.view.state, (tr) => this.view.dispatch(tr));
			this.view.focus();
			return;
		}
		const coords = pointerCoords(this.view, event.clientX, event.clientY);
		if (coords) {
			const box = contentBox(this.view);
			const bias = event.clientX < box.contentLeft ? -1 : 1;
			const selection = TextSelection.near(this.view.state.doc.resolve(coords.pos), bias);
			this.view.dispatch(this.view.state.tr.setSelection(selection));
		}
		this.view.focus();
	};

	private onSelectStart = (event: Event): void => {
		if (this.press) event.preventDefault();
	};

	private stop(): void {
		if (!this.press?.fromText) holdingBlocks = false;
		if (selecting) {
			selecting = false;
			// The blocks selected drawn draggable now (their decorations read again).
			if (this.view.state.selection instanceof BlockRangeSelection) this.view.dispatch(this.view.state.tr.setMeta('addToHistory', false));
		}
		this.marquee?.remove();
		this.marquee = null;
		this.press = null;
		this.pointer = null;
		cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.scroller()?.removeEventListener('scroll', this.onScroll);
		this.scroller()?.classList.remove('pm-block-dragging');
		document.removeEventListener('mousemove', this.onMouseMove, true);
		document.removeEventListener('mouseup', this.onMouseUp, true);
		document.removeEventListener('selectstart', this.onSelectStart, true);
	}
}

let anchor: HTMLElement | null = null;

/** Whether a press is on blocks selected (a BlockRangeSelection's), where they are drawn. */
function inSelectedBlocks(view: EditorView, event: MouseEvent): boolean {
	const { selection } = view.state;
	if (!(selection instanceof BlockRangeSelection) || !(event.target instanceof Element)) return false;
	const block = event.target.closest('.pm-block-range');
	return Boolean(block && view.dom.contains(block));
}

/** A press on blocks selected, till it is a drag (they all go) or let go of (a click: the caret there). */
let pressedIn = false;
/** When the pointer was last pressed in the editor, and a key that moves the browser's caret last pressed. */
let pressedAt = 0;
let movedAt = 0;
const MOVING_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/** Safari's WebKit (the Mac app's) drags nothing in what can be typed in: the block pressed is not, till the press ends (as the editor does for a node it drags). */
const webkit = typeof navigator !== 'undefined' && /AppleWebKit/u.test(navigator.userAgent) && !/Chrome|Chromium/u.test(navigator.userAgent);
let uneditable: HTMLElement | null = null;
function editableAgain(): void {
	uneditable?.removeAttribute('contenteditable');
	uneditable = null;
}

/** What is dragged, as it looks: the blocks selected, one under another (at most a few), faint. */
function dragGhost(view: EditorView): HTMLElement | null {
	const blocks = [...view.dom.querySelectorAll<HTMLElement>('.pm-block-range')].slice(0, 8);
	if (!blocks.length) return null;
	const ghost = document.createElement('div');
	ghost.className = 'pm-drag-ghost ProseMirror';
	Object.assign(ghost.style, { position: 'fixed', top: '-10000px', left: '0', width: `${view.dom.clientWidth}px`, opacity: '0.6', pointerEvents: 'none' });
	for (const block of blocks) {
		const copy = block.cloneNode(true) as HTMLElement;
		copy.classList.remove('pm-block-range');
		ghost.append(copy);
	}
	view.dom.parentElement?.append(ghost);
	return ghost;
}

/** A point on the page for a menu to open at: where the pointer is. */
export function pointerAnchor(x: number, y: number): HTMLElement {
	anchor ??= Object.assign(document.createElement('div'), { className: 'pm-pointer-anchor' });
	Object.assign(anchor.style, { position: 'fixed', left: `${x}px`, top: `${y}px`, width: '0', height: '0', pointerEvents: 'none' });
	if (!anchor.isConnected) document.body.append(anchor);
	return anchor;
}

function blockDecorations(state: EditorView['state']): DecorationSet | null {
	const selection = state.selection;
	if (!(selection instanceof BlockRangeSelection)) return null;
	const decorations: Decoration[] = [];
	state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
		if (!node.isBlock || pos < selection.from || pos + node.nodeSize > selection.to) return;
		if (node.type.name === 'bullet_list' || node.type.name === 'ordered_list') return;
		// Draggable, all together, from any of them (as Notion's: the editor drags what is selected; blockRangePlugin);
		// not while a press is still selecting them (it would become a drag of them).
		decorations.push(Decoration.node(pos, pos + node.nodeSize, selecting ? { class: 'pm-block-range' } : { class: 'pm-block-range', draggable: 'true' }));
		return false;
	});
	return DecorationSet.create(state.doc, decorations);
}

/**
 * Dragging from the margin selects blocks instead of glyphs; so does a drag among them that goes from one block into
 * another (as Notion has it); blocks selected are dragged together, and their menu opens on a right click.
 */
/**
 * ⌘C or ⌘X that the browser sent past the editor (to the page) while it has the focus and blocks selected: the editor's
 * copy all the same. ProseMirror's caret before a block drawn by its own view (a chart, a code block, a calculation)
 * is not one the browser can hold, and the copy went to the page: it copied nothing (before, the page's first line).
 */
function copyPastEditor(view: EditorView, event: ClipboardEvent): void {
	const data = event.clipboardData;
	const { selection } = view.state;
	if (event.defaultPrevented || !data || !(selection instanceof BlockRangeSelection) || !view.hasFocus()) return;
	if (event.target instanceof Node && view.dom.contains(event.target)) return;
	const { dom, text } = view.serializeForClipboard(selection.content());
	data.clearData();
	data.setData('text/html', dom.innerHTML);
	data.setData('text/plain', text);
	event.preventDefault();
	if (event.type === 'cut' && view.editable) view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
}

export const blockRangePlugin = (options: BlockRangeOptions = {}) => blockRangeProse(setupOf(options));

const blockRangeProse = (setup: Setup) => $prose(
	(ctx) =>
		new Plugin({
			filterTransaction: (tr) => !(holdingBlocks && tr.selectionSet && !tr.docChanged && !(tr.selection instanceof BlockRangeSelection)),
			props: {
				decorations: blockDecorations,
				// Blocks selected, and the browser's selection read back with nothing to have moved it (no press, no arrow): the
				// blocks kept. A block drawn by its own view (a chart, a code block, a calculation) holds no caret, and the
				// browser's is wherever focus left it (the page's first line, the menu closed with Esc): read, it let go of the
				// blocks, and ⌘C copied that first line instead.
				// Only for the browser's selection read back: a drop or a paste asks this too, for the document it changed,
				// where the blocks selected before are not (the selection would not fit it: the drop threw, nothing dropped).
				createSelectionBetween(view, $anchor) {
					const { selection } = view.state;
					if (!(selection instanceof BlockRangeSelection) || $anchor.doc !== view.state.doc) return null;
					const now = Date.now();
					return now - pressedAt > 600 && now - movedAt > 600 ? selection : null;
				},
				// While blocks are selected, the browser's own selection of their text is not shown (the CSS).
				attributes: (state): Record<string, string> => (state.selection instanceof BlockRangeSelection ? { class: 'pm-has-block-range' } : {}),
				handleKeyDown(view, event) {
					return blockRangeKey(view.state, event, (tr) => view.dispatch(tr));
				},
				handleTextInput(view, _from, _to, text) {
					return blockRangeKey(view.state, { key: text, text }, (tr) => view.dispatch(tr));
				},
				handleDOMEvents: {
					// A right click on blocks selected: their menu, where the pointer is
					// (as SiYuan has it), not the browser's.
					contextmenu(view, event) {
						const { selection } = view.state;
						if (!(selection instanceof BlockRangeSelection) || ignoredTarget(setup, event)) return false;
						const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
						if (!at || at.pos < selection.from || at.pos > selection.to) return false;
						event.preventDefault();
						ctx.get(blockMenuAPI.key).toggle(selection.from, pointerAnchor(event.clientX, event.clientY));
						return true;
					},
					// A press among blocks that are selected: the blocks are let go of
					// before the browser acts on the press, so that one press puts the
					// caret there (or, ⇧ held, takes the selection to that block). As
					// SiYuan has it: the browser never sees a press inside what is
					// selected, which it would wait to the button's release to act on,
					// or drag.
					mousedown(view, event) {
						const { selection } = view.state;
						pressedIn = false;
						pressedAt = Date.now();
						editableAgain();
						if (!(selection instanceof BlockRangeSelection)) return false;
						if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return false;
						// On them (a link in them too): kept, to be dragged (as Notion's); a click there puts the caret
						// once it is let go of (dragend or mouseup below).
						if (!event.shiftKey && inSelectedBlocks(view, event)) {
							pressedIn = true;
							if (webkit) {
								uneditable = (event.target as Element).closest<HTMLElement>('.pm-block-range');
								uneditable?.setAttribute('contenteditable', 'false');
								// Let go of (a click): typed in again at once, before the caret is put there.
								document.addEventListener('mouseup', editableAgain, { once: true, capture: true });
							}
							return false;
						}
						if (ignoredTarget(setup, event)) return false;
						if (event.shiftKey) {
							const head = blockPosAt(view, event.clientX, event.clientY);
							const next = head == null ? null : BlockRangeSelection.tryCreate(view.state.doc, selection.anchor, head);
							if (!next) return false;
							event.preventDefault();
							view.dispatch(view.state.tr.setSelection(next));
							return true;
						}
						const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
						if (!at) return false;
						view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
						return false;
					},
					// Dragged from one of them: all of them go (the editor's drag takes what is selected), seen as they are.
					dragstart(view, event) {
						if (!pressedIn || !(view.state.selection instanceof BlockRangeSelection)) return false;
						pressedIn = false;
						setTimeout(editableAgain, 20);
						const ghost = dragGhost(view);
						if (ghost && event.dataTransfer) {
							event.dataTransfer.setDragImage(ghost, 12, 12);
							requestAnimationFrame(() => ghost.remove());
						}
						return false;
					},
					// Let go of without dragging: a click, the caret where it was.
					mouseup(view, event) {
						const press = pressedIn;
						pressedIn = false;
						editableAgain();
						if (!press || !(view.state.selection instanceof BlockRangeSelection)) return false;
						const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
						if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
						return false;
					},
					// A key right after a click is for where the click put the caret:
					// the browser tells of that caret a moment later (selectionchange),
					// so what it has is read first.
					keydown(view, event) {
						if (MOVING_KEYS.has(event.key)) movedAt = Date.now();
						if (!view.composing) (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
						return false;
					},
					compositionstart(view) {
						if (!(view.state.selection instanceof BlockRangeSelection)) return false;
						blockRangeKey(view.state, { key: 'Enter' }, (tr) => view.dispatch(tr));
						return false;
					},
				},
			},
			view(editorView) {
				const drag = new BlockRangeDrag(editorView, setup);
				const root = editorView.dom.ownerDocument;
				const copy = (event: ClipboardEvent) => copyPastEditor(editorView, event);
				// Capturing: ahead of what else on the page reads what the editor copied (paste-files.ts), on the way down.
				root.addEventListener('copy', copy, true);
				root.addEventListener('cut', copy, true);
				return {
					destroy: () => {
						drag.destroy();
						root.removeEventListener('copy', copy, true);
						root.removeEventListener('cut', copy, true);
					},
				};
			},
		}),
);
