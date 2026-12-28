import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { parserCtx } from '@milkdown/kit/core';
import { Fragment, Slice, type Mark } from '@milkdown/prose/model';
import { Plugin, TextSelection, type Transaction } from '@milkdown/prose/state';
import { TableMap } from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { ARTICLE_ADDRESS, articleAddress } from '@blog/markdown/articles/rules.mjs';
import type { ArticleLinkHost } from './article-links.ts';
import { offerLinkTargets, type LinkTarget } from './link-embeds.ts';
import { formulasAsText } from '@blog/editor-kit/math/formula-paste.ts';
import { wordListsAsLists } from '@blog/editor-kit/word-paste.ts';
import { caretPastPastedBlocksPlugin } from '@blog/editor-kit/blocks/caret-past-pasted.ts';
import { readCopied } from '@blog/editor-kit/clipboard/copied.ts';
import { pasteFitPlugins } from '@blog/editor-kit/clipboard/plugins.ts';
import { MARKDOWN, blocksInPlace, markdownAsHtml, pasteMarkdown, pastedTable, tableMarkdown } from '@blog/editor-kit/text-paste.ts';

/**
 * Pasting an address, as Notion takes it:
 * - over selected text, the text becomes a link to it;
 * - on its own, it comes in as a link (its own text); alone on its line, a
 *   menu under it offers what the plugins make of it (a video's player, a
 *   bookmark's card: link-embeds.ts);
 * - an address of one of the blog's articles (`/blog/slug/`, or the whole
 *   address on this site) comes in as a link titled as the article, to its
 *   address on the blog: `[标题](/blog/slug/)`.
 * And columns copied as plain text (from a terminal, or a sheet that gave no
 * HTML): lines of cells between tabs, as many on each line, come in as a
 * table, the first line its header.
 * As SiYuan takes them: formulas copied from a page (drawn by KaTeX or
 * MathJax, or MathML, as on Wikipedia) come in as formulas, from the source
 * the page keeps beside them; and Markdown that a chat app put on the
 * clipboard as bare HTML (its marks as text) comes in as Markdown.
 * Cells pasted into a table (from a table, a sheet, columns of text), as SiYuan takes them: from the cell the
 * caret is in, each cell's text in place of what it held, as far as the table goes (it is not made larger, not split,
 * as the clipboard's own handling did, a table in the middle of it).
 * Anything else pastes as it did.
 */

/** What the paste needs from the RetainNote around the editor. */
export type SmartPasteHost = Pick<ArticleLinkHost, 'articleTitle'> & {
	/** What the plugins make of an address (link-embeds.ts). */
	links?: () => readonly LinkTarget[];
};

/** The one address the clipboard holds, if that is all it holds. */
function pastedAddress(text: string): string | null {
	const trimmed = text.trim();
	if (!trimmed || /\s/u.test(trimmed)) return null;
	if (/^https?:\/\/[^\s/]+\.[^\s]+$/iu.test(trimmed) || /^https?:\/\/localhost(?::\d+)?\//iu.test(trimmed)) return trimmed;
	return ARTICLE_ADDRESS.test(trimmed) ? trimmed : null;
}

/** An address of one of the blog's articles, as the blog's own path (`/blog/slug/#…`); null for one elsewhere. */
export function ownArticlePath(address: string, origins: string[]): string | null {
	let path = address;
	if (/^https?:/iu.test(address)) {
		let url: URL;
		try {
			url = new URL(address);
		} catch {
			return null;
		}
		if (!origins.includes(url.origin)) return null;
		// 复制链接 (pages/page-menu.ts): the RetainNote's own address of a page.
		const slug = /^\/retainnote\/?$/u.test(url.pathname) && url.searchParams.get('article');
		if (slug) return articleAddress(url.searchParams.get('kind') ?? 'blog', slug);
		path = `${url.pathname}${url.search}${url.hash}`;
		try {
			// As it is read: /wiki/slug/#一节, not #%E4%B8%80….
			path = decodeURI(path);
		} catch {
			// Not valid percent-encoding: kept as it came.
		}
	}
	return ARTICLE_ADDRESS.test(path) ? path : null;
}

/** The sites whose addresses are this blog's: where the RetainNote runs, and where the blog is published. */
function ownOrigins(): string[] {
	const origins = [window.location.origin];
	const site = (import.meta.env as { SITE?: string }).SITE;
	if (site) {
		try {
			origins.push(new URL(site).origin);
		} catch {
			// No published address: only this one.
		}
	}
	return origins;
}

/** The cells of the clipboard: an HTML table's, or columns of text (one line of them too); null for none. */
export function clipboardCells(html: string, text: string): string[][] | null {
	if (/<table[\s>]/iu.test(html)) {
		const page = new DOMParser().parseFromString(html, 'text/html');
		const rows = [...page.querySelectorAll('tr')].map((row) => [...row.querySelectorAll('th, td')].map((cell) => (cell.textContent ?? '').replace(/\s+/gu, ' ').trim()));
		return rows.some((row) => row.length) ? rows : null;
	}
	const lines = text.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '').split('\n');
	return lines.some((line) => line.includes('\t')) ? lines.map((line) => line.split('\t')) : null;
}

