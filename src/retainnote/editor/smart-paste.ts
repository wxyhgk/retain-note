import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { parserCtx } from '@milkdown/kit/core';
import { Slice, type Fragment, type Mark } from '@milkdown/prose/model';
import { Plugin, TextSelection, type Transaction } from '@milkdown/prose/state';
import { TableMap } from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import type { ArticleLinkHost } from './article-links.ts';
import { offerLinkTargets, type LinkTarget } from './link-embeds.ts';
import { FORMULA_BLOCK_ATTRIBUTE } from '@blog/editor-kit/math/formula-copy.ts';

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

/** Plain text that is columns: two lines or more, each with as many cells between tabs, two or more. */
export function pastedTable(text: string): string[][] | null {
	const lines = text.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '').split('\n');
	if (lines.length < 2) return null;
	const rows = lines.map((line) => line.split('\t'));
	const width = rows[0]!.length;
	if (width < 2 || rows.some((row) => row.length !== width)) return null;
	return rows;
}

/** The rows as a Markdown table, the first its header. */
export function tableMarkdown(rows: string[][]): string {
	const line = (cells: string[]) => `| ${cells.map((cell) => cell.trim().replaceAll('|', '\\|')).join(' | ')} |`;
	return [line(rows[0]!), line(rows[0]!.map(() => '---')), ...rows.slice(1).map(line)].join('\n');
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

/** `rows` put into the cells of the table the caret is in, from its cell on; false when it is in none. */
function pasteIntoCells(view: EditorView, rows: string[][]): boolean {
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
	const edits: Array<{ from: number; to: number; text: string; cell: number }> = [];
	rows.forEach((row, down) => {
		const y = at.top + down;
		if (y >= map.height) return;
		row.forEach((text, across) => {
			const x = at.left + across;
			if (x >= map.width) return;
			const pos = map.map[y * map.width + x]!;
			const cell = table.nodeAt(pos)!;
			edits.push({ from: start + pos + 1, to: start + pos + cell.nodeSize - 1, text, cell: start + pos });
		});
	});
	if (!edits.length) return false;
	// From the last back, so that what is put in does not move where the others go.
	let tr: Transaction = view.state.tr;
	for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
		const paragraph = schema.nodes.paragraph!.create(null, edit.text ? schema.text(edit.text) : null);
		tr = tr.replaceWith(edit.from, edit.to, paragraph);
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

/**
 * Blocks pasted where the caret is: on an empty line, in its place (SiYuan's), not after it, the empty line left
 * above them (written `<br />`); else as the clipboard's own handling puts them.
 */
function blocksInPlace(view: EditorView, content: Fragment): Transaction {
	const { selection } = view.state;
	const { $from } = selection;
	if (selection.empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
		const tr = view.state.tr.replaceWith($from.before(), $from.after(), content);
		return tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map($from.before()) + content.size), -1));
	}
	return view.state.tr.replaceSelection(new Slice(content, 0, 0));
}

