import type { MilkdownPlugin } from '@milkdown/ctx';
import { tableCellSchema, tableHeaderSchema } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode, NodeType } from '@milkdown/prose/model';
import { Plugin, PluginKey, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet } from '@milkdown/prose/view';
import type { MarkdownNode, RemarkPluginRaw } from '@milkdown/transformer';
import { $prose, $remark } from '@milkdown/utils';

import { changedRange } from '../changed-range.ts';

/**
 * 底色 of a table's rows and columns: three grays (the look's only colours), a row's over a column's, as Notion's.
 *
 * In the file, a comment before the table, as its columns' widths are (`<!-- colwidths: … -->`, which stays right before
 * the table): the table itself is GitHub's as ever, and any other Markdown app shows it plain. Counted from 1, the
 * header being row 1:
 *
 *     <!-- tableshades: row 3 light, column 1 dark -->
 *     | 甲 | 乙 |
 *
 * In the editor each cell knows its row's and its column's (`rowShade`, `colShade`), so that they go with a row or a
 * column moved, turned over or taken away. A cell put in since has none: a line's shade is the first its cells have.
 */

export const SHADES = ['light', 'medium', 'dark'] as const;
export type Shade = (typeof SHADES)[number];
export type ShadeAxis = 'row' | 'col';

const isShade = (value: unknown): value is Shade => SHADES.includes(value as Shade);
const shadeOf = (value: unknown): Shade | null => (isShade(value) ? value : null);

/** Each row's and each column's shade, in order. */
export type Shades = { rows: Array<Shade | null>; columns: Array<Shade | null> };

type Shaded = { rowShade?: unknown; colShade?: unknown };

/** The shades of a table of these cells. */
function shadesOfCells(cells: readonly (readonly Shaded[])[]): Shades {
	const width = cells[0]?.length ?? 0;
	return {
		rows: cells.map((row) => shadeOf(row.find((cell) => isShade(cell.rowShade))?.rowShade)),
		columns: Array.from({ length: width }, (_, column) => shadeOf(cells.find((row) => isShade(row[column]?.colShade))?.[column]?.colShade)),
	};
}

export function tableShades(table: ProseNode): Shades {
	const cells: Shaded[][] = [];
	table.forEach((row) => {
		const own: Shaded[] = [];
		row.forEach((cell) => own.push(cell.attrs));
		cells.push(own);
	});
	return shadesOfCells(cells);
}

/** The rows or columns `lines` of the table at `pos` given `shade` (null: none), all their cells. */
export function shadeLines(tr: Transaction, pos: number, axis: ShadeAxis, lines: readonly number[], shade: Shade | null): Transaction {
	const table = tr.doc.nodeAt(pos);
	if (table?.type.spec.tableRole !== 'table') return tr;
	const name = axis === 'row' ? 'rowShade' : 'colShade';
	table.forEach((row, rowOffset, rowIndex) => {
		row.forEach((cell, cellOffset, column) => {
			if (lines.includes(axis === 'row' ? rowIndex : column) && cell.attrs[name] !== shade) tr.setNodeAttribute(pos + 1 + rowOffset + 1 + cellOffset, name, shade);
		});
	});
	return tr;
}

const COMMENT = /^<!--\s*tableshades:\s*((?:row|column)\s+\d+\s+(?:light|medium|dark)(?:\s*,\s*(?:row|column)\s+\d+\s+(?:light|medium|dark))*)\s*-->$/u;

/** The comment that says a table's shades; '' for a table with none. */
export function shadesComment({ rows, columns }: Shades): string {
	const say = (word: string, shades: Array<Shade | null>) => shades.flatMap((shade, index) => (shade ? [`${word} ${index + 1} ${shade}`] : []));
	const said = [...say('row', rows), ...say('column', columns)];
	return said.length ? `<!-- tableshades: ${said.join(', ')} -->` : '';
}

/** What such a comment says; null when it is not one. */
export function readShadesComment(html: string): Array<{ axis: ShadeAxis; index: number; shade: Shade }> | null {
	const found = COMMENT.exec(html.trim());
	return found
		? found[1]!.split(',').map((part) => {
				const [word, at, shade] = part.trim().split(/\s+/u);
				return { axis: word === 'row' ? 'row' : 'col', index: Number(at) - 1, shade: shade as Shade };
			})
		: null;
}

type Tree = { type: string; value?: string; children?: Tree[] } & Shaded;
type Writer = (node: Tree, ...rest: unknown[]) => string;
type Extension = { handlers?: Record<string, Writer | undefined>; extensions?: Extension[] };

/** The HTML a block is, alone (it may be in a paragraph of its own by then). */
function htmlOf(node: Tree | undefined): string {
	const html = node?.type === 'paragraph' && node.children?.length === 1 ? node.children[0] : node;
	return html?.type === 'html' ? String(html.value ?? '') : '';
}

/** Each comment right before a table taken into the table's cells. */
export function takeShades(tree: Tree): void {
	const children = tree.children;
	if (!children) return;
	for (let at = children.length - 1; at >= 0; at -= 1) {
		const node = children[at]!;
		if (node.type !== 'table') {
			takeShades(node);
			continue;
		}
		const shades = readShadesComment(htmlOf(children[at - 1]));
		if (!shades) continue;
		for (const { axis, index, shade } of shades) {
			(node.children ?? []).forEach((row, rowIndex) => {
				(row.children ?? []).forEach((cell, column) => {
					if ((axis === 'row' ? rowIndex : column) !== index) return;
					if (axis === 'row') cell.rowShade = shade;
					else cell.colShade = shade;
				});
			});
		}
		children.splice(at - 1, 1);
		at -= 1;
	}
}