/**
 * Cells copied here (rows of a table, selected as cells), as they are: bold, links and formulas kept, which their text
 * alone loses (`$x^2$` pasted as `x2`). Null for anything else, and for cells with files of another page: their text.
 */
function ownCells(view: EditorView, data: DataTransfer): Fragment[][] | null {
	const copied = readCopied(data);
	if (!copied?.slice || copied.files?.length) return null;
	try {
		let { content } = Slice.fromJSON(view.state.schema, copied.slice as Parameters<typeof Slice.fromJSON>[1]);
		if (content.childCount === 1 && content.firstChild!.type.spec.tableRole === 'table') content = content.firstChild!.content;
		const rows: Fragment[][] = [];
		let cells = content.childCount > 0;
		content.forEach((row) => {
			if (row.type.spec.tableRole !== 'row') cells = false;
			const own: Fragment[] = [];
			row.forEach((cell) => own.push(cell.content));
			rows.push(own);
		});
		return cells ? rows : null;
	} catch {
		// Of another editor (another schema): their text.
		return null;
	}
}

/** `rows` put into the cells of the table the caret is in, from its cell on; false when it is in none. */
function pasteIntoCells(view: EditorView, rows: Array<Array<string | Fragment>>): boolean {
	const { $from } = view.state.selection;
	let cellDepth = -1;
	let tableDepth = -1;
	for (let depth = $from.depth; depth > 0; depth--) {
		const role = $from.node(depth).type.spec.tableRole;
		if (cellDepth < 0 && (role === 'cell' || role === 'header_cell')) cellDepth = depth;
		if (role === 'table') {
			tableDepth = depth;
			break;
		}
	}
	if (cellDepth < 0 || tableDepth < 0) return false;
	const table = $from.node(tableDepth);
	const start = $from.start(tableDepth);
	const map = TableMap.get(table);
	const at = map.findCell($from.before(cellDepth) - start);
	const { schema } = view.state;
	const edits: Array<{ from: number; to: number; put: string | Fragment; cell: number }> = [];
	rows.forEach((row, down) => {
		const y = at.top + down;
		if (y >= map.height) return;
		row.forEach((put, across) => {
			const x = at.left + across;
			if (x >= map.width) return;
			const pos = map.map[y * map.width + x]!;
			const cell = table.nodeAt(pos)!;
			edits.push({ from: start + pos + 1, to: start + pos + cell.nodeSize - 1, put, cell: start + pos });
		});
	});
	if (!edits.length) return false;
	// From the last back, so that what is put in does not move where the others go.
	let tr: Transaction = view.state.tr;
	for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
		tr = tr.replaceWith(edit.from, edit.to, typeof edit.put === 'string' ? schema.nodes.paragraph!.create(null, edit.put ? schema.text(edit.put) : null) : edit.put);
	}
	// The caret where it was: in the cell it pasted from, at the end of what went in.
	const first = tr.mapping.map(edits[0]!.cell);
	tr = tr.setSelection(TextSelection.near(tr.doc.resolve(first + 1 + tr.doc.nodeAt(first)!.content.size), -1));
	view.dispatch(tr.scrollIntoView());
	return true;
}

