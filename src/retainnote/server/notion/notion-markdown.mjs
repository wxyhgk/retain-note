import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { referenceText } from '@blog/database/blocks.mjs';
import { fenceOfNotion } from './notion-languages.mjs';

/**
 * A Notion page's blocks as the RetainNote's Markdown: paragraphs, headings, lists and to-dos, quotes, callouts
 * (`> [!TIP]`), toggles (`<details>`), columns (`<div class="columns">`), code, formulas, tables, dividers; its pictures
 * and files kept in the page's own folder (`files`), its sub-pages and databases made pages under it (`childPage`,
 * `childDatabase`), links to other pages pointed at theirs here when they have one (`page`). What has nothing of its
 * own here (a bookmark, an embed) is its link; what is only Notion's (a table of contents, a breadcrumb) is left out.
 *
 * @typedef {{ id: string, type: string, has_children?: boolean, children?: NotionBlock[], [key: string]: any }} NotionBlock
 * @typedef {{
 *   file(url: string, name: string, kind: 'image' | 'file'): Promise<string | null>,
 *   childPage(block: NotionBlock): Promise<{ slug: string, title: string } | null>,
 *   childDatabase(block: NotionBlock): Promise<{ slug: string, title: string } | null>,
 *   page(id: string, options?: { known?: boolean }): Promise<{ href: string, title: string } | null>,
 * }} NotionReading
 */

const CALLOUTS = { '💡': 'TIP', '⚠️': 'WARNING', '⚠': 'WARNING', '❗': 'IMPORTANT', '❗️': 'IMPORTANT', '🛑': 'CAUTION', 'ℹ️': 'NOTE', 'ℹ': 'NOTE' };
/** A callout's marker, kept as words the writer of Markdown leaves alone and put back as it is after. */
const calloutWord = (kind) => `RETAINNOTECALLOUT${kind}X`;

const stringifier = unified()
	.use(remarkStringify, { bullet: '-', emphasis: '*', strong: '*', fence: '`', fences: true, rule: '-', listItemIndent: 'one', incrementListMarker: true })
	.use(articleSyntax);

/** Text the page shows as it is, safe in HTML (a toggle's title). */
const escapeHtml = (text) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');

