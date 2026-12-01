import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import { t } from '@blog/i18n/index.mjs';
import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import { articleParser } from '@blog/markdown/syntax.mjs';
import { renderMathHtml } from '@blog/math/render.ts';
import { drawWhenNear, LONG, type Reach } from '@blog/editor-kit/near-screen.ts';
import { citationsInText, linesLabel, type NoteRef } from '@blog/document/note-citations.ts';
import { checkCited } from './cited-lines.ts';

/** A text's formulas drawn as they come on the screen, and half a screen around it (each 6 ms of WebKit's laying out). */
const NEAR_TEXT: Reach = { look: [0, 1], draw: [-0.5, 1.5] };

import { codeBlockPreview } from '../plugins';

/**
 * Markdown as the AI panel draws it, without React (a cited note's lines, CitePeek; a database's row beside its table,
 * DatabasePeek); the panel's answers are drawn by ai-streamdown.tsx, after the same rules: its Markdown read as articles are (GFM, formulas), formulas drawn with
 * KaTeX as in the editor, the plugins' blocks (an energy diagram, a molecule) as they draw them there, pictures on
 * this machine shown by their path. Raw HTML in it is dropped, and links go only to the web or within the page,
 * opened elsewhere. The blog's articles it names (《标题》, a link to one, its index.md) are links to them, as Notion's
 * page mentions: `[data-page]`, opened and previewed by the panel. Its citations of the notes' lines (`[slug#L12-L18]`,
 * note-citations.ts) are chips (`[data-cite]`), shown and gone to by the panel (CitePeek.tsx).
 */

/** An article of the blog as the panel names it. */
export type PageRef = { slug: string; title: string; icon?: string };

const toHtml = unified().use(remarkRehype).use(rehypeStringify).freeze();

const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

/** A button that copies a code block's `text` (the panel copies it: `.ai-copy`). */
function copyButton(text: string): HTMLButtonElement {
	const label = t('复制代码');
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'ai-copy';
	button.dataset.copy = text;
	button.title = label;
	button.setAttribute('aria-label', label);
	button.innerHTML = COPY_ICON;
	return button;
}

/** A picture on this machine, by its path (absolute, or from blog/), as the RetainNote shows it. */
export function pictureUrl(path: string): string {
	return `/api/retainnote/conversations/picture?path=${encodeURIComponent(path)}`;
}

/** Whether a path is of a picture the panel shows. */
export const isPicture = (path: string): boolean => /\.(png|jpe?g|gif|webp|svg)$/iu.test(path);

/** A path as written in Markdown (spaces as %20), as it is on disk. */
export function decoded(path: string): string {
	try {
		return decodeURI(path);
	} catch {
		return path;
	}
}

type Tree = ReturnType<typeof articleParser.parse>;

/** Markdown drawn (CitePeek's lines). What the AI says in the panel is drawn by ai-streamdown.tsx, with the same rules. */
export function renderAiMarkdown(markdown: string, { pages = [] }: { pages?: PageRef[] } = {}): DocumentFragment {
	return drawnWithPages(articleParser.runSync(articleParser.parse(markdown)) as Tree, pages);
}

/**
 * Markdown drawn into `into` with its formulas drawn only as they come near the screen (near-screen.ts, as a long
 * article's in the editor), their LaTeX till then: a paper's worth of formulas laid out at once held WebKit for two
 * seconds (a row's page opened beside its table). `picture`: where a picture it names (`./img/a.png`) is fetched from.
 */
export function drawAiMarkdownNear(markdown: string, into: HTMLElement, { picture = pictureUrl }: { picture?: (src: string) => string } = {}): void {
	const tree = articleParser.runSync(articleParser.parse(markdown)) as Tree;
	const definitions = tree.children.filter((node) => node.type === 'definition');
	// Each block its own child (found by halving as the page scrolls); none drawn far from the screen.
	into.classList.add(LONG);
	for (const node of tree.children) if (node.type !== 'definition') into.append(...drawnWithPages({ ...tree, children: [node, ...definitions] }, [], picture, into).children);
}

function drawnWithPages(tree: Tree, pages: PageRef[], picture: (src: string) => string = pictureUrl, near: HTMLElement | null = null): DocumentFragment {
	const fragment = drawnTree(tree, picture, near);
	if (pages.length) {
		citeLines(fragment, indexOf(pages));
		linkPages(fragment, indexOf(pages));
	}
	return fragment;
}

