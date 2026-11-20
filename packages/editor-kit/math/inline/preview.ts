import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import type { EditorState } from '@milkdown/prose/state';

import { equationLabels } from '../equation-numbers.ts';
import { renderWhileTyping } from '../formula-typing.ts';
import { mathCommandSpans, readMathSource } from './source.ts';

/** A formula's source while it is open: marked as source, its commands set apart, its drawing floating above it. */

/** The last good drawing of the formula whose source starts at `from`, per editor. */
const lastGoodPreview = new WeakMap<EditorView, { from: number; html: string }>();

/** The preview of a formula's source, drawn as far as it is written (`formula-typing.ts`); `caret` is in `value`. */
function mathPreviewWidget(from: number, to: number, value: string, caret: number): Decoration {
	return Decoration.widget(
		to,
		(view) => {
			const root = document.createElement('span');
			root.className = 'pm-math-preview';
			root.setAttribute('contenteditable', 'false');
			root.setAttribute('aria-hidden', 'true');
			const body = document.createElement('span');
			body.className = 'pm-math-preview-body';
			const kept = lastGoodPreview.get(view);
			const drawn = renderWhileTyping({
				source: value,
				typed: value,
				caret,
				display: false,
				labels: equationLabels(view.state),
				lastGood: kept?.from === from ? kept.html : null,
				marks: true,
			});
			body.innerHTML = drawn.html;
			if (drawn.state === 'ok' || drawn.state === 'typing') lastGoodPreview.set(view, { from, html: body.innerHTML });
			body.classList.toggle('is-stale', drawn.state === 'stale');
			body.classList.toggle('is-empty', !drawn.html);
			if (drawn.error) {
				// Shown once the typing stops (the CSS waits).
				const error = document.createElement('span');
				error.className = 'pm-math-preview-error';
				error.textContent = drawn.error;
				body.append(error);
			}
			root.append(body);
			const place = () => {
				if (!root.isConnected || view.isDestroyed) return;
				try {
					const start = view.coordsAtPos(from);
					const end = view.coordsAtPos(to);
					const host = root.getBoundingClientRect();
					body.style.left = `${start.left - host.left}px`;
					const width = body.getBoundingClientRect().width;
					const arrow = (start.left + end.left) / 2 - start.left;
					body.style.setProperty('--arrow', `${Math.min(Math.max(arrow, 14), Math.max(14, width - 14))}px`);
				} catch {
					// The source moved before this frame.
				}
			};
			requestAnimationFrame(place);
			return root;
		},
		{ ignoreSelection: true, side: 1, key: `math-preview:${from}:${value}:${caret}` },
	);
}

export function sourceDecorations(state: EditorState, from: number, to: number): DecorationSet {
	if (from < 0 || to > state.doc.content.size || from >= to) return DecorationSet.empty;
	let text = '';
	try {
		text = state.doc.textBetween(from, to);
	} catch {
		return DecorationSet.empty;
	}
	const marks: Decoration[] = [Decoration.inline(from, to, { class: 'pm-math-source' })];
	for (const span of mathCommandSpans(text)) {
		const start = from + span.from;
		const end = from + span.to;
		if (start < end && end <= to) marks.push(Decoration.inline(start, end, { class: 'pm-math-cmd' }));
	}
	const source = readMathSource(state.doc, from, to);
	if (source) marks.push(mathPreviewWidget(from, to, source.value, state.selection.from - from - 1));
	try {
		return DecorationSet.create(state.doc, marks);
	} catch {
		return DecorationSet.empty;
	}
}