function pasteTable(ctx: Ctx, view: EditorView, rows: string[][]): boolean {
	const { $from } = view.state.selection;
	for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.spec.tableRole) return false;
	const doc = ctx.get(parserCtx)(tableMarkdown(rows));
	if (!doc) return false;
	view.dispatch(blocksInPlace(view, doc.content).scrollIntoView());
	return true;
}

function paste(ctx: Ctx, view: EditorView, event: ClipboardEvent, host: SmartPasteHost): boolean {
	const clipboard = event.clipboardData;
	const link = view.state.schema.marks.link;
	if (!clipboard || !link) return false;
	const { selection } = view.state;
	const { $from } = selection;
	const cells = clipboardCells(clipboard.getData('text/html'), clipboard.getData('text/plain'));
	if (cells && pasteIntoCells(view, ownCells(view, clipboard) ?? cells)) {
		event.preventDefault();
		return true;
	}
	if ($from.parent.type.spec.code || !$from.parent.isTextblock || $from.marks().some((mark) => mark.type.spec.code)) return false;
	const rows = clipboard.getData('text/html') ? null : pastedTable(clipboard.getData('text/plain'));
	if (rows && pasteTable(ctx, view, rows)) {
		event.preventDefault();
		return true;
	}
	// Markdown as plain text on an empty line (a table, a list): its blocks in the line's place, not after it.
	const onEmptyLine = selection.empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0;
	const plainMarkdown = !clipboard.getData('text/html') && onEmptyLine && MARKDOWN.test(clipboard.getData('text/plain'));
	if ((plainMarkdown || markdownAsHtml(clipboard.getData('text/html'), clipboard.getData('text/plain'))) && pasteMarkdown(ctx.get(parserCtx), view, clipboard.getData('text/plain'))) {
		event.preventDefault();
		return true;
	}
	// Blocks the editor copied (a video's, whose line is its address): not an address pasted.
	if (/data-pm-slice/u.test(clipboard.getData('text/html'))) return false;
	const address = pastedAddress(clipboard.getData('text/plain'));
	if (!address) return false;
	const own = ownArticlePath(address, ownOrigins());
	const href = own ?? address;
	const make = (): Mark => link.create({ href, title: null });
	let tr = view.state.tr;
	if (!selection.empty && selection instanceof TextSelection && $from.sameParent(selection.$to)) {
		tr = tr.addMark(selection.from, selection.to, make());
	} else if (selection.empty) {
		// Alone on its line: offered as what it may become, once in.
		const alone = !own && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0;
		if (alone) {
			const at = $from.before();
			queueMicrotask(() => offerLinkTargets(view, at, href, host.links?.() ?? [], (markdown) => ctx.get(parserCtx)(markdown)));
		}
		const slug = own ? ARTICLE_ADDRESS.exec(own)?.[2] : undefined;
		const text = (slug && host.articleTitle(slug)) || address;
		tr = tr.insert(selection.from, view.state.schema.text(text, [make()]));
		// Typing on after the link is not more of it.
		tr = tr.setSelection(TextSelection.create(tr.doc, selection.from + text.length)).removeStoredMark(link);
	} else {
		return false;
	}
	event.preventDefault();
	view.dispatch(tr.scrollIntoView());
	return true;
}

export { formulasAsText, markdownAsHtml, pastedTable, tableMarkdown };

export function smartPastePlugins(host: SmartPasteHost): MilkdownPlugin[] {
	// On the DOM event, ahead of the clipboard's own handling, which would put the address in place of the text.
	const plugin = $prose(
		(ctx) =>
			new Plugin({
				props: {
					handleDOMEvents: { paste: (view, event) => paste(ctx, view, event, host) },
					transformPastedHTML: (html) => wordListsAsLists(formulasAsText(html)),
				},
			}),
	);
	// A table or code ending what is pasted (here, by the clipboard's own handling): the caret on after it.
	// In a table's cell, in a heading, and at the ends of what is pasted: fitted to where it goes (clipboard/fit.ts).
	return [plugin, caretPastPastedBlocksPlugin, pasteFitPlugins].flat();
}
