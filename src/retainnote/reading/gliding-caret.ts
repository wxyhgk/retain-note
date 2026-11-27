import { Plugin, TextSelection } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { keep, kept } from '../common/kept';
import { glideShare, reducedMotion } from './glide.ts';

/**
 * 平滑光标 (off unless turned on): the caret glides to where it goes, after ArcMD's caret glide
 * (internal/editor/motion.go `stepCaretGlide`, `caretGlideTau` 36 ms; MIT, Copyright (c) 2026 ArcMD contributors).
 * The system's caret made transparent and one drawn in its place; it jumps instead of gliding when the text changed
 * (typing), on a jump further than 640 px, when the window is resized, with reduced motion. Where it cannot be drawn
 * well the system's is left: while a word is being put together by the input method, in a block of code, with words
 * selected, outside the editor.
 */

const KEY = 'retainnote.glidingCaret';
const TAU = 0.036;
const SNAP = 640;

let wanted = kept<boolean>(KEY, false, (value) => typeof value === 'boolean');
const views = new Set<() => void>();

export const glidingCaretOn = (): boolean => wanted;

export function setGlidingCaret(on: boolean): void {
	wanted = on;
	keep(KEY, on);
	for (const update of views) update();
}

export const glidingCaret = $prose(
	() =>
		new Plugin({
			view(view: EditorView) {
				const area = view.dom.parentElement ?? view.dom;
				const caret = document.createElement('div');
				caret.className = 'gliding-caret';
				caret.hidden = true;
				area.append(caret);
				let at: { x: number; y: number; h: number } | null = null;
				let to: { x: number; y: number; h: number } | null = null;
				let frame = 0;
				let last = 0;
				let snapNext = true;

				const off = () => {
					// Only when it is there: a class written on the editor, even as it was, is a change ProseMirror looks
					// into after each edit (reading the selection lays out the whole article: seconds, in a long one).
					if (view.dom.classList.contains('has-gliding-caret')) view.dom.classList.remove('has-gliding-caret');
					caret.hidden = true;
					at = null;
					cancelAnimationFrame(frame);
					frame = 0;
				};
				const drawable = () => {
					const { selection } = view.state;
					return wanted && view.hasFocus() && !view.composing && selection instanceof TextSelection && selection.empty && selection.$from.parent.type.name !== 'code_block' && selection.$from.parent.inlineContent;
				};
				const paint = () => {
					if (!at) return;
					caret.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
					caret.style.height = `${at.h}px`;
				};
				const step = (now: number) => {
					frame = 0;
					if (!at || !to) return;
					const share = glideShare((now - last) / 1000, TAU);
					last = now;
					at = { x: at.x + (to.x - at.x) * share, y: at.y + (to.y - at.y) * share, h: at.h + (to.h - at.h) * share };
					if (Math.abs(to.x - at.x) < 0.2 && Math.abs(to.y - at.y) < 0.2) at = { ...to };
					else frame = requestAnimationFrame(step);
					paint();
				};
				const place = () => {
					if (!drawable()) return off();
					let box: { left: number; top: number; bottom: number };
					try {
						box = view.coordsAtPos(view.state.selection.head);
					} catch {
						return off();
					}
					const from = (caret.offsetParent ?? area).getBoundingClientRect();
					to = { x: box.left - from.left, y: box.top - from.top, h: Math.max(8, box.bottom - box.top) };
					if (!view.dom.classList.contains('has-gliding-caret')) view.dom.classList.add('has-gliding-caret');
					caret.hidden = false;
					// Blinking again from the start, as a caret that moved does.
					caret.classList.remove('is-blinking');
					void caret.offsetWidth;
					caret.classList.add('is-blinking');
					const far = at ? Math.hypot(to.x - at.x, to.y - at.y) > SNAP : true;
					if (!at || snapNext || far || reducedMotion()) {
						at = { ...to };
						cancelAnimationFrame(frame);
						frame = 0;
						snapNext = false;
						return paint();
					}
					last = performance.now();
					frame ||= requestAnimationFrame(step);
				};
				const soon = () => requestAnimationFrame(place);
				const resized = () => {
					snapNext = true;
					soon();
				};
				const composing = () => off();
				view.dom.addEventListener('compositionstart', composing);
				view.dom.addEventListener('blur', off);
				view.dom.addEventListener('focus', resized);
				window.addEventListener('resize', resized);
				views.add(resized);
				return {
					update(next, before) {
						if (!wanted) return off();
						// Typed: where the text is now, at once (gliding behind the letters reads as lag).
						if (next.state.doc !== before.doc) snapNext = true;
						if (next.state.doc !== before.doc || !next.state.selection.eq(before.selection)) soon();
					},
					destroy() {
						off();
						caret.remove();
						views.delete(resized);
						view.dom.removeEventListener('compositionstart', composing);
						view.dom.removeEventListener('blur', off);
						view.dom.removeEventListener('focus', resized);
						window.removeEventListener('resize', resized);
					},
				};
			},
		}),
);
