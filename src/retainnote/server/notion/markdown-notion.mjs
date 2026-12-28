import { readTitle } from '@blog/document/toggle-title.ts';
import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { ARTICLE_ADDRESS, PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';
import { CALLOUT_KINDS, takeCallout, takeCalloutMarker } from '@blog/markdown/callouts/callouts.mjs';
import { parseArticle } from '@blog/markdown/syntax.mjs';
import { notionLanguage } from './notion-languages.mjs';

/**
 * A page's Markdown as Notion's blocks, the way back of notion-markdown.mjs: what the RetainNote writes as HTML around
 * Markdown (toggles, columns) Notion's own toggles and columns, `> [!TIP]` a callout, a formula an equation, a block
 * only the RetainNote has (a structure, a computation) a code block that keeps its kind in its caption. Its pictures and
 * files go up to Notion (`file`); a page it links to is that page's in Notion when it has been sent there (`page`),
 * else only its words.
 *
 * @typedef {{ type: string, children?: NotionBlock[], [key: string]: any }} NotionBlock
 * @typedef {{
 *   file(path: string): Promise<{ id: string } | null>,
 *   page(slug: string): { id: string, url: string } | null,
 * }} NotionWriting
 */

const MOST = 2000;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|heic)$/iu;
const VIDEO = /\.(?:mp4|mov|webm|m4v|mkv|avi)$/iu;
const AUDIO = /\.(?:mp3|m4a|wav|aac|ogg|oga|flac|opus)$/iu;

/** Rich text's parts, none longer than Notion takes (none for no words). */
function text(content, marks = {}) {
	return (content.match(/[\s\S]{1,2000}/gu) ?? []).map((piece) => ({
		type: 'text',
		text: { content: piece, link: marks.link ? { url: marks.link } : null },
		annotations: { bold: Boolean(marks.bold), italic: Boolean(marks.italic), strikethrough: Boolean(marks.strikethrough), underline: false, code: Boolean(marks.code), color: 'default' },
	}));
}

/** Line breaks Markdown only wraps lines with: none between Chinese characters, a space elsewhere. */
const unwrapped = (value) => value.replace(/([^\x00-\xff])\n(?=[^\x00-\xff])/gu, '$1').replace(/\n/gu, ' ');

/** Where a link of the page goes in Notion: the web as it is, a page sent there; nothing for the rest. */
function linkTarget(url, writing) {
	if (/^(?:https?|mailto):/iu.test(url)) return url;
	const slug = ARTICLE_ADDRESS.exec(url)?.[2];
	return slug ? (writing.page(slug)?.url ?? null) : null;
}

/** Markdown's inline nodes as rich text. */
function inline(nodes = [], writing, marks = {}) {
	const out = [];
	for (const node of nodes) {
		switch (node.type) {
			case 'text':
				out.push(...text(unwrapped(node.value), marks));
				break;
			case 'break':
				out.push(...text('\n', marks));
				break;
			case 'strong':
				out.push(...inline(node.children, writing, { ...marks, bold: true }));
				break;
			case 'emphasis':
				out.push(...inline(node.children, writing, { ...marks, italic: true }));
				break;
			case 'delete':
				out.push(...inline(node.children, writing, { ...marks, strikethrough: true }));
				break;
			case 'inlineCode':
				out.push(...text(node.value, { ...marks, code: true }));
				break;
			case 'inlineMath':
				out.push({ type: 'equation', equation: { expression: node.value } });
				break;
			case 'link': {
				const target = linkTarget(node.url, writing);
				out.push(...inline(node.children, writing, target ? { ...marks, link: target } : marks));
				break;
			}
			case 'image':
				out.push(...text(node.alt ?? '', marks));
				break;
			case 'footnoteReference':
				out.push(...text(`[^${node.label ?? node.identifier}]`, marks));
				break;
			case 'html':
				if (/^<br\s*\/?>$/iu.test(node.value.trim())) out.push(...text('\n', marks));
				else out.push(...text(node.value, marks));
				break;
			default:
				if (node.children) out.push(...inline(node.children, writing, marks));
				else if (typeof node.value === 'string') out.push(...text(node.value, marks));
		}
	}
	// Text after text with the same marks: one part (Notion keeps them apart otherwise).
	const merged = [];
	for (const part of out) {
		const last = merged[merged.length - 1];
		if (last?.type === 'text' && part.type === 'text' && JSON.stringify(last.annotations) === JSON.stringify(part.annotations) && last.text.link?.url === part.text.link?.url && last.text.content.length + part.text.content.length <= MOST) {
			last.text.content += part.text.content;
		} else merged.push(part);
	}
	return merged;
}

const block = (type, value, children) => ({ type, [type]: value, ...(children?.length ? { children } : {}) });

/** The page's own file a link or picture shows (`img/…`, `assets/…`), or null. */
function ownFile(url) {
	if (!url || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/iu.test(url)) return null;
	const path = articlePath(url);
	return path && PUBLISHED_FOLDERS.includes(path.split('/')[0]) ? path : null;
}