/** `near`: the element its formulas are drawn in as they come near the screen (none: at once). */
function drawnTree(tree: Tree, picture: (src: string) => string, near: HTMLElement | null = null): DocumentFragment {
	// A fence's options (after its language) kept on its code, for the plugins' blocks.
	for (const node of tree.children) {
		if (node.type === 'code' && node.meta) node.data = { ...node.data, hProperties: { ...(node.data?.hProperties as object | undefined), dataMeta: node.meta } };
	}
	const template = document.createElement('template');
	template.innerHTML = toHtml.stringify(toHtml.runSync(tree as never) as never);
	const fragment = template.content;
	for (const link of fragment.querySelectorAll('a')) {
		const href = link.getAttribute('href') ?? '';
		if (/^https?:\/\//iu.test(href)) {
			link.target = '_blank';
			link.rel = 'noopener noreferrer';
		} else if (!href.startsWith('#')) {
			// Kept to be read: it may be one of the blog's articles (linkPages).
			link.dataset.target = href;
			link.removeAttribute('href');
		}
	}
	// A picture on this machine (a plot the AI drew: ai/work/plot.png, by its path) through the RetainNote.
	for (const image of fragment.querySelectorAll('img')) {
		const src = image.getAttribute('src') ?? '';
		if (/^https?:\/\//iu.test(src)) continue;
		if (/^[a-z][a-z0-9+.-]*:/iu.test(src) && !src.startsWith('file://')) image.replaceWith(document.createTextNode(image.alt ? `[${image.alt}]` : ''));
		else image.src = picture(decoded(src));
		// Its width as the editor writes it after it (`![图](./img/a.png){width=60%}`), not shown as words.
		const after = image.nextSibling;
		const size = after?.nodeType === Node.TEXT_NODE ? /^\{width=(\d+(?:\.\d+)?(?:%|px)?)\}/u.exec(after.textContent ?? '') : null;
		if (size) {
			image.style.width = /\d$/u.test(size[1]!) ? `${size[1]}px` : size[1]!;
			after!.textContent = (after!.textContent ?? '').slice(size[0].length);
		}
	}
	for (const code of fragment.querySelectorAll('code.language-math')) {
		const display = code.classList.contains('math-display');
		const holder = document.createElement(display ? 'div' : 'span');
		holder.className = display ? 'ai-math-display' : 'ai-math';
		// As written, for what is quoted of it (markdownOfSelection).
		holder.dataset.tex = code.textContent ?? '';
		const draw = () => {
			// With its MathML: copied out of an answer, its TeX goes with it (smart-paste.ts reads it).
			const drawn = renderMathHtml(holder.dataset.tex ?? '', display, undefined, { mathml: true });
			if (drawn.error) {
				holder.textContent = holder.dataset.tex ?? '';
				holder.title = drawn.error;
			} else {
				holder.innerHTML = drawn.html;
			}
		};
		if (near) {
			holder.textContent = holder.dataset.tex ?? '';
			drawWhenNear(near, holder, draw, NEAR_TEXT);
		} else draw();
		(display && code.parentElement?.tagName === 'PRE' ? code.parentElement : code).replaceWith(holder);
	}
	// A plugin's block (```energy, ```smiles, ```widget…) drawn as the editor draws it, with its fence's options
	// (```widget title="…" height=…).
	for (const code of fragment.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
		const language = /language-([\w+-]+)/u.exec(code.className)?.[1];
		const meta = code.dataset.meta ?? '';
		const drawn = language ? codeBlockPreview(language, (code.textContent ?? '').replace(/\n$/u, ''), meta) : null;
		if (!drawn) continue;
		const holder = document.createElement('div');
		holder.className = 'ai-preview';
		holder.dataset.source = `\`\`\`${code.className.match(/language-([\w+-]+)/u)?.[1] ?? ''}${meta ? ` ${meta}` : ''}\n${(code.textContent ?? '').replace(/\n$/u, '')}\n\`\`\``;
		holder.append(drawn);
		code.parentElement!.replaceWith(holder);
	}
	// Code, copied whole by its button.
	for (const pre of fragment.querySelectorAll('pre')) {
		const holder = document.createElement('div');
		holder.className = 'ai-code';
		pre.replaceWith(holder);
		holder.append(pre, copyButton((pre.textContent ?? '').replace(/\n$/u, '')));
	}
	return fragment;
}

export type PageIndex = { bySlug: Map<string, PageRef>; byTitle: Map<string, PageRef> };
const indexes = new WeakMap<PageRef[], PageIndex>();

export function indexOf(pages: PageRef[]): PageIndex {
	let index = indexes.get(pages);
	if (!index) {
		index = { bySlug: new Map(pages.map((page) => [page.slug, page])), byTitle: new Map() };
		for (const page of pages) if (!index.byTitle.has(page.title)) index.byTitle.set(page.title, page);
		indexes.set(pages, index);
	}
	return index;
}

/**
 * The article an address or a path is of: `/blog/<slug>/`, its folder (`<slug>/`, `../<slug>`, `blog/<slug>`), its
 * index.md from wherever; null for anything else.
 */
export function pageAt(target: string, index: PageIndex): PageRef | null {
	const address = ARTICLE_ADDRESS.exec(target);
	if (address) return index.bySlug.get(address[2]!) ?? null;
	const path = decoded(target.replace(/^file:\/\//u, '')).replace(/[#?].*$/u, '');
	const file = /(?:^|\/)([^/]+)\/index\.md$/u.exec(path);
	if (file) return index.bySlug.get(file[1]!) ?? null;
	const folder = /^(?:\.{1,2}\/)?(?:blog\/)?([^/]+)\/?$/u.exec(path);
	return folder ? (index.bySlug.get(folder[1]!) ?? null) : null;
}

/** A link to an article, as the panel shows one: its icon (unless not `marked`), then `words` (its title, unless given). */
function pageLink(page: PageRef, words?: Node, marked = true): HTMLAnchorElement {
	const link = document.createElement('a');
	link.className = 'ai-page-link';
	link.dataset.page = page.slug;
	link.tabIndex = 0;
	link.setAttribute('role', 'link');
	const title = document.createElement('span');
	title.className = 'ai-page-title';
	title.append(words ?? page.title);
	if (marked) {
		const icon = document.createElement('span');
		icon.className = 'ai-page-icon';
		icon.setAttribute('aria-hidden', 'true');
		if (page.icon) icon.textContent = page.icon;
		link.append(icon);
	}
	link.append(title);
	return link;
}

/** In what was drawn: links to articles, their paths in code, 《title》 of one, each a link to it. */
function linkPages(fragment: DocumentFragment, index: PageIndex): void {
	for (const link of fragment.querySelectorAll<HTMLAnchorElement>('a:not([data-page])')) {
		const page = pageAt(link.getAttribute('href') ?? link.dataset.target ?? '', index);
		if (page) link.replaceWith(pageLink(page, wordsOf(link)));
	}
	for (const code of fragment.querySelectorAll('code:not(pre code)')) {
		const page = code.closest('a') ? null : pageAt((code.textContent ?? '').trim(), index);
		if (page && /index\.md$|^\/(?:blog|wiki)\//u.test((code.textContent ?? '').trim())) code.replaceWith(pageLink(page, code.cloneNode(true)));
	}
	const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT, {
		acceptNode: (node) => (node.parentElement?.closest('a, code, pre, .ai-math, .ai-math-display, .ai-preview') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
	});
	const texts: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node.textContent ?? '').includes('《')) texts.push(node as Text);
	for (const text of texts) {
		const value = text.data;
		const parts: Node[] = [];
		let last = 0;
		// The title linked, its 《》 kept: as said, no icon in them.
		for (const found of value.matchAll(/《([^《》\n]+)》/gu)) {
			const page = index.byTitle.get(found[1]!.trim());
			if (!page) continue;
			parts.push(document.createTextNode(value.slice(last, found.index + 1)));
			parts.push(pageLink(page, document.createTextNode(found[1]!), false));
			last = found.index + found[0].length - 1;
		}
		if (!parts.length) continue;
		if (last < value.length) parts.push(document.createTextNode(value.slice(last)));
		text.replaceWith(...parts);
	}
}

/** The most of a title a citation's chip shows. */
export const CHIP_TITLE_MOST = 12;

/** One article's lines cited, as written (one of several in a pair of brackets, by itself). */
export const refWords = (ref: NoteRef) => `[${ref.path}#L${ref.from}${ref.to === ref.from ? '' : `-L${ref.to}`}]`;

/** A citation of lines that are not there (no such article, no such lines), as the muted words it was written as. */
function citeAsWords(words: string, why: string): HTMLElement {
	const span = document.createElement('span');
	span.className = 'ai-cite-unknown';
	span.textContent = words;
	span.title = why;
	return span;
}

/** One article's lines cited, as a chip: its short title and the lines; checked once drawn (lines it has not: words). */
function citeChip(ref: NoteRef, page: PageRef): HTMLElement {
	const chip = document.createElement('a');
	chip.className = 'ai-cite';
	chip.dataset.cite = page.slug;
	chip.dataset.from = String(ref.from);
	chip.dataset.to = String(ref.to);
	chip.tabIndex = 0;
	chip.setAttribute('role', 'link');
	const lines = ref.from === ref.to ? t('第 {from} 行', { from: ref.from }) : t('第 {from}–{to} 行', { from: ref.from, to: ref.to });
	chip.setAttribute('aria-label', t('《{title}》{lines}', { title: page.title, lines }));
	const title = document.createElement('span');
	title.className = 'ai-cite-title';
	const letters = Array.from(page.title);
	title.textContent = letters.length > CHIP_TITLE_MOST ? `${letters.slice(0, CHIP_TITLE_MOST - 1).join('')}…` : page.title;
	const range = document.createElement('span');
	range.className = 'ai-cite-lines';
	range.textContent = linesLabel(ref.from, ref.to);
	chip.append(title, range);
	void checkCited(page.slug, ref.from, ref.to).then((there) => {
		if (!there) chip.replaceWith(citeAsWords(refWords(ref), t('《{title}》没有这几行', { title: page.title })));
	});
	return chip;
}

/** In what was drawn (not in code, formulas, links): each citation of the notes' lines a chip, as written kept for a copy. */
function citeLines(fragment: DocumentFragment, index: PageIndex): void {
	const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT, {
		acceptNode: (node) => (node.parentElement?.closest('a, code, pre, .ai-math, .ai-math-display, .ai-preview') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
	});
	const texts: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node.textContent ?? '').includes('#L')) texts.push(node as Text);
	for (const text of texts) {
		const value = text.data;
		const found = citationsInText(value);
		if (!found.length) continue;
		const parts: Node[] = [];
		let last = 0;
		for (const citation of found) {
			parts.push(document.createTextNode(value.slice(last, citation.start)));
			const group = document.createElement('span');
			group.className = 'ai-cites';
			group.dataset.source = citation.source;
			for (const ref of citation.refs) {
				const page = ref.slug ? index.bySlug.get(ref.slug) : undefined;
				const written = citation.refs.length === 1 ? citation.source : refWords(ref);
				group.append(page ? citeChip(ref, page) : citeAsWords(written, ref.slug ? t('没有这篇笔记：{slug}', { slug: ref.slug }) : t('不是笔记里的文章：{path}', { path: ref.path })));
			}
			parts.push(group);
			last = citation.end;
		}
		if (last < value.length) parts.push(document.createTextNode(value.slice(last)));
		text.replaceWith(...parts);
	}
}

