import { DOMSerializer, type Node as ProseMirrorNode, type Schema } from '@milkdown/prose/model';

import { formulaMathml } from '@blog/math/mathml.ts';
import { isFormulaBlock } from '../math/formula-block.ts';
import { blockClipboardOf } from './blocks.ts';

/**
 * What is copied from the editor, as HTML (the HTML other programs paste; the plain text stays the Markdown, and the
 * RetainNote's own pastes read its own kind: copied.ts):
 * - each formula as MathML, so pasted into Word (and Pages, LibreOffice, Google Docs) it is an equation that can be
 *   edited there, not a picture or its TeX (SiYuan's 复制为 MathML). An inline formula keeps the editor's own element
 *   round it (`data-type="math_inline"`, its TeX in `data-value`); a formula block is a `<div data-formula-block>`
 *   holding the `<math display="block">`, its code block's attributes on it (formula-paste.ts reads it back);
 * - a plugin's block (a molecule, a chart, a calculation) as its plugin shows it to others (a picture of it: blocks.ts,
 *   `html`), its source after it as code. What is there for others only is marked FOR_OTHERS: a paste of this HTML in
 *   the editor leaves it out (fit.ts), the source being the block;
 * - a picture with the address it is served at, so another program can fetch it (its own path kept in `data-src`).
 */

export const FORMULA_BLOCK_ATTRIBUTE = 'data-formula-block';
/** What the copy's HTML holds for other programs only (a molecule's picture): left out when pasted in the editor. */
export const FOR_OTHERS = 'data-retainnote-for-others';

/** The block as the editor shows it, if it is shown (to take its picture from); null else. */
export type Drawn = (node: ProseMirrorNode) => HTMLElement | null;

type Write = (node: ProseMirrorNode) => ReturnType<NonNullable<DOMSerializer['nodes'][string]>>;

/** The serializer for what is copied: the schema's, but for formulas, plugins' blocks and pictures. `mathml` is `formulaMathml` but in tests. */
export function clipboardSerializer(schema: Schema, drawn: Drawn = () => null, mathml: (latex: string, display: boolean) => string | null = formulaMathml): DOMSerializer {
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
	/** A plugin's block: what it shows others, then its own element (its source). */
	const withShown = (own: Write): Write => (node) => {
		let shown: HTMLElement | string | null = null;
		try {
			shown = blockClipboardOf(node)?.html?.(node, drawn(node)) ?? null;
		} catch {
			shown = null;
		}
		if (!shown) return own(node);
		const holder = document.createElement('div');
		const others = document.createElement('div');
		others.setAttribute(FOR_OTHERS, '');
		if (typeof shown === 'string') others.innerHTML = shown;
		else others.append(shown);
		// Its own element after it, its source written into it by the serializer.
		const { dom, contentDOM } = DOMSerializer.renderSpec(document, own(node));
		holder.append(others, dom);
		return contentDOM ? { dom: holder, contentDOM } : holder;
	};
	const codeBlock = base.nodes.code_block;
	if (codeBlock) {
		nodes.code_block = withShown((node) => {
			const math = isFormulaBlock(node) ? mathml(node.textContent, true) : null;
			if (!math) return codeBlock(node);
			// The code block's own attributes (its language, its `$$`), to be one again when pasted back.
			const { dom } = DOMSerializer.renderSpec(document, codeBlock(node));
			const holder = document.createElement('div');
			if (dom instanceof Element) for (const { name, value } of [...dom.attributes]) holder.setAttribute(name, value);
			holder.setAttribute(FORMULA_BLOCK_ATTRIBUTE, '');
			holder.innerHTML = math;
			return holder;
		});
	}
	// The plugins' own nodes (a molecule's, a calculation's: fenced blocks of their own).
	for (const [name, type] of Object.entries(schema.nodes)) {
		const own = base.nodes[name];
		if (name !== 'code_block' && own && type.spec.code && type.isBlock) nodes[name] = withShown(own);
	}
	const figure = base.nodes.figure_image;
	if (figure) {
		nodes.figure_image = (node: ProseMirrorNode) => {
			const { dom } = DOMSerializer.renderSpec(document, figure(node));
			const served = drawn(node)?.querySelector('img')?.src;
			const img = dom instanceof Element ? dom.querySelector('img') : null;
			if (img && served && !served.startsWith('blob:')) {
				img.setAttribute('data-src', img.getAttribute('src') ?? '');
				img.setAttribute('src', served);
			}
			return dom;
		};
	}
	return new DOMSerializer(nodes, base.marks);
}

/** The block `node` is in the view's page, as the view draws it: found by the node itself (a copy's whole blocks are the page's). */
export function drawnIn(view: { state: { doc: ProseMirrorNode }; nodeDOM(pos: number): Node | null }): Drawn {
	return (node) => {
		let found: HTMLElement | null = null;
		view.state.doc.descendants((child, pos) => {
			if (found) return false;
			if (child === node) {
				const dom = view.nodeDOM(pos);
				found = dom instanceof HTMLElement ? dom : null;
				return false;
			}
			return !child.isTextblock;
		});
		return found;
	};
}
