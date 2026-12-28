import type { MilkdownPlugin } from '@milkdown/ctx';
import { tableSchema } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';
import type { MarkdownNode } from '@milkdown/transformer';
import { $remark } from '@milkdown/utils';

import remarkTableHeadColumn from '@blog/markdown/plugins/remark-table-head-column.mjs';

import { undoBoundary } from '../undo-boundary.ts';

/**
 * 标题列 (Notion's header column): a table's first column shown as titles, as its first row is. The table's own
 * (`headColumn`), not its cells': a column moved to the front is the titles then. Written as a comment before the table
 * (@blog/markdown/plugins/remark-table-head-column.mjs); drawn with the shades (table-shades.ts: `is-head-column`).
 */

const SAYS = 'data-head-column';

const schema = tableSchema.extendSchema((before) => (ctx) => {
	const table = before(ctx);
	return {
		...table,
		attrs: { ...table.attrs, headColumn: { default: false, validate: 'boolean' } },
		parseDOM: table.parseDOM?.map((rule) => ({
			...rule,
			getAttrs: (dom: HTMLElement) => {
				const attrs = rule.getAttrs ? rule.getAttrs(dom as never) : {};
				return attrs === false ? false : { ...attrs, headColumn: dom.hasAttribute(SAYS) };
			},
		})) as typeof table.parseDOM,
		toDOM: (node: ProseNode) => {
			const [tag, attrs, ...inside] = table.toDOM!(node) as unknown as [string, Record<string, unknown>, ...unknown[]];
			return [tag, node.attrs.headColumn ? { ...attrs, [SAYS]: '' } : attrs, ...inside] as never;
		},
		// The fork's own, the titles with them.
		parseMarkdown: {
			match: table.parseMarkdown.match,
			runner: (state, node, type) => {
				const { align } = node;
				state.openNode(type, { pipeAlign: node.pipeAlign ?? '', delimiter: node.delimiter ?? '', widths: node.widths ?? null, headColumn: Boolean(node.headColumn) } as never);
				state.next((node.children as MarkdownNode[]).map((row, index) => ({ ...row, align, isHeader: index === 0 })) as MarkdownNode[]);
				state.closeNode();
			},
		},
		toMarkdown: {
			match: table.toMarkdown.match,
			runner: (state, node) => {
				if (!node.attrs.headColumn) return table.toMarkdown.runner(state, node);
				const { pipeAlign, delimiter } = node.attrs;
				const widths = node.attrs.widths as number[] | null;
				const align: (string | null)[] = [];
				node.firstChild!.forEach((cell) => void align.push(cell.attrs.alignment));
				state.openNode('table', undefined, {
					align,
					headColumn: true,
					...(pipeAlign ? { pipeAlign } : {}),
					...(delimiter ? { delimiter } : {}),
					...(widths?.length ? { widths: align.map((_, index) => widths[index] ?? widths.at(-1)) } : {}),
				});
				state.next(node.content);
				state.closeNode();
			},
		},
	};
});

/** Tables' title columns read from Markdown and written in it: for every editor that takes Markdown (syntax.ts), after the shades. */
export const tableHeadColumnSyntax: MilkdownPlugin[] = [
	$remark('table-head-column', () => remarkTableHeadColumn as never, { take: true } as never),
	schema,
].flat();

/** 标题列 of the table at `pos` on or off. */
export function toggleHeadColumn(view: EditorView, pos: number): void {
	const table = view.state.doc.nodeAt(pos);
	if (table?.type.name !== 'table') return;
	view.dispatch(undoBoundary(view.state, view.state.tr).setNodeAttribute(pos, 'headColumn', !table.attrs.headColumn));
	view.focus();
}
