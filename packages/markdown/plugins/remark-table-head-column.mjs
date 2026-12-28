import { defaultHandlers } from 'mdast-util-to-markdown';

/**
 * 标题列: a table whose first column is titles too, as its first row is. Markdown's tables have none, so a comment before
 * the table says it, as its shades and widths are said (editor-kit/blocks/table-shades.ts); before those, when it has
 * them. The table itself is GitHub's as ever:
 *
 *     <!-- tablehead: column -->
 *     | 方法 | 能量 |
 *
 * On the blog the first cell of each row is `<th scope="row">`. `take`: the comment taken out of what is read (the
 * editor's: it writes it again); without it, left where it is, a block of the file as any comment.
 */

const COMMENT = /^<!--\s*tablehead:\s*column\s*-->$/u;
const TABLE_COMMENT = /^<!--\s*(?:tablehead|tableshades|colwidths):[^>]*-->$/u;
export const TABLE_HEAD_COLUMN = '<!-- tablehead: column -->';

function read(node, take) {
	const { children } = node;
	if (!Array.isArray(children)) return;
	for (let at = children.length - 1; at >= 0; at -= 1) {
		const table = children[at];
		if (table.type !== 'table') {
			read(table, take);
			continue;
		}
		let from = at - 1;
		while (from >= 0 && children[from].type === 'html' && TABLE_COMMENT.test(children[from].value.trim()) && !COMMENT.test(children[from].value.trim())) from -= 1;
		if (children[from]?.type !== 'html' || !COMMENT.test(children[from].value.trim())) continue;
		table.headColumn = true;
		for (const row of table.children.slice(1)) {
			const cell = row.children[0];
			// As its words were: a browser centres a <th> that says nothing.
			if (cell) cell.data = { ...cell.data, hName: 'th', hProperties: { scope: 'row', ...(table.align?.[0] ? {} : { align: 'left' }) } };
		}
		if (!take) continue;
		children.splice(from, 1);
		at -= 1;
	}
}

/** What writes a table already (GitHub's, the fork's with its widths, its shades): the last one given. */
function tableWriter(extensions) {
	let found;
	for (const each of extensions) found = each?.handlers?.table ?? tableWriter(each?.extensions ?? []) ?? found;
	return found;
}

/** Given after GitHub's tables, and after what else writes them. */
export default function remarkTableHeadColumn({ take = false } = {}) {
	const data = this.data();
	const writers = (data.toMarkdownExtensions ??= []);
	const write = tableWriter(writers) ?? defaultHandlers.table;
	if (take && write) {
		writers.push({
			handlers: {
				table(node, ...rest) {
					const table = write(node, ...rest);
					return node.headColumn ? `${TABLE_HEAD_COLUMN}\n${table}` : table;
				},
			},
		});
	}
	(data.fromMarkdownExtensions ??= []).push({ transforms: [(tree) => read(tree, take)] });
}