/** A link's words, as they are (formatting kept). */
function wordsOf(link: HTMLElement): DocumentFragment {
	const words = document.createDocumentFragment();
	words.append(...link.childNodes);
	return words;
}

/**
 * What is selected of what the AI said (`range`, within `root`), as Markdown: each block selected whole as it was
 * written (its `data-markdown`), a part of one from what is drawn, a formula always whole and as written ($…$).
 */
export function markdownOfSelection(range: Range, root: Element): string {
	const within = range.cloneRange();
	// A formula or a drawn block the selection starts or ends in: taken whole.
	const whole = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.ai-math, .ai-math-display, .ai-preview, .ai-cites');
	const first = whole(within.startContainer);
	if (first) within.setStartBefore(first);
	const last = whole(within.endContainer);
	if (last) within.setEndAfter(last);
	const parts: string[] = [];
	// The answers' blocks, and the author's words between them (a selection from the question on into the answer).
	for (const block of root.querySelectorAll<HTMLElement>('.ai-block, .ai-user .ai-bubble')) {
		if (!within.intersectsNode(block)) continue;
		const all = document.createRange();
		all.selectNodeContents(block);
		const over = within.compareBoundaryPoints(Range.START_TO_START, all) <= 0 && within.compareBoundaryPoints(Range.END_TO_END, all) >= 0;
		if (over && block.dataset.markdown) {
			parts.push(block.dataset.markdown);
			continue;
		}
		const part = all.cloneRange();
		if (within.compareBoundaryPoints(Range.START_TO_START, all) > 0) part.setStart(within.startContainer, within.startOffset);
		if (within.compareBoundaryPoints(Range.END_TO_END, all) < 0) part.setEnd(within.endContainer, within.endOffset);
		parts.push(markdownOf(part.cloneContents()).replace(/\n{3,}/gu, '\n\n'));
	}
	// Words not in blocks (a tool's text): drawn back as they are.
	if (!parts.length) parts.push(markdownOf(within.cloneContents()));
	return parts.map((part) => part.trim()).filter(Boolean).join('\n\n');
}

