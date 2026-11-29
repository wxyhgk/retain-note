import type { MilkdownPlugin } from '@milkdown/ctx';
import { DOMSerializer, type Node as ProseMirrorNode, type Schema } from '@milkdown/prose/model';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';
import { schemaCtx } from '@milkdown/kit/core';

import { formulaMathml } from '@blog/math/mathml.ts';
import { isFormulaBlock } from './formula-block.ts';

/**
 * What is copied from the editor, as HTML (the HTML other programs paste; the plain text stays the Markdown): each
 * formula as MathML, so pasted into Word (and Pages, LibreOffice, Google Docs) it is an equation that can be edited
 * there, not a picture or its TeX (SiYuan's 复制为 MathML). An inline formula keeps the editor's own element round it
 * (`data-type="math_inline"`, its TeX in `data-value`), which is what the editor reads back; a formula block is a
 * `<div data-formula-block>` holding the `<math display="block">`, its code block's attributes on it, which the
 * editor's paste makes a formula block again (formula-paste.ts, `formulasAsText`).
 */

export const FORMULA_BLOCK_ATTRIBUTE = 'data-formula-block';

/** The serializer for what is copied: the schema's, but for formulas. `mathml` is `formulaMathml` but in tests. */
export function formulaClipboardSerializer(schema: Schema, mathml: (latex: string, display: boolean) => string | null = formulaMathml): DOMSerializer {
	const base = DOMSerializer.fromSchema(schema);
	const nodes = { ...base.nodes };
	if (schema.nodes.math_inline) {
		nodes.math_inline = (node: ProseMirrorNode) => {
			const value = String(node.attrs.value ?? '');
			const span = document.createElement('span');
			span.dataset.type = 'math_inline';
			span.dataset.value = value;
			const math = mathml(value, false);
			if (math) span.innerHTML = math;
			else span.textContent = `$${value}$`;
			return span;
		};
	}
	const codeBlock = base.nodes.code_block;
	if (codeBlock) {
		nodes.code_block = (node: ProseMirrorNode) => {
			const math = isFormulaBlock(node) ? mathml(node.textContent, true) : null;
			if (!math) return codeBlock(node);
			// The code block's own attributes (its language, its `$$`), to be one again when pasted back.
			const { dom } = DOMSerializer.renderSpec(document, codeBlock(node));
			const holder = document.createElement('div');
			if (dom instanceof Element) for (const { name, value } of [...dom.attributes]) holder.setAttribute(name, value);
			holder.setAttribute(FORMULA_BLOCK_ATTRIBUTE, '');
			holder.innerHTML = math;
			return holder;
		};
	}
	return new DOMSerializer(nodes, base.marks);
}

/** The editor's copies with their formulas as MathML. */
export function formulaCopyPlugins(): MilkdownPlugin[] {
	return [$prose((ctx) => new Plugin({ key: new PluginKey('formula-copy'), props: { clipboardSerializer: formulaClipboardSerializer(ctx.get(schemaCtx)) } }))];
}