/** What Notion shows a file of this name in. */
const fileKind = (path) => (IMAGE.test(path) ? 'image' : /\.pdf$/iu.test(path) ? 'pdf' : VIDEO.test(path) ? 'video' : AUDIO.test(path) ? 'audio' : 'file');

/** A picture's block: one on the web as it is, one of the page's own sent up; null when it could not be. */
async function picture(node, writing) {
	const caption = inline([{ type: 'text', value: node.alt ?? '' }], writing).filter((part) => part.text?.content);
	if (/^https?:/iu.test(node.url)) return block('image', { type: 'external', external: { url: node.url }, caption });
	const path = ownFile(node.url);
	const sent = path ? await writing.file(path) : null;
	return sent ? block(fileKind(path), { type: 'file_upload', file_upload: { id: sent.id }, caption }) : null;
}

/** A picture's size and the like the RetainNote writes right after it (`{width=65%}`): not words of the page. */
const ATTRIBUTES = /^\{[^{}\n]*\}/u;

/** Its words without what the RetainNote writes after a picture (`{width=65%}`). */
const withoutAttributes = (nodes = []) => nodes
	.map((child, index) => (index > 0 && child.type === 'text' && nodes[index - 1].type === 'image' && ATTRIBUTES.test(child.value) ? { ...child, value: child.value.replace(ATTRIBUTES, '') } : child))
	.filter((child) => child.type !== 'text' || child.value);

/** A paragraph that is one link alone: a file of the page, a link to a page. */
async function alone(node, writing) {
	const only = node.children.length === 1 ? node.children[0] : null;
	if (only?.type !== 'link') return null;
	const path = ownFile(only.url);
	if (path) {
		const sent = await writing.file(path);
		if (!sent) return null;
		return block(fileKind(path), { type: 'file_upload', file_upload: { id: sent.id }, caption: inline(only.children, writing) });
	}
	const slug = ARTICLE_ADDRESS.exec(only.url)?.[2];
	const page = slug ? writing.page(slug) : null;
	return page ? block('link_to_page', { type: 'page_id', page_id: page.id }) : null;
}

/** A paragraph with pictures (alone or among its words): the words before each, the picture, the words after (Notion has no picture in a line). */
async function withPictures(node, writing) {
	const out = [];
	let words = [];
	const flush = () => {
		const rich = inline(words, writing);
		if (rich.some((part) => part.type !== 'text' || part.text.content.trim())) out.push(block('paragraph', { rich_text: rich }));
		words = [];
	};
	for (const child of withoutAttributes(node.children)) {
		if (child.type !== 'image') {
			words.push(child);
			continue;
		}
		flush();
		const made = await picture(child, writing);
		if (made) out.push(made);
	}
	flush();
	return out;
}

/** The page's own files linked from these words (`[论文.pdf](./assets/论文.pdf)` in a sentence): each a file block, sent up, to go after them. */
async function linkedFiles(nodes = [], writing) {
	const out = [];
	const seen = new Set();
	const visit = async (each) => {
		for (const node of each) {
			if (node.type === 'link') {
				const path = ownFile(node.url);
				if (path && !seen.has(path)) {
					seen.add(path);
					const sent = await writing.file(path);
					if (sent) out.push(block(fileKind(path), { type: 'file_upload', file_upload: { id: sent.id }, caption: inline(node.children, writing) }));
				}
			} else if (node.children) await visit(node.children);
		}
	};
	await visit(nodes);
	return out;
}