/** Drawn Markdown read back as Markdown: formulas and plugins' blocks as written, the rest by what it is. */
function markdownOf(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
	if (!(node instanceof Element) && !(node instanceof DocumentFragment)) return '';
	if (node instanceof Element) {
		if (node.matches('.ai-block-handle, button, .ai-code-head')) return '';
		if (node.matches('.ai-math')) return `$${node.getAttribute('data-tex') ?? ''}$`;
		if (node.matches('.ai-math-display')) return `\n\n$$\n${node.getAttribute('data-tex') ?? ''}\n$$\n\n`;
		if (node.matches('.ai-preview')) return `\n\n${node.getAttribute('data-source') ?? ''}\n\n`;
		// A citation, as written (its chips are its title and lines only).
		if (node.matches('.ai-cites')) return node.getAttribute('data-source') ?? '';
	}
	const inner = [...node.childNodes].map(markdownOf).join('');
	if (!(node instanceof Element)) return inner;
	switch (node.tagName) {
		case 'STRONG':
		case 'B':
			return inner.trim() ? `**${inner}**` : inner;
		case 'EM':
		case 'I':
			return inner.trim() ? `*${inner}*` : inner;
		case 'CODE':
			return node.closest('pre') ? inner : `\`${inner}\``;
		case 'PRE':
			return `\n\n\`\`\`\n${inner.replace(/\n$/u, '')}\n\`\`\`\n\n`;
		case 'BR':
			return '\n';
		case 'LI':
			return `\n${listMark(node)}${inner.trim()}`;
		case 'H1':
		case 'H2':
		case 'H3':
		case 'H4':
		case 'H5':
		case 'H6':
			return inner.trim() ? `\n\n${'#'.repeat(Number(node.tagName[1]))} ${inner.trim()}\n\n` : '';
		case 'TABLE':
			return `\n\n${tableMarkdown(tableRows(node))}\n\n`;
		// Rows of a table cut (a selection beginning in it): a table of those rows.
		case 'TBODY':
		case 'THEAD':
		case 'TFOOT':
			return node.closest('table') ? inner : `\n\n${tableMarkdown(tableRows(node))}\n\n`;
		case 'TR':
			return node.closest('table, tbody, thead, tfoot') ? inner : `\n\n${tableMarkdown([node])}\n\n`;
		case 'P':
		case 'DIV':
		case 'BLOCKQUOTE':
		case 'UL':
		case 'OL':
			return `\n\n${inner}\n\n`;
		default:
			return inner;
	}
}

