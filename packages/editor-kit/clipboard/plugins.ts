import type { MilkdownPlugin } from '@milkdown/ctx';
import { setClipboardPlace } from '@milkdown/kit/plugin/clipboard';
import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

import { adopted } from './blocks.ts';
import { codeOfCopied, readCopied } from './copied.ts';
import { closeWholeEnds, placePasted, unwrapLoneColumn } from './fit.ts';
import { FOR_OTHERS } from './serializer.ts';

/** What a copy's HTML holds for other programs only (a molecule's picture: serializer.ts), left out. */
export function withoutWhatIsForOthers(html: string): string {
	if (!html.includes(FOR_OTHERS)) return html;
	const template = document.createElement('template');
	template.innerHTML = html;
	for (const element of template.content.querySelectorAll(`[${FOR_OTHERS}]`)) element.remove();
	return template.innerHTML;
}

/** A paste into a code block (its CodeMirror) or a formula's source: a block of code or a formula copied whole, its code only. */
function pasteCode(event: ClipboardEvent): void {
	const target = event.target;
	if (event.defaultPrevented || !(target instanceof Element) || !event.clipboardData) return;
	const inCode = Boolean(target.closest('.cm-content'));
	const inSource = target instanceof HTMLTextAreaElement && Boolean(target.closest('.pm-source-popup'));
	if (!inCode && !inSource) return;
	const copied = readCopied(event.clipboardData);
	const code = copied ? codeOfCopied(copied) : null;
	if (code === null) return;
	event.preventDefault();
	event.stopImmediatePropagation();
	target.ownerDocument.execCommand('insertText', false, code);
}

/**
 * The editor's pastes fitted to where they go (fit.ts): the clipboard's placing (a table's cell, a heading), its slices'
 * ends, columns of one column; the plugins' blocks made their own (blocks.ts, `adopt`); and what a copy holds for other
 * programs left out of a paste of its HTML.
 */
export const pasteFitPlugins: MilkdownPlugin[] = [
	$prose((ctx) => {
		setClipboardPlace(ctx, placePasted);
		return new Plugin({
			view(view) {
				// Ahead of the code editor's own paste (capturing): it would take the copy's plain text, its fence and all.
				const root = view.dom.ownerDocument;
				const paste = (event: ClipboardEvent) => {
					const target = event.target;
					if (target instanceof Element && (view.dom.contains(target) || target.closest('.pm-source-popup'))) pasteCode(event);
				};
				root.addEventListener('paste', paste, true);
				return { destroy: () => root.removeEventListener('paste', paste, true) };
			},
			props: {
				transformPastedHTML: (html) => withoutWhatIsForOthers(html),
				transformPasted: (slice, view) => closeWholeEnds(unwrapLoneColumn(adopted(slice, view.state.doc))),
			},
		});
	}),
];