const DETAILS = /^<details(?:\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/iu;
const COLUMNS = /^<div class="columns">\s*<div(?:\s[^>]*)?>$/iu;
const BETWEEN = /^<\/div>\s*<div(?:\s[^>]*)?>$/iu;
const COLUMNS_END = /^<\/div>\s*<\/div>$/iu;
const unescapeHtml = (value) => value.replace(/<[^>]+>/gu, '').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&');

/** A toggle's title, with its formats; one with other HTML in it, its words. */
function titleText(html, writing) {
	const nodes = readTitle(html);
	return nodes ? inline(nodes, writing) : text(unescapeHtml(html).trim());
}

/** Blocks, a toggle's or columns' HTML gathered with what is between. */
async function blocks(nodes = [], writing) {
	const out = [];
	for (let at = 0; at < nodes.length; at += 1) {
		const node = nodes[at];
		if (node.type === 'html') {
			const value = node.value.trim();
			const details = DETAILS.exec(value);
			if (details) {
				let depth = 0;
				let end = at + 1;
				for (; end < nodes.length; end += 1) {
					const inner = nodes[end].type === 'html' ? nodes[end].value.trim() : '';
					if (DETAILS.test(inner)) depth += 1;
					else if (/^<\/details>$/iu.test(inner)) {
						if (!depth) break;
						depth -= 1;
					}
				}
				out.push(block('toggle', { rich_text: titleText(details[1] ?? '', writing) }, await blocks(nodes.slice(at + 1, end), writing)));
				at = end;
				continue;
			}
			if (COLUMNS.test(value)) {
				const columns = [[]];
				let end = at + 1;
				for (; end < nodes.length; end += 1) {
					const inner = nodes[end].type === 'html' ? nodes[end].value.trim() : '';
					if (BETWEEN.test(inner)) columns.push([]);
					else if (COLUMNS_END.test(inner)) break;
					else columns[columns.length - 1].push(nodes[end]);
				}
				const made = [];
				for (const column of columns) {
					const inside = await blocks(column, writing);
					made.push(block('column', {}, inside.length ? inside : [block('paragraph', { rich_text: [] })]));
				}
				out.push(made.length > 1 ? block('column_list', {}, made) : made[0].children.length ? made[0].children[0] : block('paragraph', { rich_text: [] }));
				if (made.length === 1) out.push(...made[0].children.slice(1));
				at = end;
				continue;
			}
		}
		out.push(...(await one(node, writing)));
	}
	return out;
}

/** A list item's or a quote's words (its first paragraph) and the blocks after them. */
async function wordsAndRest(children = [], writing) {
	const [first, ...rest] = children;
	if (first?.type === 'paragraph') {
		const words = withoutAttributes(first.children);
		const pictures = [];
		for (const each of words) if (each.type === 'image') pictures.push(await picture(each, writing));
		return {
			words: inline(words.filter((each) => each.type !== 'image'), writing),
			rest: [...pictures.filter(Boolean), ...(await linkedFiles(first.children, writing)), ...(await blocks(rest, writing))],
		};
	}
	return { words: [], rest: await blocks(children, writing) };
}

async function one(node, writing) {
	switch (node.type) {
		case 'paragraph': {
			if (node.children.some((child) => child.type === 'image')) return [...(await withPictures(node, writing)), ...(await linkedFiles(node.children, writing))];
			const single = await alone(node, writing);
			if (single) return [single];
			return [block('paragraph', { rich_text: inline(node.children, writing) }), ...(await linkedFiles(node.children, writing))];
		}
		case 'heading':
			return [block(`heading_${Math.min(node.depth, 3)}`, { rich_text: inline(node.children, writing) }), ...(await linkedFiles(node.children, writing))];
		case 'thematicBreak':
			return [block('divider', {})];
		case 'code': {
			if (node.lang === 'math') return [block('equation', { expression: node.value })];
			const { language, caption } = notionLanguage(node.lang);
			return [block('code', { rich_text: text(node.value), language, caption: caption ? text(caption) : [] })];
		}
		case 'math':
			return [block('equation', { expression: node.value })];
		case 'blockquote': {
			const quote = structuredClone(node);
			const { icon, color } = takeCallout(structuredClone(node)) ?? {};
			const kind = takeCalloutMarker(quote);
			const { words, rest } = await wordsAndRest(quote.children, writing);
			// Its own icon and colour, where it has them: Notion's nine are the notes'.
			if (kind) return [block('callout', { rich_text: words, icon: icon === 'none' ? null : { type: 'emoji', emoji: icon ?? CALLOUT_KINDS[kind].icon }, ...(color ? { color: `${color}_background` } : {}) }, rest)];
			return [block('quote', { rich_text: words }, rest)];
		}
		case 'list': {
			const items = [];
			for (const item of node.children) {
				const { words, rest } = await wordsAndRest(item.children, writing);
				if (item.checked != null) items.push(block('to_do', { rich_text: words, checked: item.checked }, rest));
				else items.push(block(node.ordered ? 'numbered_list_item' : 'bulleted_list_item', { rich_text: words }, rest));
			}
			return items;
		}
		case 'table': {
			const width = Math.max(1, ...node.children.map((row) => row.children.length));
			const rows = node.children.map((row) => block('table_row', { cells: Array.from({ length: width }, (_, index) => inline(row.children[index]?.children ?? [], writing)) }));
			return [block('table', { table_width: width, has_column_header: true, has_row_header: false }, rows), ...(await linkedFiles(node.children, writing))];
		}
		case 'footnoteDefinition': {
			const { words, rest } = await wordsAndRest(node.children, writing);
			return [block('paragraph', { rich_text: [...text(`[^${node.label ?? node.identifier}]: `), ...words] }), ...rest];
		}
		case 'html':
			return node.value.trim() ? [block('paragraph', { rich_text: text(node.value.trim()) })] : [];
		case 'definition':
		case 'yaml':
			return [];
		default:
			return node.children ? blocks(node.children, writing) : [];
	}
}

/** A page's Markdown body as Notion's blocks (each its `children` beside it, to be sent after it). */
export async function markdownToNotion(markdown, writing) {
	return blocks(parseArticle(markdown).children, writing);
}