/**
 * An item of a list's mark: `- `, or its number in a numbered list (its own, from where the list starts: an answer's
 * list is drawn an item a block, each a list of one numbered on, `<ol start="3">`). After t3code's markdown-clipboard
 * (MIT, THIRD_PARTY_NOTICES.md), which keeps a copy's numbering too.
 */
function listMark(item: Element): string {
	const list = item.parentElement;
	if (list?.tagName !== 'OL') return '- ';
	const start = Number.parseInt(list.getAttribute('start') ?? '1', 10);
	const at = [...list.children].filter((child) => child.tagName === 'LI').indexOf(item);
	return `${(Number.isFinite(start) ? start : 1) + Math.max(0, at)}. `;
}

/** A table's rows, its head's first (or those under `node`: a part of one). */
export function tableRows(node: Element): Element[] {
	const table = node.tagName === 'TABLE' ? node : node.closest('table');
	// Not a table's in one of its cells.
	return [...node.querySelectorAll('tr')].filter((row) => (!table || row.closest('table') === table) && [...row.children].some((cell) => cell.tagName === 'TD' || cell.tagName === 'TH'));
}

/** A cell's words as Markdown on one line (its formulas as their TeX, a | in it escaped). */
export function cellMarkdown(cell: Element): string {
	return cellText(cell).replace(/\|/gu, '\\|');
}

/** A cell's words as Markdown on one line, as they are (a | in it too): for a table copied as CSV, TSV. */
export function cellText(cell: Element): string {
	return markdownOf(cell).replace(/\s*\n+\s*/gu, ' ').trim();
}

/** Rows as a Markdown table: the first the head, under it the line of ---, each row as wide as the widest. */
export function tableMarkdown(rows: Element[]): string {
	const cells = rows.map((row) => [...row.children].filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH').map(cellMarkdown));
	if (!cells.length) return '';
	const width = Math.max(...cells.map((row) => row.length));
	const line = (row: string[]) => `| ${Array.from({ length: width }, (_, at) => row[at] ?? '').join(' | ')} |`;
	return [line(cells[0]!), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...cells.slice(1).map(line)].join('\n');
}