/** The page a Notion address is of (`https://www.notion.so/Title-<32 hex>`), as an id; null for other addresses. */
export function notionPageId(href) {
	const match = /^https:\/\/(?:www\.)?notion\.so\/(?:[^?#]*?[-/])?([0-9a-f]{32})(?:[?#]|$)/iu.exec(href);
	if (!match) return null;
	const hex = match[1].toLowerCase();
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A rich text's words, without how they are marked. */
export function plainText(richText = []) {
	return richText.map((part) => part.plain_text ?? part.text?.content ?? '').join('');
}

/** Rich text as Markdown's inline nodes. */
async function inline(richText = [], reading) {
	const nodes = [];
	for (const part of richText) {
		const words = part.plain_text ?? part.text?.content ?? '';
		const marks = part.annotations ?? {};
		if (part.type === 'equation') {
			nodes.push({ type: 'inlineMath', value: part.equation?.expression ?? words });
			continue;
		}
		let href = part.text?.link?.url ?? part.href ?? null;
		if (part.type === 'mention' && part.mention?.type === 'page') {
			const found = await reading.page(part.mention.page.id);
			href = found?.href ?? href;
		} else if (part.type === 'mention' && part.mention?.type !== 'link_preview' && part.mention?.type !== 'link_mention') href = null;
		else if (href) {
			// A link to a page of the workspace: to that page here, when it is one.
			const id = notionPageId(href);
			const found = id ? await reading.page(id, { known: true }) : null;
			if (found) href = found.href;
		}
		let made;
		if (marks.code) made = [{ type: 'inlineCode', value: words }];
		else {
			made = [];
			words.split('\n').forEach((line, index) => {
				if (index) made.push({ type: 'break' });
				if (line) made.push({ type: 'text', value: line });
			});
			if (marks.strikethrough) made = [{ type: 'delete', children: made }];
			if (marks.italic) made = [{ type: 'emphasis', children: made }];
			if (marks.bold) made = [{ type: 'strong', children: made }];
		}
		if (href && !href.startsWith('#')) made = [{ type: 'link', url: href, children: made }];
		nodes.push(...made);
	}
	return nodes;
}

const html = (value) => ({ type: 'html', value });
const paragraph = (children) => ({ type: 'paragraph', children });
const linkLine = (url, words) => paragraph([{ type: 'link', url, children: [{ type: 'text', value: words }] }]);
const fileName = (url) => {
	try {
		return decodeURIComponent(new URL(url).pathname.split('/').pop() || 'file');
	} catch {
		return 'file';
	}
};

/** A block's own media (a picture, a file): where it is, its caption, its name. */
function media(block) {
	const value = block[block.type] ?? {};
	const url = value.type === 'external' ? value.external?.url : value.file?.url;
	return { url: url ?? '', hosted: value.type === 'file', caption: plainText(value.caption), name: value.name || (url ? fileName(url) : '') };
}

/** Blocks as mdast blocks: lists gathered from the items one after another. */
async function blocks(list = [], reading) {
	const out = [];
	for (const block of list) {
		const made = await one(block, reading);
		for (const node of made) {
			const last = out[out.length - 1];
			if (node.type === 'list' && last?.type === 'list' && last.ordered === node.ordered && (last.children[0].checked == null) === (node.children[0].checked == null)) last.children.push(...node.children);
			else out.push(node);
		}
	}
	return out;
}

async function one(block, reading) {
	const value = block[block.type] ?? {};
	const children = () => blocks(block.children, reading);
	switch (block.type) {
		case 'paragraph': {
			const words = await inline(value.rich_text, reading);
			return [...(words.length ? [paragraph(words)] : []), ...(await children())];
		}
		case 'heading_1':
		case 'heading_2':
		case 'heading_3': {
			const depth = Number(block.type.slice(-1));
			if (value.is_toggleable) return toggle(plainText(value.rich_text), await children());
			return [{ type: 'heading', depth, children: await inline(value.rich_text, reading) }];
		}
		case 'bulleted_list_item':
		case 'numbered_list_item':
		case 'to_do': {
			const item = { type: 'listItem', spread: false, checked: block.type === 'to_do' ? Boolean(value.checked) : null, children: [paragraph(await inline(value.rich_text, reading)), ...(await children())] };
			return [{ type: 'list', ordered: block.type === 'numbered_list_item', start: 1, spread: false, children: [item] }];
		}
		case 'toggle':
			return toggle(plainText(value.rich_text), await children());
		case 'quote':
			return [{ type: 'blockquote', children: [paragraph(await inline(value.rich_text, reading)), ...(await children())] }];
		case 'callout': {
			const kind = CALLOUTS[value.icon?.emoji] ?? 'NOTE';
			const words = await inline(value.rich_text, reading);
			// `[!TIP]` on its own line, the words on the next ones.
			return [{ type: 'blockquote', children: [paragraph([{ type: 'text', value: `${calloutWord(kind)}${words.length ? '\n' : ''}` }, ...words]), ...(await children())] }];
		}
		case 'code':
			return [{ type: 'code', lang: fenceOfNotion(value.language, plainText(value.caption)) || null, value: plainText(value.rich_text) }];
		case 'equation':
			return [{ type: 'math', value: value.expression ?? '' }];
		case 'divider':
			return [{ type: 'thematicBreak' }];
		case 'image': {
			const { url, hosted, caption, name } = media(block);
			const kept = hosted ? await reading.file(url, name, 'image') : url;
			return kept ? [paragraph([{ type: 'image', url: kept, alt: caption || name.replace(/\.[^.]+$/u, '') }])] : [];
		}
		case 'file':
		case 'pdf':
		case 'video':
		case 'audio': {
			const { url, hosted, caption, name } = media(block);
			const kept = hosted ? await reading.file(url, name, 'file') : url;
			return kept ? [linkLine(kept, caption || name || kept)] : [];
		}
		case 'bookmark':
		case 'embed':
		case 'link_preview': {
			const url = value.url ?? '';
			return url ? [linkLine(url, plainText(value.caption) || url)] : [];
		}
		case 'table': {
			const rows = [];
			for (const row of block.children ?? []) {
				if (row.type !== 'table_row') continue;
				const cells = [];
				for (const cell of row.table_row.cells ?? []) cells.push({ type: 'tableCell', children: await inline(cell, reading) });
				rows.push({ type: 'tableRow', children: cells });
			}
			return rows.length ? [{ type: 'table', align: [], children: rows }] : [];
		}
		case 'column_list': {
			const columns = (block.children ?? []).filter((column) => column.type === 'column');
			if (!columns.length) return [];
			const out = [html('<div class="columns">\n<div>')];
			for (const [index, column] of columns.entries()) {
				if (index) out.push(html('</div>\n<div>'));
				out.push(...(await blocks(column.children, reading)));
			}
			out.push(html('</div>\n</div>'));
			return out;
		}
		case 'column':
		case 'synced_block':
			return children();
		case 'child_page': {
			const made = await reading.childPage(block);
			return made ? [linkLine(`/blog/${made.slug}/`, made.title)] : [];
		}
		case 'child_database': {
			const made = await reading.childDatabase(block);
			return made ? [{ type: 'code', lang: 'database', value: referenceText(made.slug) }] : [];
		}
		case 'link_to_page': {
			const id = value.page_id ?? value.database_id;
			const found = id ? await reading.page(id) : null;
			return found ? [linkLine(found.href, found.title)] : [];
		}
		default:
			// A table of contents, a breadcrumb, a button, what the API cannot read: Notion's own.
			return block.has_children ? children() : [];
	}
}

/** A toggle: `<details>`, its title, what is in it. */
function toggle(title, inside) {
	return [html(`<details>\n<summary>${escapeHtml(title)}</summary>`), ...inside, html('</details>')];
}

/** A page's blocks (each with its `children` read) as the RetainNote's Markdown. */
export async function notionToMarkdown(list, reading) {
	const tree = { type: 'root', children: await blocks(list, reading) };
	const text = stringifier.stringify(tree);
	return text.replace(/RETAINNOTECALLOUT(NOTE|TIP|IMPORTANT|WARNING|CAUTION)X/gu, '[!$1]').trim();
}
