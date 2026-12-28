import type { MilkdownPlugin } from '@milkdown/ctx';
import { headingSchema } from '@milkdown/kit/preset/commonmark';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { MarkdownNode } from '@milkdown/transformer';
import { $remark } from '@milkdown/utils';

import remarkToggleHeadings from '@blog/markdown/plugins/remark-toggle-headings.mjs';

/**
 * A toggle heading (Notion's 折叠标题) in the editor: a heading with `toggle`, written with `<!-- toggle -->` on the line
 * before it (@blog/markdown/plugins/remark-toggle-headings.mjs says how, and why the heading stays Markdown's). It folds
 * as any heading does (heading-fold.ts), whether it is folded now kept on this screen and never written; the file says
 * only that it is one: its arrow is always there, in the words' line, and the blog folds it too. Taken by its handle, it takes what
 * is under it (`endWithSections`, heading-sections.ts).
 */

/** What says it in the editor's HTML: what the look (blocks.css) and a copy go by. */
const SAYS = 'data-toggle-heading';

const schema = headingSchema.extendSchema((before) => (ctx) => {
	const heading = before(ctx);
	return {
		...heading,
		attrs: { ...heading.attrs, toggle: { default: false, validate: 'boolean' } },
		parseDOM: heading.parseDOM?.map((rule) => ({
			...rule,
			getAttrs: (dom: HTMLElement) => {
				const attrs = rule.getAttrs ? rule.getAttrs(dom as never) : {};
				return attrs === false ? false : { ...attrs, toggle: dom.hasAttribute(SAYS) };
			},
		})) as typeof heading.parseDOM,
		toDOM: (node: ProseNode) => {
			const [tag, attrs, ...inside] = heading.toDOM!(node) as unknown as [string, Record<string, unknown>, ...unknown[]];
			return [tag, node.attrs.toggle ? { ...attrs, [SAYS]: '' } : attrs, ...inside] as never;
		},
		parseMarkdown: {
			match: heading.parseMarkdown.match,
			runner: (state, node, type) => {
				state.openNode(type, { level: node.depth as number, setext: Boolean(node.setext), toggle: Boolean(node.toggle) });
				state.next(node.children as MarkdownNode[]);
				state.closeNode();
			},
		},
		toMarkdown: {
			match: heading.toMarkdown.match,
			// The fork's own, the toggle with it (a line's end after the last word is not written).
			runner: (state, node) => {
				const { level, setext, toggle } = node.attrs;
				const last = node.lastChild;
				state.openNode('heading', undefined, { depth: level, ...(setext ? { setext } : {}), ...(toggle ? { toggle } : {}) });
				state.next(last?.type.name === 'hardbreak' ? node.content.cut(0, node.content.size - last.nodeSize) : node.content);
				state.closeNode();
			},
		},
	};
});

/** Toggle headings read from Markdown and written in it: for every editor that takes Markdown (syntax.ts). */
export const toggleHeadingSyntax: MilkdownPlugin[] = [
	$remark('toggle-headings', () => remarkToggleHeadings as never, { span: false } as never),
	schema,
].flat();
