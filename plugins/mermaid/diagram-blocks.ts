import { EditorView as CodeMirror } from '@codemirror/view';
import { Plugin, TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { blockAround, selectAround, stageViews } from '@blog/editor-kit/blocks/block-stage.ts';
import { undoBoundary } from '@blog/editor-kit/undo-boundary.ts';
import { t } from '@blog/i18n/index.mjs';

import { createDiagram, type Diagram } from './diagram.ts';
import { MERMAID_LANGUAGE, MERMAID_STARTER, diagramView, withDiagramView, type DiagramView } from './mermaid.mjs';

/**
 * ```mermaid blocks in the editor (the RetainNote's, and a shared page's): code blocks previewed as their diagram,
 * which three buttons in the block's bar show by itself, with its code, or not at all. What is chosen is kept in the
 * fence (mermaid.mjs); on a page that cannot be written, for whoever looks at it, until it is left.
 *
 * One being written is not hidden from its author: a block just put in, turned into a diagram, or whose code cannot
 * be drawn shows its code beside the diagram, though its fence does not say so, until a view is chosen.
 *
 * The block's preview goes through a sanitizer and is made anew at every key: it is a placeholder with the code, and
 * the block's own diagram, kept with its last picture, is put in its place before anything is painted.
 */

// @blog/icons: objects.image, actions.columns2, objects.codeXml (tools/icon-copies.mjs).
const PICTURE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M2 3.75L22 3.75L22 20.25L2 20.25zM5.5 7L8.75 7L8.75 10.25L5.5 10.25zM5 17.5L9.25 12.25L11.6 14.9L15 9.5L19.25 17.5z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';
const BOTH_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M2 3.75L11 3.75L11 20.25L2 20.25zM13 3.75L22 3.75L22 20.25L13 20.25z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';
const CODE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M7.5 6.5 2.25 12l5.25 5.5M16.5 6.5l5.25 5.5-5.25 5.5M13.75 4l-3.5 16"/></svg>';

const BLOCK = '.milkdown-code-block';
const PLACE = 'figure.note-mermaid[data-code]';

/** The preview of a ```mermaid block: a placeholder with its code, for observeDiagrams; null for the others, and while there is nothing to draw. */
export function diagramPreview(language: string, content: string, meta: string): HTMLElement | null {
	if (language.toLowerCase() !== MERMAID_LANGUAGE || !content.trim()) return null;
	const place = document.createElement('figure');
	place.className = 'note-mermaid';
	// Encoded: a sanitizer drops an attribute with `-->` in it. (A lone half of a character cannot be.)
	place.dataset.code = encodeURIComponent(content.replace(/\p{Surrogate}/gu, '\uFFFD'));
	place.dataset.view = diagramView(meta);
	return place;
}

type Held = {
	diagram: Diagram;
	bar: HTMLElement;
	/** The page it is on: a block's element is given another page's block. */
	page: string;
	/** What its fence says, and what is shown instead for now. */
	written: DiagramView;
	instead: DiagramView | null;
};

const held = new WeakMap<Element, Held>();
/** Blocks put in just now (insertDiagram), not drawn yet. */
const fresh = new WeakSet<Element>();
/** Whether a block's CodeMirror is hidden, by its host: the view's own state, which only its button changes. */
const hidden = new WeakMap<Element, boolean>();

const shownAs = (one: Held): DiagramView => one.instead ?? one.written;

/** Shows the block as it is to be: its diagram, its code, or the two of them. */
function reflect(block: HTMLElement, one: Held): void {
	const view = shownAs(one);
	block.dataset.diagram = view;
	for (const button of one.bar.querySelectorAll<HTMLElement>('button')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
	const host = block.querySelector('.codemirror-host');
	const toggle = block.querySelector<HTMLElement>('.preview-toggle-button');
	if (!host || !toggle) return;
	const hide = view === 'picture';
	if ((hidden.get(host) ?? host.classList.contains('hidden')) === hide) return;
	hidden.set(host, hide);
	const typing = host.contains(document.activeElement);
	const at = blockAround(block);
	toggle.click();
	if (hide) {
		// The caret does not stay in code that is not shown.
		if (typing) selectAround(block);
		return;
	}
	// The caret was put in it while it was hidden, and could not go there.
	const { from = -1 } = at?.view.state.selection ?? {};
	if (!at?.view.editable || from <= at.pos || from >= at.pos + at.node.nodeSize) return;
	requestAnimationFrame(() => {
		if (document.activeElement !== document.body && !at.view.hasFocus()) return;
		const editor = host.querySelector<HTMLElement>('.cm-editor');
		if (editor) CodeMirror.findFromDOM(editor)?.focus();
	});
}

/** One of the three was chosen: written in the fence, or, where that cannot be, for now. */
function choose(block: HTMLElement, one: Held, view: DiagramView): void {
	const at = blockAround(block);
	if (!at?.view.editable) one.instead = view;
	else {
		one.instead = null;
		const was = String(at.node.attrs.meta ?? '');
		const meta = withDiagramView(was, view);
		one.written = view;
		if (meta !== was) at.view.dispatch(undoBoundary(at.view.state, at.view.state.tr.setNodeAttribute(at.pos, 'meta', meta)));
	}
	reflect(block, one);
	if (view === 'code') one.diagram.rest();
	else redraw(one);
}

const codes = new WeakMap<Held, string>();
const redraw = (one: Held) => one.diagram.show(codes.get(one) ?? '');

/** A caret put in code that is not shown (⌫ after the block, an arrow into it) selects the block, as a picture: nothing is typed unseen. */
function caretInSight(view: EditorView): void {
	const { selection } = view.state;
	if (!view.editable || !(selection instanceof TextSelection) || !selection.$from.sameParent(selection.$to)) return;
	const { $from } = selection;
	if (!$from.parent.type.spec.code || String($from.parent.attrs.language ?? '').toLowerCase() !== MERMAID_LANGUAGE) return;
	const dom = view.nodeDOM($from.before());
	const one = dom instanceof Element ? held.get(dom) : undefined;
	const preview = one && shownAs(one) === 'picture' ? one.diagram.element : null;
	// Typing in another place (the page's title, the AI's box): the focus stays there.
	if (preview?.isConnected && (view.hasFocus() || document.activeElement === document.body)) selectAround(preview);
}

/** For the editor the diagrams are in: which one it is (blockAround), and its caret kept where it is seen. */
export const diagramEditor = () => [
	stageViews(),
	$prose(() => new Plugin({
		view: () => ({
			update(view, before) {
				if (!view.state.selection.eq(before.selection)) caretInSight(view);
			},
		}),
	})),
].flat();

function makeBar(block: HTMLElement, chosen: (view: DiagramView) => void): HTMLElement {
	const bar = document.createElement('div');
	bar.className = 'note-mermaid-views';
	bar.setAttribute('role', 'group');
	bar.setAttribute('aria-label', t('怎么显示这张图'));
	const views: [DiagramView, string, string][] = [['picture', t('只看图'), PICTURE_ICON], ['both', t('代码和图'), BOTH_ICON], ['code', t('只看代码'), CODE_ICON]];
	for (const [view, label, icon] of views) {
		const button = document.createElement('button');
		button.type = 'button';
		button.dataset.view = view;
		button.title = label;
		button.setAttribute('aria-label', label);
		button.innerHTML = icon;
		// The caret stays in the code.
		button.addEventListener('mousedown', (event) => event.preventDefault());
		button.addEventListener('click', () => chosen(view));
		bar.append(button);
	}
	block.querySelector('.tools-button-group')?.append(bar);
	return bar;
}

function hold(block: HTMLElement, page: string): Held {
	const diagram = createDiagram({
		settled: ({ drawn, picture }) => {
			// Nothing to look at but what is wrong: its code too, and that stays while it is put right.
			if (drawn || picture || shownAs(one) !== 'picture') return;
			one.instead = 'both';
			reflect(block, one);
		},
		pressed: () => {
			// In a page being written, a click is the block's; twice, or its button, shows it large.
			if (!blockAround(block)?.view.editable) return false;
			selectAround(block);
			return true;
		},
	});
	const one: Held = { diagram, page, written: 'picture', instead: null, bar: makeBar(block, (view) => choose(block, one, view)) };
	return one;
}

/** Draws the diagrams whose placeholders appear under `root`; `pageAt`: the page an element is on. */
export function observeDiagrams(root: HTMLElement, pageAt: (at: Element) => string = () => ''): () => void {
	// The blocks that came into view just now (their CodeMirror made in the place of their words): their previews come
	// a moment after.
	const appeared = new Set<Element>();
	const draw = (records: MutationRecord[]) => {
		for (const { target, removedNodes } of records) {
			if (!(target instanceof Element) || ![...removedNodes].some((node) => node instanceof Element && node.classList.contains('milkdown-code-block-placeholder'))) continue;
			if (!appeared.size) setTimeout(() => appeared.clear());
			appeared.add(target);
		}
		for (const place of root.querySelectorAll<HTMLElement>(PLACE)) {
			const code = decodeURIComponent(place.dataset.code ?? '');
			const block = place.closest<HTMLElement>(BLOCK);
			if (!block) {
				// Not in a code block of the editor: the picture alone.
				const diagram = createDiagram();
				place.replaceWith(diagram.element);
				diagram.show(code);
				continue;
			}
			const page = pageAt(block);
			const written = diagramView(`view=${place.dataset.view}`);
			let one = held.get(block);
			if (!one) {
				one = hold(block, page);
				held.set(block, one);
				// Put in now, or its code was there to be read before this was a diagram.
				if (written === 'picture' && (fresh.has(block) || !appeared.has(block))) one.instead = 'both';
			} else if (one.page !== page) {
				one.diagram.reset();
				one.page = page;
				one.instead = null;
			}
			one.written = written;
			codes.set(one, code);
			// Its CodeMirror was put away while it was off the screen, and its bar made anew.
			if (!one.bar.isConnected) block.querySelector('.tools-button-group')?.append(one.bar);
			place.replaceWith(one.diagram.element);
			reflect(block, one);
			if (shownAs(one) === 'code') one.diagram.rest();
			else redraw(one);
			const at = shownAs(one) === 'picture' ? blockAround(block) : null;
			if (at) caretInSight(at.view);
		}
		// One that is a diagram no more (another language, or emptied): a code block as the others.
		for (const bar of root.querySelectorAll('.note-mermaid-views')) {
			const block = bar.closest<HTMLElement>(BLOCK);
			if (!block || block.querySelector('.note-mermaid')) continue;
			bar.remove();
			delete block.dataset.diagram;
			const one = held.get(block);
			one?.diagram.reset();
			// Written again from nothing: its code stays in sight.
			if (one && one.written === 'picture') one.instead = 'both';
		}
	};
	const observer = new MutationObserver(draw);
	observer.observe(root, { childList: true, subtree: true });
	return () => observer.disconnect();
}

/** Puts a new diagram where the caret's (empty) block is, its code open and the caret at its end. */
export function insertDiagram(view: EditorView): void {
	const { state } = view;
	const type = state.schema.nodes.code_block;
	if (!type) return;
	const { $from } = state.selection;
	const pos = $from.before();
	const block = type.create({ language: MERMAID_LANGUAGE }, state.schema.text(MERMAID_STARTER));
	view.dispatch(state.tr.replaceWith(pos, $from.after(), block));
	const dom = view.nodeDOM(pos);
	if (dom instanceof Element) fresh.add(dom);
	const end = pos + 1 + MERMAID_STARTER.length;
	view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)).scrollIntoView());
	view.focus();
}
