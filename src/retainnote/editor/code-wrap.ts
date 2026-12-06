import { Compartment, type Extension } from '@codemirror/state';
import { EditorView as CodeMirror, ViewPlugin } from '@codemirror/view';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';
import { changedRange } from '@blog/editor-kit/changed-range.ts';
import { parseFenceMeta, withFenceFlag } from '@blog/markdown/code-files/highlight.mjs';

/**
 * 换行 on a code block: a button in its bar, beside 复制; on, its long lines wrap, off, they scroll sideways as before.
 * Kept in the Markdown as a bare `wrap` after the language on the fence's line (```` ```python wrap ````), as `open`
 * and `fold` are (parseFenceMeta): other Markdown apps take the first word for the language and leave the rest alone.
 * A block with no language is given `text`, or `wrap` would be read as its language.
 *
 * The block's bar and its CodeMirror are Crepe's (the fork's code-block view, made when the block nears the screen,
 * put away when it has long been off it): the block wears `is-wrapped` (a node decoration, from its meta), and each
 * CodeMirror made in it puts the button in its bar and wraps as the block says (codeWrapToggle, one of the
 * CodeMirror extensions Crepe is given).
 *
 * From Ramet: packages/web/src/editor/code-view.ts (the `wrap` attribute, its button, `aria-pressed`; a read-only
 * view's only for whoever looks at it, not written).
 */

const WRAPPED = 'is-wrapped';

/** Whether a code block's long lines wrap. */
export const wraps = (node: ProseNode): boolean => parseFenceMeta(node.attrs.meta).wrap;

/** A code block's attrs with 换行 on or off. */
export function wrapAttrs(attrs: Record<string, unknown>, on: boolean): Record<string, unknown> {
	const meta = withFenceFlag(attrs.meta, 'wrap', on);
	// A fence's first word is its language: one without has to have one before the flag.
	const language = on && !String(attrs.language ?? '').trim() ? 'text' : attrs.language;
	return { ...attrs, language, meta };
}

/** The editors the decorations are on, by their DOM: a CodeMirror finds its article's editor from where it is. */
const editors = new WeakMap<Element, EditorView>();

const key = new PluginKey<DecorationSet>('code-wrap');

/** The code blocks that wrap, between `from` and `to`, marked. */
function marked(doc: ProseNode, from: number, to: number): Decoration[] {
	const found: Decoration[] = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.name === 'code_block') {
			if (wraps(node)) found.push(Decoration.node(pos, pos + node.nodeSize, { class: WRAPPED }));
			return false;
		}
		// Into the blocks that hold others (lists, quotes, callouts), not into a paragraph's words.
		return !node.isTextblock;
	});
	return found;
}

/** `is-wrapped` on each code block whose fence says `wrap`; looked for again only where an edit changed the article. */
export const codeWrapPlugin = $prose(
	() =>
		new Plugin<DecorationSet>({
			key,
			state: {
				init: (_, state) => DecorationSet.create(state.doc, marked(state.doc, 0, state.doc.content.size)),
				apply(tr, set, before) {
					if (!tr.docChanged) return set;
					const range = changedRange(before.doc, tr.doc);
					if (!range) return set.map(tr.mapping, tr.doc);
					const mapped = set.map(tr.mapping, tr.doc);
					// The blocks the change was in, from their starts to their ends: marked again.
					const $from = tr.doc.resolve(range.from);
					const $to = tr.doc.resolve(Math.min(range.toAfter, tr.doc.content.size));
					const from = $from.depth ? $from.before(1) : range.from;
					const to = $to.depth ? $to.after(1) : $to.pos;
					// Those only touching the stretch (a block ending where it starts) stay.
					const stale = mapped.find(from, to).filter((decoration) => decoration.from < to && decoration.to > from);
					return mapped.remove(stale).add(tr.doc, marked(tr.doc, from, to));
				},
			},
			props: { decorations: (state) => key.getState(state) },
			view(view) {
				editors.set(view.dom, view);
				return { destroy: () => editors.delete(view.dom) };
			},
		}),
);

/** lucide's (ISC) text-wrap. */
const WRAP_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 16-3 3 3 3"/><path d="M3 12h14.5a1 1 0 0 1 0 7H13"/><path d="M3 19h6"/><path d="M3 5h18"/></svg>';

/** Where the code block `block` (its view's DOM) is in the article, or null. */
function positionOf(view: EditorView, block: Element): number | null {
	try {
		// Inside the node's view: one after where it starts.
		const pos = view.posAtDOM(block, 0) - 1;
		if (view.nodeDOM(pos) === block) return pos;
	} catch {
		// Not in this editor any more.
	}
	let found: number | null = null;
	view.state.doc.descendants((node, pos) => {
		if (found !== null) return false;
		if (node.type.name === 'code_block' && view.nodeDOM(pos) === block) found = pos;
		return found === null && !node.isTextblock;
	});
	return found;
}

/**
 * The CodeMirror side: a block's button, put in its bar (before 复制) when its CodeMirror is made, gone with it; its
 * lines wrapped (CodeMirror's own `lineWrapping`, so it measures them as wrapped) while the block is `is-wrapped`.
 */
export function codeWrapToggle(): Extension {
	const wrapping = new Compartment();
	const toggle = ViewPlugin.define((cm) => {
		let block: HTMLElement | null = null;
		let button: HTMLButtonElement | null = null;
		let observer: MutationObserver | null = null;
		let on = false;
		let gone = false;

		const sync = () => {
			if (!block || !button || gone) return;
			const now = block.classList.contains(WRAPPED);
			button.setAttribute('aria-pressed', String(now));
			button.classList.toggle('is-on', now);
			if (now === on) return;
			on = now;
			cm.dispatch({ effects: wrapping.reconfigure(on ? CodeMirror.lineWrapping : []) });
		};
		const press = () => {
			if (!block) return;
			const view = editors.get(block.closest('.ProseMirror') ?? block);
			const pos = view?.editable ? positionOf(view, block) : null;
			const node = pos === null || !view ? null : view.state.doc.nodeAt(pos);
			if (!view || pos === null || node?.type.name !== 'code_block') {
				// Read only (another article's editor, a version looked back at): for this look only, not written.
				block.classList.toggle(WRAPPED);
				return;
			}
			view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, wrapAttrs(node.attrs, !wraps(node))));
		};
		// Crepe puts the CodeMirror into its block's bar and body right after making it.
		queueMicrotask(() => {
			if (gone) return;
			block = cm.dom.closest<HTMLElement>('.milkdown-code-block');
			const group = block?.querySelector('.tools-button-group');
			if (!block || !group) return;
			button = document.createElement('button');
			button.type = 'button';
			button.className = 'wrap-button';
			button.title = t('长行自动换行');
			button.innerHTML = `${WRAP_ICON}<span>${t('换行')}</span>`;
			// The click does not take the caret out of the code, nor the focus from where it is.
			button.addEventListener('mousedown', (event) => event.preventDefault());
			button.addEventListener('click', press);
			group.prepend(button);
			observer = new MutationObserver(sync);
			observer.observe(block, { attributes: true, attributeFilter: ['class'] });
			sync();
		});
		return {
			destroy() {
				gone = true;
				observer?.disconnect();
				button?.remove();
			},
		};
	});
	return [wrapping.of([]), toggle];
}
