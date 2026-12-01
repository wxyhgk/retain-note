import type { MilkdownPlugin } from '@milkdown/ctx';
import { setClipboardPlace } from '@milkdown/kit/plugin/clipboard';
import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';

import { adopted } from './blocks.ts';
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

/**
 * The editor's pastes fitted to where they go (fit.ts): the clipboard's placing (a table's cell, a heading), its slices'
 * ends, columns of one column; the plugins' blocks made their own (blocks.ts, `adopt`); and what a copy holds for other
 * programs left out of a paste of its HTML.
 */
export const pasteFitPlugins: MilkdownPlugin[] = [
	$prose((ctx) => {
		setClipboardPlace(ctx, placePasted);
		return new Plugin({
			props: {
				transformPastedHTML: (html) => withoutWhatIsForOthers(html),
				transformPasted: (slice, view) => closeWholeEnds(unwrapLoneColumn(adopted(slice, view.state.doc))),
			},
		});
	}),
];
