import type { MilkdownPlugin } from '@milkdown/ctx';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';
import { editorViewCtx, schemaCtx } from '@milkdown/kit/core';

import { clipboardSerializer, drawnIn, FORMULA_BLOCK_ATTRIBUTE } from '../clipboard/serializer.ts';

/**
 * What is copied from the editor, as HTML: formulas as MathML (Word makes equations of them), the plugins' blocks as
 * their plugins show them to others, pictures fetchable (clipboard/serializer.ts, where this grew into).
 */

export { FORMULA_BLOCK_ATTRIBUTE };
/** The serializer for what is copied (clipboard/serializer.ts): kept by this name. */
export const formulaClipboardSerializer = clipboardSerializer;

/** The editor's copies with their formulas as MathML, its plugins' blocks as pictures with their source. */
export function formulaCopyPlugins(): MilkdownPlugin[] {
	return [
		$prose((ctx) => {
			const drawn = drawnIn({ state: { get doc() { return ctx.get(editorViewCtx).state.doc; } }, nodeDOM: (pos) => ctx.get(editorViewCtx).nodeDOM(pos) });
			return new Plugin({ key: new PluginKey('formula-copy'), props: { clipboardSerializer: clipboardSerializer(ctx.get(schemaCtx), drawn) } });
		}),
	];
}
