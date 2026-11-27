import { Plugin, PluginKey, type EditorState } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { keep, kept } from '../common/kept';
import { glideTo } from './glide.ts';

/**
 * 专注模式 and 打字机模式, after ArcMD's (internal/editor/focus.go `paintDim`, motion.go's afterglow, view.go's
 * typewriter; MIT, Copyright (c) 2026 ArcMD contributors).
 *
 * Focus: every top-level block but the caret's faded (ArcMD lays the page's color over them at 0.62: they are left at
 * 0.38). Not a style per block: a class on the editor's panel and one on the caret's block, the CSS fading the rest;
 * the block the caret leaves fades out over a moment (ArcMD's glow 0.85, decaying with τ 65 ms: a transition of about
 * three τ), the one it comes to is there at once. The controls (the outline, the bookmarks, a block's handle) only on
 * hover. Esc or the keys again leave it.
 *
 * Typewriter: the caret's line kept in the middle of the page, glided there (τ 50 ms), half a page of room after the
 * last line so it can come to the middle too.
 */

/** The caret's block (its start) and the one it left last (fading out), while focus mode is on. */
type Focused = { at: number | null; left: number | null } | null;
const key = new PluginKey<Focused>('retainnote-focus-mode');
const TYPEWRITER = 'retainnote.typewriter';
/** The typewriter's glide (ArcMD's 0.050 s). */
const TYPEWRITER_TAU = 0.05;

/** The caret's top-level block (its start), or null. */
function caretBlock(state: EditorState): number | null {
	const { $from } = state.selection;
	if ($from.depth === 0) return state.selection.from < state.doc.content.size && state.doc.nodeAt(state.selection.from) ? state.selection.from : null;
	return $from.before(1);
}

export type FocusModeOptions = {
	/** The editor's panel: the classes go on it (the outline beside the editor fades too). */
	panel: HTMLElement;
	scroller(): HTMLElement | null;
	/** Focus mode turned on or off (its button, the menu's tick). */
	changed?(on: boolean): void;
};

export function createFocusMode({ panel, scroller, changed }: FocusModeOptions) {
	let view: EditorView | null = null;
	let focused = false;
	let typewriter = kept<boolean>(TYPEWRITER, false, (value) => typeof value === 'boolean');
	panel.classList.toggle('is-typewriter', typewriter);

	const redraw = () => view?.dispatch(view.state.tr.setMeta(key, 'redraw').setMeta('addToHistory', false));

	/** The caret's line to the middle of the page. */
	function center(editorView: EditorView): void {
		const port = scroller();
		if (!port || !editorView.hasFocus() || editorView.composing) return;
		let caret: { top: number; bottom: number };
		try {
			caret = editorView.coordsAtPos(editorView.state.selection.head);
		} catch {
			return;
		}
		const sight = port.getBoundingClientRect();
		const off = (caret.top + caret.bottom) / 2 - (sight.top + port.clientHeight / 2);
		if (Math.abs(off) > 2) glideTo(port, port.scrollTop + off, TYPEWRITER_TAU);
	}

	const plugin = $prose(
		() =>
			new Plugin<Focused>({
				key,
				state: {
					init: (_, state) => (focused ? { at: caretBlock(state), left: null } : null),
					apply: (tr, value, _old, state) => {
						if (!focused) return null;
						if (!value || tr.getMeta(key)) return { at: caretBlock(state), left: null };
						if (!tr.selectionSet && !tr.docChanged) return value;
						const map = (pos: number | null) => (pos === null ? null : tr.mapping.map(pos, 1));
						const at = caretBlock(state);
						const was = map(value.at);
						const left = was !== null && was !== at && state.doc.nodeAt(was) ? was : map(value.left);
						return at === value.at && left === value.left ? value : { at, left: left === at ? null : left };
					},
				},
				props: {
					decorations(state) {
						const focus = key.getState(state);
						if (!focus) return null;
						const decorations: Decoration[] = [];
						for (const [pos, name] of [[focus.at, 'is-focus-block'], [focus.left, 'is-focus-left']] as const) {
							const node = pos === null ? null : state.doc.nodeAt(pos);
							if (node && pos !== null && state.doc.resolve(pos).depth === 0) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: name }));
						}
						return DecorationSet.create(state.doc, decorations);
					},
					handleKeyDown(_view, event) {
						if (!focused || event.key !== 'Escape' || event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
						leave();
						return true;
					},
				},
				view(editorView) {
					view = editorView;
					return {
						update(next, before) {
							view = next;
							if (typewriter && (!before.selection.eq(next.state.selection) || before.doc !== next.state.doc)) requestAnimationFrame(() => center(next));
						},
						destroy() {
							if (view === editorView) view = null;
						},
					};
				},
			}),
	);

	function set(on: boolean): void {
		if (focused === on) return;
		focused = on;
		panel.classList.toggle('is-focus-mode', on);
		redraw();
		changed?.(on);
	}
	function leave(): void {
		set(false);
	}

	return {
		plugin,
		/** ⌥⌘F: on, or off. */
		toggle(): void {
			set(!focused);
			if (focused && view && !view.hasFocus()) view.focus();
		},
		leave,
		on: () => focused,
		/** 打字机模式: on or off, kept for next time (in this browser). */
		setTypewriter(on: boolean): void {
			typewriter = on;
			keep(TYPEWRITER, on);
			panel.classList.toggle('is-typewriter', on);
			if (on && view) center(view);
		},
		typewriter: () => typewriter,
	};
}

export type FocusMode = ReturnType<typeof createFocusMode>;