/** What writes a table already (GitHub's, the fork's with its widths): the last one given. */
function tableWriter(extensions: readonly Extension[]): Writer | undefined {
	let found: Writer | undefined;
	for (const each of extensions) found = each.handlers?.table ?? tableWriter(each.extensions ?? []) ?? found;
	return found;
}

/** Reads the comment into the table after it, and writes it before the table. Given after GitHub's tables. */
export function remarkTableShades(this: { data(): unknown }) {
	const data = this.data() as { toMarkdownExtensions?: Extension[] };
	const extensions = (data.toMarkdownExtensions ??= []);
	const write = tableWriter(extensions);
	if (write) {
		extensions.push({
			handlers: {
				table(node, ...rest) {
					const comment = shadesComment(shadesOfCells((node.children ?? []).map((row) => row.children ?? [])));
					const table = write(node, ...rest);
					return comment ? `${comment}\n${table}` : table;
				},
			},
		});
	}
	return takeShades;
}

const shadeAttrs = (attrs: ProseNode['attrs']) => ({ ...(isShade(attrs.rowShade) ? { rowShade: attrs.rowShade } : {}), ...(isShade(attrs.colShade) ? { colShade: attrs.colShade } : {}) });

/** A cell that knows its shades: read, written, and gone with a copy. */
function shadedCell(schema: typeof tableCellSchema, header: boolean) {
	return schema.extendSchema((before) => (ctx) => {
		const cell = before(ctx);
		return {
			...cell,
			attrs: { ...cell.attrs, rowShade: { default: null }, colShade: { default: null } },
			parseDOM: cell.parseDOM?.map((rule) => ({
				...rule,
				getAttrs: (dom: HTMLElement) => {
					const attrs = rule.getAttrs ? rule.getAttrs(dom as never) : {};
					return attrs === false ? false : { ...attrs, rowShade: shadeOf(dom.dataset.rowShade), colShade: shadeOf(dom.dataset.colShade) };
				},
			})) as typeof cell.parseDOM,
			toDOM: (node: ProseNode) => {
				const [tag, attrs, ...inside] = cell.toDOM!(node) as unknown as [string, Record<string, unknown>, ...unknown[]];
				const { rowShade, colShade } = shadeAttrs(node.attrs);
				return [tag, { ...attrs, ...(rowShade ? { 'data-row-shade': rowShade } : {}), ...(colShade ? { 'data-col-shade': colShade } : {}) }, ...inside] as never;
			},
			// The fork's own, the shades with it.
			parseMarkdown: {
				match: cell.parseMarkdown.match,
				runner: (state, node, type) => {
					state
						.openNode(type, { alignment: node.align as string, ...shadeAttrs(node) })
						.openNode(state.schema.nodes.paragraph as NodeType)
						.next(node.children as MarkdownNode[])
						.closeNode()
						.closeNode();
				},
			},
			toMarkdown: {
				match: (node: ProseNode) => node.type.name === (header ? 'table_header' : 'table_cell'),
				runner: (state, node) => {
					state.openNode('tableCell', undefined, shadeAttrs(node.attrs));
					// An empty paragraph in it: an empty cell, not the `<br />` one is elsewhere.
					if (node.childCount !== 1 || node.firstChild!.content.size) state.next(node.content);
					state.closeNode();
				},
			},
		};
	});
}

/** Tables' shades read from Markdown and written in it: for every editor that takes Markdown (syntax.ts). */
export const tableShadesSyntax: MilkdownPlugin[] = [
	$remark('table-shades', () => remarkTableShades as unknown as RemarkPluginRaw<unknown>),
	shadedCell(tableCellSchema, false),
	shadedCell(tableHeaderSchema as unknown as typeof tableCellSchema, true),
].flat();

/** Each cell of the tables between `from` and `to` that is shaded (its row's shade, or its column's) or in a title column (table-head-column.ts). */
function shaded(doc: ProseNode, from: number, to: number): Decoration[] {
	const found: Decoration[] = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.spec.tableRole !== 'table') return !node.isTextblock;
		const { rows, columns } = tableShades(node);
		const titles = Boolean(node.attrs.headColumn);
		if (titles || rows.some(Boolean) || columns.some(Boolean)) {
			node.forEach((row, rowOffset, rowIndex) => {
				row.forEach((cell, cellOffset, column) => {
					const shade = rows[rowIndex] ?? columns[column];
					const at = pos + 1 + rowOffset + 1 + cellOffset;
					if (titles && !column) found.push(Decoration.node(at, at + cell.nodeSize, { class: 'is-head-column' }));
					if (shade) found.push(Decoration.node(at, at + cell.nodeSize, { class: `is-shade-${shade}` }));
				});
			});
		}
		return false;
	});
	return found;
}

const key = new PluginKey<DecorationSet>('table-shades');

/** The shades shown (`is-shade-light`… on the cells); looked for again only in the blocks an edit changed. */
export const tableShadesShown = $prose(
	() =>
		new Plugin<DecorationSet>({
			key,
			state: {
				init: (_, state) => DecorationSet.create(state.doc, shaded(state.doc, 0, state.doc.content.size)),
				apply(tr, set, before) {
					if (!tr.docChanged) return set;
					const mapped = set.map(tr.mapping, tr.doc);
					const range = changedRange(before.doc, tr.doc);
					if (!range) return mapped;
					const $from = tr.doc.resolve(range.from);
					const $to = tr.doc.resolve(Math.min(range.toAfter, tr.doc.content.size));
					const from = $from.depth ? $from.before(1) : range.from;
					const to = $to.depth ? $to.after(1) : $to.pos;
					const stale = mapped.find(from, to).filter((decoration) => decoration.from < to && decoration.to > from);
					return mapped.remove(stale).add(tr.doc, shaded(tr.doc, from, to));
				},
			},
			props: { decorations: (state) => key.getState(state) },
		}),
);