/** What marks Markdown in plain text: a heading, a list, a quote, a fence, a table row, bold, a formula. */
const MARKDOWN = /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|```|\|.*\|\s*$)|\*\*[^*\n]+\*\*|\$[^$\n]+\$/mu;
/** HTML that says what its text is (headings, lists, emphasis, links, …), not just lines of it. */
const SHAPED_HTML = /<(?:h[1-6]|ul|ol|li|table|pre|code|strong|b|em|i|a|blockquote|img|math)[\s>]/iu;

/**
 * Whether the clipboard's HTML is Markdown as text: unshaped HTML (lines in
 * `<p>`s, `<div>`s, `<br>`s, maybe a `<span>` of style) round text that has
 * Markdown's marks. Pasted as the HTML, the marks would be text.
 */
export function markdownAsHtml(html: string, text: string): boolean {
	return Boolean(html) && Boolean(text.trim()) && !SHAPED_HTML.test(html) && MARKDOWN.test(text);
}

function pasteMarkdown(ctx: Ctx, view: EditorView, text: string): boolean {
	const doc = ctx.get(parserCtx)(text);
	if (!doc || typeof doc === 'string' || !doc.childCount) return false;
	// One line of text joins the line it is pasted into.
	const inline = doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph';
	view.dispatch((inline ? view.state.tr.replaceSelection(new Slice(doc.content, 1, 1)) : blocksInPlace(view, doc.content)).scrollIntoView());
	return true;
}

/**
 * A page's formulas as `$…$` and `$$…$$` text, which the paste then makes
 * formulas of (as typed ones are): KaTeX's and MathML's TeX annotation,
 * MathJax's source script, the `alttext` Wikipedia gives its MathML. What
 * draws them goes.
 */
export function formulasAsText(html: string): string {
	if (!/katex|math\/tex|<math|mwe-math/iu.test(html)) return html;
	const page = new DOMParser().parseFromString(html, 'text/html');
	const write = (holder: Element, tex: string, display: boolean) =>
		holder.replaceWith(page.createTextNode(display ? `$$${tex}$$` : `$${tex}$`));
	const annotation = (root: Element) => root.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
	// Copied from the editor (formula-copy.ts): a formula block as its code block again, its TeX from the MathML's
	// alttext; an inline formula's own element is read as it is (its TeX in data-value), its MathML let go.
	for (const holder of [...page.querySelectorAll(`[${FORMULA_BLOCK_ATTRIBUTE}]`)]) {
		const pre = page.createElement('pre');
		for (const { name, value } of [...holder.attributes]) if (name !== FORMULA_BLOCK_ATTRIBUTE) pre.setAttribute(name, value);
		const code = page.createElement('code');
		code.textContent = holder.querySelector('math')?.getAttribute('alttext') ?? holder.textContent ?? '';
		pre.append(code);
		holder.replaceWith(pre);
	}
	for (const own of [...page.querySelectorAll('span[data-type="math_inline"]')]) own.replaceChildren();
	for (const holder of [...page.querySelectorAll('.katex-display, .katex')]) {
		if (!holder.isConnected) continue;
		const tex = annotation(holder);
		if (tex) write(holder, tex, holder.classList.contains('katex-display'));
	}
	for (const script of [...page.querySelectorAll('script[type^="math/tex"]')]) {
		const display = /mode=display/u.test(script.getAttribute('type') ?? '');
		// What MathJax drew for it, just before it.
		const drawn = script.previousElementSibling;
		if (drawn && /MathJax/u.test(drawn.className)) drawn.remove();
		write(script, (script.textContent ?? '').trim(), display);
	}
	for (const math of [...page.querySelectorAll('math')]) {
		if (!math.isConnected) continue;
		let tex = annotation(math) ?? math.getAttribute('alttext')?.trim();
		if (!tex) continue;
		tex = /^\{\\displaystyle\s*([\s\S]*)\}$/u.exec(tex)?.[1]?.trim() ?? tex;
		const holder = math.closest('.mwe-math-element, mjx-container') ?? math;
		const display = math.getAttribute('display') === 'block' || Boolean(holder.querySelector('.mwe-math-mathml-display')) || holder.getAttribute('display') === 'true';
		write(holder, tex, display);
	}
	return page.body.innerHTML;
}

function paste(ctx: Ctx, view: EditorView, event: ClipboardEvent, host: SmartPasteHost): boolean {
	const clipboard = event.clipboardData;
	const link = view.state.schema.marks.link;
	if (!clipboard || !link) return false;
	const { selection } = view.state;
	const { $from } = selection;
	const cells = clipboardCells(clipboard.getData('text/html'), clipboard.getData('text/plain'));
	if (cells && pasteIntoCells(view, cells)) {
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
	if ((plainMarkdown || markdownAsHtml(clipboard.getData('text/html'), clipboard.getData('text/plain'))) && pasteMarkdown(ctx, view, clipboard.getData('text/plain'))) {
		event.preventDefault();
		return true;
	}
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

export function smartPastePlugins(host: SmartPasteHost): MilkdownPlugin[] {
	// On the DOM event, ahead of the clipboard's own handling, which would put the address in place of the text.
	const plugin = $prose(
		(ctx) =>
			new Plugin({
				props: {
					handleDOMEvents: { paste: (view, event) => paste(ctx, view, event, host) },
					transformPastedHTML: (html) => formulasAsText(html),
				},
			}),
	);
	return [plugin].flat();
}
