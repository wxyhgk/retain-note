import { cloneElement, createContext, createElement, isValidElement, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Element as HastElement, ElementContent, Root as HastRoot, RootContent } from 'hast';
import type { Root as MdastRoot } from 'mdast';
import { ArrowDownToLine, Check, Copy } from '@blog/icons/index.ts';
import { Block, defaultRemarkPlugins, defaultUrlTransform, Streamdown, tableDataToCSV, tableDataToMarkdown, tableDataToTSV, useIsCodeFenceIncomplete, type AnimateOptions, type BlockProps } from 'streamdown';
import 'streamdown/styles.css';
import type { Pluggable, PluggableList } from 'unified';

import { t } from '@blog/i18n/index.mjs';
import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { renderMathHtml } from '@blog/math/render.ts';
import { citationsInText, linesLabel } from '@blog/document/note-citations.ts';
import { checkCited } from './cited-lines.ts';
import { blockClass, displayBlockReader, displayBlocks, withOriginals, type DisplayBlock } from '@blog/answer-text/display-blocks.ts';
import { looksLikePath } from '@blog/answer-text/paths.ts';
import { FOLDED_MARK } from '@blog/answer-text/fold.ts';
import { answerLinkSyntax } from '@blog/answer-text/cjk-links.ts';
import { maskTableMathPipes, restoreTableMathPipes } from '@blog/answer-text/table-math.ts';
import { TableExpand } from './panel/TableExpand';
import { fenceInlineSvgIncremental, type InlineSvgState } from '@blog/answer-text/inline-svg.ts';
import { chipTitle, indexOf, isLongCell, linkKind, pageAt, pageOfCode, pictureSource, pictureWords, refWords, TITLE_MARKS, widthAfter, type PageIndex, type PageRef } from '@blog/answer-text/references.ts';
import { cellText, tableRows } from './ai-markdown';
import { useCopied } from './panel/copy-button';
import { copyBlock, prepareBlockCopy } from './panel/block-copy';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { RETAINNOTE_MARKDOWN_DRAG_TYPE } from '../files/article-files';
import { blocksReady, codeBlockPreview, drawsLanguage } from '../plugins';
import { useCodeTokens } from './code-highlight';
import { COPY_ICON, copyWords } from './copy-icon';
import { Drawing, drawsPicture } from './drawings/Drawings';

/**
 * What an AI says in the AI panel, drawn by Streamdown (Vercel's, Apache-2.0: as words stream in, only the blocks that
 * changed drawn again, a `**` or a `[` not closed yet drawn as if it were) with our own Markdown in it: read as articles
 * are (articleSyntax: GFM, formulas, CJK emphasis), formulas drawn with KaTeX as in the editor, the plugins' blocks (an
 * energy diagram, a molecule, a widget) as they draw them there, a place kept for one still being written, code with its
 * copy button, pictures on this machine by their path, the blog's articles it names and its citations of the notes'
 * lines as links and chips (as ai-markdown.ts drew them, which CitePeek and a database's row still draw with). Nothing of
 * Streamdown's own look: each tag drawn plain, as before, our CSS on it (an answer's: ai-prose.css; the rest's:
 * ai-panel.css); the few Tailwind classes it puts
 * on what holds it (space-y-4…) none of ours, never made by our Tailwind (shell.css @source). Raw HTML in it is dropped.
 *
 * `blocks`: each block (a paragraph, each item of a list, a formula, a code block, a table…) in its own `.ai-block`,
 * its Markdown in `data-markdown`, a handle at its left to drag it into the article (or click: where the caret is); an
 * answer's code with a bar over it (its language, 复制) and in its language's colours.
 */

/** A block's class and Markdown; `folded`: it is a fold's (回答折叠), its Markdown what it stands for as written. */
type Meta = { className: string; source: string; folded?: boolean; key?: string };

/** Each block's class and Markdown (blocks), by its place; what a handle does with it; how words are copied; whether
 * it is an answer (`blocks`: its code with a bar). */
const BlocksContext = createContext<{ metas: { current: Meta[] }; insert(markdown: string): void; copy(text: string): Promise<boolean>; answer: boolean; originals?: unknown; rehypePlugins: PluggableList } | null>(null);

/**
 * Markdown as its blocks: each top block (each item of a list too, if `items`), with the link definitions it may need
 * (@blog/answer-text/display-blocks.ts: the server cuts an answer the same way).
 */
function splitBlocks(markdown: string, read: (words: string) => DisplayBlock[]): { contents: string[]; metas: Meta[] } {
	const blocks = read(markdown);
	return { contents: blocks.map((block) => block.content), metas: blocks.map((block) => ({ className: blockClass(block), source: block.source })) };
}

/** The blog's articles, by a key a plugin's options can carry (Streamdown keeps a processor by its plugins' options). */
const pagesByKey = new Map<string, PageRef[]>();
const keys = new WeakMap<PageRef[], string>();
let lastKey = 0;
function pagesKey(pages: PageRef[]): string {
	let key = keys.get(pages);
	if (!key) {
		key = String(++lastKey);
		keys.set(pages, key);
		pagesByKey.set(key, pages);
		// The few lists before it kept (an answer not drawn again since may still draw a block with one).
		for (const old of pagesByKey.keys()) if (pagesByKey.size > 4) pagesByKey.delete(old);
	}
	return key;
}

/** Raw HTML in an answer dropped (as before: never drawn, nor shown as its tags). */
function remarkDropHtml() {
	return (tree: MdastRoot) => {
		const drop = (node: { children?: unknown[] }) => {
			if (!node.children) return;
			node.children = node.children.filter((child) => (child as { type: string }).type !== 'html');
			for (const child of node.children) drop(child as { children?: unknown[] });
		};
		drop(tree as never);
	};
}

/** What is closed of what is not yet: not a `$$` (a formula's block runs on to the end, as before). */
const REMEND = { katex: false };

/** Read as articles are, its bare links ending where Chinese begins (cjk-links.ts: the server's answer-html.mjs too). */
const REMARK_PLUGINS: PluggableList = [...(articleSyntax as PluggableList), restoreTableMathPipes, ...(answerLinkSyntax as PluggableList), defaultRemarkPlugins.codeMeta as Pluggable, remarkDropHtml];

const element = (tagName: string, properties: HastElement['properties'], children: ElementContent[] = []): HastElement => ({ type: 'element', tagName, properties, children });
const text = (value: string): ElementContent => ({ type: 'text', value });
const classes = (node: HastElement): string[] => {
	const name: unknown = node.properties?.className;
	return Array.isArray(name) ? name.map(String) : typeof name === 'string' ? name.split(/\s+/u) : [];
};
/** All the words in `node`. */
const textOf = (node: ElementContent | HastElement): string => (node.type === 'text' ? node.value : node.type === 'element' ? node.children.map(textOf).join('') : '');
/** What words in are left as they are: links, code, formulas, citations already made. */
const KEPT = new Set(['a', 'code', 'pre', 'ai-math', 'ai-cite']);

/** Each element's children, adjacent words joined (as the browser's parser would: a citation may be cut over two). */
function joinWords(node: HastRoot | HastElement): void {
	const out: (RootContent | ElementContent)[] = [];
	for (const child of node.children) {
		const last = out.at(-1);
		if (child.type === 'text' && last?.type === 'text') last.value += child.value;
		else out.push(child);
		if (child.type === 'element') joinWords(child);
	}
	node.children = out as never;
}

/** Each run of words not in a link, code or formula: `replace` it with what it returns (null: kept). */
function eachWords(node: HastRoot | HastElement, replace: (value: string) => ElementContent[] | null): void {
	node.children = (node.children as (RootContent | ElementContent)[]).flatMap((child): (RootContent | ElementContent)[] => {
		if (child.type === 'element') {
			if (!KEPT.has(child.tagName) && !classes(child).includes('ai-cites')) eachWords(child, replace);
			return [child];
		}
		if (child.type !== 'text') return [child];
		return replace(child.value) ?? [child];
	}) as never;
}

/** A link to an article, as the panel shows one (its icon unless not `marked`, then `words`: its title unless given). */
function pageLink(page: PageRef, words?: ElementContent[], marked = true): HastElement {
	const title = element('span', { className: ['ai-page-title'] }, words ?? [text(page.title)]);
	const icon = element('span', { className: ['ai-page-icon'], ariaHidden: 'true' }, page.icon ? [text(page.icon)] : []);
	return element('a', { className: ['ai-page-link'], dataPage: page.slug, tabIndex: 0, role: 'link' }, marked ? [icon, title] : [title]);
}

/** The whole tree's elements, each with what holds it. */
function eachElement(node: HastRoot | HastElement, visit: (child: HastElement, parent: HastRoot | HastElement, at: number) => void): void {
	node.children.forEach((child, at) => {
		if (child.type !== 'element') return;
		visit(child, node, at);
		eachElement(child, visit);
	});
}

/**
 * What remark-rehype made of an answer, made what the panel shows (ai-markdown.ts drawnTree, linkPages, citeLines, on
 * the tree): formulas, links, pictures; with the blog's articles (`pages`, by its key), links to them and chips of
 * their lines.
 */
function rehypeAnswer(options: { pages?: string } = {}) {
	return (tree: HastRoot) => {
		joinWords(tree);
		foldMarks(tree);
		eachElement(tree, (node, parent, at) => {
			// A formula, its TeX kept to be drawn (MathView) and for what is copied of it.
			if (node.tagName === 'code' && classes(node).includes('language-math')) {
				const display = classes(node).includes('math-display');
				const tex = node.children.map((child) => (child.type === 'text' ? child.value : '')).join('');
				const math = element('ai-math', { dataTex: tex, dataDisplay: display ? 'true' : undefined });
				if (display && parent.type === 'element' && parent.tagName === 'pre') Object.assign(parent, math);
				else parent.children[at] = math;
				return;
			}
			// A table's cell of more than a few words, wrapped (at a width to read: ai-prose.css); the others kept on a line.
			if ((node.tagName === 'td' || node.tagName === 'th') && isLongCell(textOf(node))) {
				node.properties = { ...node.properties, className: [...classes(node), 'is-long'] };
				return;
			}
			if (node.tagName === 'a') {
				const href = String(node.properties?.href ?? '');
				const goes = linkKind(href);
				if (goes.kind === 'web') Object.assign(node.properties!, { target: '_blank', rel: 'noopener noreferrer' });
				else if (goes.kind === 'target') {
					// Kept to be read: it may be one of the blog's articles (below); else a file, looked at when clicked
					// (ai/panel/FileView.tsx).
					node.properties!.dataTarget = href;
					if (goes.filePath !== undefined) Object.assign(node.properties!, { dataFilePath: goes.filePath, className: [...classes(node), 'ai-file-ref'], role: 'link', tabIndex: 0 });
					delete node.properties!.href;
				}
				return;
			}
			// Code that is a path (`src/a.ts:12`, `ai/delegations/t1/`): the file looked at when clicked (ai/panel/FileView.tsx).
			if (node.tagName === 'code' && !(parent.type === 'element' && parent.tagName === 'pre')) {
				const words = textOf(node).trim();
				if (looksLikePath(words)) Object.assign(node.properties ??= {}, { dataFilePath: words, className: [...classes(node), 'ai-file-ref'], role: 'link', tabIndex: 0 });
				return;
			}
			// A picture on this machine (a plot the AI drew: ai/work/plot.png, by its path) through the RetainNote.
			if (node.tagName === 'img') {
				const src = String(node.properties?.src ?? '');
				const alt = String(node.properties?.alt ?? '');
				if (!/^https?:\/\//iu.test(src)) {
					const shown = pictureSource(src);
					if (shown === null) {
						parent.children[at] = text(pictureWords(alt)) as never;
						return;
					}
					node.properties!.src = shown;
				}
				// Its width as the editor writes it after it (`![图](./img/a.png){width=60%}`), not shown as words.
				const after = parent.children[at + 1];
				const size = after?.type === 'text' ? widthAfter(after.value) : null;
				if (size && after?.type === 'text') {
					if (size.width) node.properties!.style = `width: ${size.width}`;
					after.value = size.rest;
				}
			}
		});
		const pages = options.pages ? pagesByKey.get(options.pages) : undefined;
		if (!pages?.length) return;
		const index = indexOf(pages);
		citeLines(tree, index);
		linkPages(tree, index);
	};
}

/**
 * Where a fold (回答折叠) cut a part short (fold.ts FOLDED_MARK): a quiet chip, ⋯ drawn by CSS (not copied with a
 * selection, not found by ⌘F), saying the part folds more and opens clicked, as a part does (AnswerFold.tsx): not a …
 * read as the AI trailing off.
 */
function foldMarks(tree: HastRoot): void {
	eachWords(tree, (value) => {
		if (!value.includes(FOLDED_MARK)) return null;
		return value.split(FOLDED_MARK).flatMap((words, at): ElementContent[] => [
			...(at > 0 ? [element('span', { className: ['ai-fold-more'], role: 'img', ariaLabel: t('还有，折起来了'), title: t('还有，折起来了：点这一段展开') })] : []),
			...(words ? [text(words)] : []),
		]);
	});
}

/** Each citation of the notes' lines a chip (CiteChip), as written kept for a copy. */
function citeLines(tree: HastRoot, index: PageIndex): void {
	eachWords(tree, (value) => {
		if (!value.includes('#L')) return null;
		const found = citationsInText(value);
		if (!found.length) return null;
		const parts: ElementContent[] = [];
		let last = 0;
		for (const citation of found) {
			parts.push(text(value.slice(last, citation.start)));
			const chips = citation.refs.map((ref): ElementContent => {
				const page = ref.slug ? index.bySlug.get(ref.slug) : undefined;
				if (page) return element('ai-cite', { dataCite: page.slug, dataFrom: String(ref.from), dataTo: String(ref.to), dataTitle: page.title, dataWritten: refWords(ref) });
				const written = citation.refs.length === 1 ? citation.source : refWords(ref);
				return element('span', { className: ['ai-cite-unknown'], title: ref.slug ? t('没有这篇笔记：{slug}', { slug: ref.slug }) : t('不是笔记里的文章：{path}', { path: ref.path }) }, [text(written)]);
			});
			parts.push(element('span', { className: ['ai-cites'], dataSource: citation.source }, chips));
			last = citation.end;
		}
		if (last < value.length) parts.push(text(value.slice(last)));
		return parts;
	});
}

/** Links to articles, their paths in code, 《title》 of one: each a link to it. */
function linkPages(tree: HastRoot, index: PageIndex): void {
	eachElement(tree, (node, parent, at) => {
		if (node.tagName === 'a' && node.properties?.dataPage === undefined) {
			const page = pageAt(String(node.properties?.href ?? node.properties?.dataTarget ?? ''), index);
			if (page) parent.children[at] = pageLink(page, node.children);
			return;
		}
		if (node.tagName === 'code' && !(parent.type === 'element' && parent.tagName === 'pre')) {
			const words = node.children.map((child) => (child.type === 'text' ? child.value : '')).join('').trim();
			const page = pageOfCode(words, index);
			if (page) parent.children[at] = pageLink(page, [{ ...node }]);
		}
	});
	eachWords(tree, (value) => {
		if (!value.includes('《')) return null;
		const parts: ElementContent[] = [];
		let last = 0;
		// The title linked, its 《》 kept: as said, no icon in them.
		for (const found of value.matchAll(TITLE_MARKS)) {
			const page = index.byTitle.get(found[1]!.trim());
			if (!page) continue;
			parts.push(text(value.slice(last, found.index + 1)));
			parts.push(pageLink(page, [text(found[1]!)], false));
			last = found.index + found[0].length - 1;
		}
		if (!parts.length) return null;
		if (last < value.length) parts.push(text(value.slice(last)));
		return parts;
	});
}

/** A formula drawn with KaTeX (and its MathML: copied out, its TeX goes with it, smart-paste.ts); its TeX as written. */
const MathView = memo(function MathView(props: { 'data-tex'?: string; 'data-display'?: string }) {
	const tex = props['data-tex'] ?? '';
	const display = props['data-display'] === 'true';
	const drawn = useMemo(() => renderMathHtml(tex, display, undefined, { mathml: true }), [tex, display]);
	return createElement(display ? 'div' : 'span', {
		className: display ? 'ai-math-display' : 'ai-math',
		'data-tex': tex,
		...(drawn.error ? { title: drawn.error, children: tex } : { dangerouslySetInnerHTML: { __html: drawn.html } }),
	});
	// Drawn again only for another formula (the block being written drawn again at each word, its tree each time new).
}, (before, after) => before['data-tex'] === after['data-tex'] && before['data-display'] === after['data-display']);

/** One article's lines cited, as a chip: its short title and the lines; checked once drawn (lines it has not: words). */
function CiteChip(props: { 'data-cite'?: string; 'data-from'?: string; 'data-to'?: string; 'data-title'?: string; 'data-written'?: string }) {
	const slug = props['data-cite'] ?? '';
	const from = Number(props['data-from']);
	const to = Number(props['data-to']);
	const title = props['data-title'] ?? slug;
	const [there, setThere] = useState(true);
	useEffect(() => {
		let live = true;
		void checkCited(slug, from, to).then((found) => live && setThere(found));
		return () => {
			live = false;
		};
	}, [slug, from, to]);
	if (!there) return <span className="ai-cite-unknown" title={t('《{title}》没有这几行', { title })}>{props['data-written']}</span>;
	const lines = from === to ? t('第 {from} 行', { from }) : t('第 {from}–{to} 行', { from, to });
	return (
		<a className="ai-cite" data-cite={slug} data-from={from} data-to={to} tabIndex={0} role="link" aria-label={t('《{title}》{lines}', { title, lines })}>
			<span className="ai-cite-title">{chipTitle(title)}</span>
			<span className="ai-cite-lines">{linesLabel(from, to)}</span>
		</a>
	);
}

/** A plugin's block (```energy, ```smiles, ```widget…) drawn as the editor draws it, once (its element kept as it is). */
function PluginPreview({ language, code, meta, drawn }: { language: string; code: string; meta: string; drawn: HTMLElement }) {
	const holder = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		holder.current!.replaceChildren(drawn);
	}, [drawn]);
	return <div ref={holder} className="ai-preview" data-source={`\`\`\`${language}${meta ? ` ${meta}` : ''}\n${code}\n\`\`\``} />;
}

export { COPY_ICON, copyWords } from './copy-icon';

/** Drawn again once the plugins have started: a conversation opened with the page may be drawn before them, its molecules then only code. */
function usePluginBlocks(): void {
	const [, setStarted] = useState(false);
	useEffect(() => {
		let live = true;
		void blocksReady().then(() => live && setStarted(true));
		return () => {
			live = false;
		};
	}, []);
}

type CodeProps = { node?: HastElement; className?: string; children?: ReactNode; 'data-block'?: string; 'data-file-path'?: string };

/**
 * Code: in a line, as it is; a block, a plugin's (drawn by it, a place kept while its fence is not closed: a widget's
 * script not run at every word, as ChatGPT's and Claude's apps wait for their input) or code with its copy button
 * (`.ai-copy`, the panel copies it). In an answer (after codeg's Streamdown code block, Apache-2.0; ChatGPT's): one
 * card, a bar over the code with its language at the left and 复制 at the right, the code in its language's colours
 * (code-highlight.ts).
 */
function Code({ node, className, children, ...props }: CodeProps) {
	const block = 'data-block' in props;
	const incomplete = useIsCodeFenceIncomplete();
	usePluginBlocks();
	const answer = useContext(BlocksContext)?.answer ?? false;
	const language = /language-([\w+-]+)/u.exec(className ?? '')?.[1] ?? '';
	const code = typeof children === 'string' ? children.replace(/\n$/u, '') : '';
	const meta = String(node?.properties?.metastring ?? '');
	const plugin = block && language !== '' && drawsLanguage(language);
	// An SVG, a Mermaid diagram: drawn as a picture in an answer (drawings/), unless a plugin draws its language.
	const picture = block && answer && !plugin && drawsPicture(language);
	const drawn = useMemo(() => (plugin && !incomplete ? codeBlockPreview(language, code, meta) : null), [plugin, incomplete, language, code, meta]);
	const tokens = useCodeTokens(block && answer && !plugin && !picture ? language : '', code);
	// A path, as rehypeAnswer marked it: clicked, looked at (ai/panel/FileView.tsx).
	if (!block) return props['data-file-path'] ? <code className={className} data-file-path={props['data-file-path']} role="link" tabIndex={0}>{children}</code> : <code className={className}>{children}</code>;
	if (picture) return <Drawing language={language} code={code} incomplete={incomplete} />;
	if (plugin && incomplete) {
		const height = /(?:^|\s)height=["']?(\d+)/u.exec(meta)?.[1];
		return (
			<div className="ai-preview ai-preview-pending" style={height ? { minHeight: `${Math.min(Number(height), 600)}px` } : undefined}>
				{language.toLowerCase() === 'widget' ? t('正在写交互模块…') : t('正在写 {language}…', { language })}
			</div>
		);
	}
	if (drawn) return <PluginPreview language={language} code={code} meta={meta} drawn={drawn} />;
	const label = t('复制代码');
	if (answer) {
		return (
			<div className="ai-code is-headed" data-language={language || undefined}>
				<div className="ai-code-head">
					<span className="ai-code-language">{language || t('代码')}</span>
					<button type="button" className="ai-copy" data-copy={code} title={label} aria-label={label} dangerouslySetInnerHTML={{ __html: COPY_ICON + copyWords() }} />
				</div>
				<pre>
					<code className={className}>{tokens ? tokens.map(([words, classes], at) => (classes ? <span key={at} className={classes}>{words}</span> : words)) : children}</code>
				</pre>
			</div>
		);
	}
	return (
		<div className="ai-code">
			<pre>
				<code className={className}>{children}</code>
			</pre>
			<button type="button" className="ai-copy" data-copy={code} title={label} aria-label={label} dangerouslySetInnerHTML={{ __html: COPY_ICON }} />
		</div>
	);
}

/** Each tag as itself, none of Streamdown's look (its classes, its wrappers, its buttons) on it. */
const plain = (tag: string) =>
	function Plain({ node: _node, ...props }: { node?: unknown; [key: string]: unknown }) {
		return createElement(tag, props);
	};
const PLAIN_TAGS = ['ol', 'li', 'ul', 'hr', 'strong', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'img', 'sup', 'sub', 'p', 'section'];

/** A table's copies: as Streamdown's controls make them (its tableDataTo…), its cells' formulas as their TeX (ours). */
const TABLE_COPIES = [
	{ name: 'Markdown', made: tableDataToMarkdown },
	{ name: 'CSV', made: (data: Parameters<typeof tableDataToCSV>[0]) => tableDataToCSV(data) },
	{ name: 'TSV', made: tableDataToTSV },
] as const;

/**
 * A table's copy button: at its top right on hover, a menu (Radix's) to copy it as Markdown, CSV or TSV, a check a
 * moment once copied, as a code block's. `table`: the table it copies (read as it is copied); also on a table the server
 * drew (panel/ServerAnswer.tsx).
 */
export function TableCopy({ table, copy }: { table(): HTMLTableElement | null | undefined; copy(text: string): Promise<boolean> }) {
	return <>
		<TableMenu table={table} copy={copy} />
		<TableExpand table={table}><TableMenu table={table} copy={copy} expanded /></TableExpand>
	</>;
}

function TableMenu({ table, copy, expanded }: { table(): HTMLTableElement | null | undefined; copy(text: string): Promise<boolean>; expanded?: boolean }) {
	const made = useRef<(typeof TABLE_COPIES)[number]['made']>(tableDataToMarkdown);
	const { copied, onCopy } = useCopied(async () => {
		const found = table();
		if (!found) return false;
		// Streamdown escapes every pipe in a cell. In TeX that would change a vertical bar into a norm.
		const raw = found.closest<HTMLElement>('.ai-block[data-markdown]')?.dataset.markdown;
		if (made.current === tableDataToMarkdown && raw && maskTableMathPipes(raw) !== raw && displayBlocks(raw, true)[0]?.kind === 'table') return copy(raw);
		const [head = [], ...rows] = tableRows(found).map((row) => [...row.children].filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH').map(cellText));
		return copy(made.current({ headers: head, rows }));
	});
	const said = copied ? t('已复制') : expanded ? t('复制全表') : t('复制表格');
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className={`ai-table-copy${copied ? ' is-copied' : ''}`} aria-label={said} title={said}>
					{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
					{expanded && said}
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="ai-table-menu">
				{TABLE_COPIES.map((each) => (
					<DropdownMenuItem
						key={each.name}
						onSelect={() => {
							made.current = each.made;
							onCopy();
						}}
					>
						{t('复制为 {format}', { format: each.name })}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** A table, scrolled across when wider than the panel; its copy button (TableCopy). */
function Table({ node: _node, ...props }: { node?: unknown; [key: string]: unknown }) {
	const context = useContext(BlocksContext);
	const holder = useRef<HTMLDivElement>(null);
	return (
		<div ref={holder} className="ai-table">
			<div className="ai-table-scroll">{createElement('table', props)}</div>
			{context && <TableCopy table={() => holder.current?.querySelector('table')} copy={context.copy} />}
		</div>
	);
}

const COMPONENTS = {
	...Object.fromEntries(PLAIN_TAGS.map((tag) => [tag, plain(tag)])),
	table: Table,
	// A block of code marked as one (Streamdown's way), for Code.
	pre: ({ children }: { children?: ReactNode }) => (isValidElement(children) ? cloneElement(children as ReactElement<{ 'data-block'?: string }>, { 'data-block': 'true' }) : children),
	code: Code,
	'ai-math': MathView,
	'ai-cite': CiteChip,
} as never;

/** The whole of a block (from before its handle to its end), as the browser selects it. */
export function wholeOf(block: HTMLElement): Range {
	const range = document.createRange();
	range.selectNodeContents(block);
	return range;
}

/** Whether `range` is the whole of `block`. */
export const isWhole = (range: Range, block: HTMLElement) => {
	const whole = wholeOf(block);
	return range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0 && range.intersectsNode(block);
};

/**
 * A block of an answer: its handle, then it. The handle dragged: the block into the article. Clicked: the block picked
 * (selected whole, shown as the article's blocks selected are; ⌘C copies it) and its menu: 复制 (its Markdown, and the
 * RetainNote's own kind: pasted in an article it is the block again), 插入到页面 (where the article's caret is).
 */
function AnswerBlock(props: BlockProps) {
	const { metas, rehypePlugins } = useContext(BlocksContext)!;
	const meta = metas.current[props.index];
	// Words fade in at the answer's end alone. A block with FADING after it is drawn as it stays, without a <span> around
	// each word: a long answer had thousands of them to style and lay out at every word, and to take off once it was over.
	const block = props.animatePlugin && props.index < metas.current.length - FADING ? { ...props, animatePlugin: null, rehypePlugins } : props;
	return meta ? <HandledBlock block={block} meta={meta} /> : <Block {...block} />;
}

/** How many blocks at an answer's end their words fade in in. */
const FADING = 2;

const same = (a: object, b: object, but?: string) => {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key === but || (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key]);
};

/**
 * The block and its handle, drawn again only when it is another: at each word that comes in, Streamdown draws every
 * block of the answer again. (`animatePlugin`: whether there is one, as Streamdown's own Block compares it.)
 */
const HandledBlock = memo(function HandledBlock({ block: props, meta }: { block: BlockProps; meta: Meta }) {
	const context = useContext(BlocksContext)!;
	const holder = useRef<HTMLDivElement>(null);
	const [menu, setMenu] = useState(false);
	const [picked, setPicked] = useState(false);
	// Picked while the selection is it whole: let go of once it is anything else.
	useEffect(() => {
		if (!picked) return;
		const changed = () => {
			const block = holder.current;
			const selection = document.getSelection();
			if (!block || !selection || selection.isCollapsed || !selection.rangeCount || !isWhole(selection.getRangeAt(0), block)) setPicked(false);
		};
		document.addEventListener('selectionchange', changed);
		return () => document.removeEventListener('selectionchange', changed);
	}, [picked]);
	const pick = () => {
		const block = holder.current;
		const selection = document.getSelection();
		if (!block || !selection) return;
		selection.removeAllRanges();
		selection.addRange(wholeOf(block));
		setPicked(true);
	};
	return (
		<div ref={holder} className={`${meta.className}${picked ? ' is-picked' : ''}`} data-markdown={meta.source} data-fold-key={meta.key} data-copy-original={meta.folded ? '' : undefined}>
			<button
				type="button"
				className="ai-block-handle"
				draggable
				title={t('点开：复制、插入到页面；拖到页面里')}
				aria-label={t('这一块的菜单')}
				aria-haspopup="menu"
				aria-expanded={menu}
				onDragStart={(event) => {
					const block = event.currentTarget.parentElement!;
					event.dataTransfer.setData(RETAINNOTE_MARKDOWN_DRAG_TYPE, meta.source);
					event.dataTransfer.setData('text/plain', meta.source);
					event.dataTransfer.effectAllowed = 'copy';
					event.dataTransfer.setDragImage(block, 0, 0);
					block.classList.add('is-dragged');
				}}
				onDragEnd={(event) => event.currentTarget.parentElement!.classList.remove('is-dragged')}
				// The block picked is not words selected: no bar of 复制, 引用, 问问 over it (Transcript.tsx), its menu instead.
				onMouseUp={(event) => event.stopPropagation()}
				onClick={() => {
					pick();
					setMenu(true);
				}}
			/>
			<button type="button" ref={prepareBlockCopy} />
			{/* Where the menu opens (the handle itself is dragged, not a menu's trigger). */}
			<DropdownMenu open={menu} onOpenChange={setMenu} modal={false}>
				<DropdownMenuTrigger asChild>
					<span className="ai-block-anchor" aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="ai-block-menu" onCloseAutoFocus={(event) => event.preventDefault()}>
					<DropdownMenuItem
						onSelect={() => {
							const block = holder.current;
							if (block) void copyBlock(block);
						}}
					>
						<Copy aria-hidden />
						{t('复制')}
					</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => context.insert(meta.source)}>
						<ArrowDownToLine aria-hidden />
						{t('插入到页面')}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<Block {...props} />
		</div>
	);
}, (before, after) => same(before.meta, after.meta) && same(before.block, after.block, 'animatePlugin') && !before.block.animatePlugin === !after.block.animatePlugin);

/**
 * While words come in, each new one fades in (Streamdown's animate plugin and its styles.css: 150 ms; what was there
 * already stays as it is), and a dot follows the last of them (its `caret`, drawn by ai-panel.css), not after a code
 * block or a table still being written.
 */
const ANIMATED: AnimateOptions = { animation: 'fadeIn', duration: 150, easing: 'ease-out' };

/**
 * An answer's Markdown drawn (above). `streaming`: words still coming in (what is not closed yet drawn as if it were, a
 * plugin's block not closed waited for, the new words faded in, a dot after them). `insert`: what a block's handle puts
 * in the article; `copy`: how a table is copied. `originals`: it is a fold of an answer (回答折叠), each of its blocks
 * standing for these words as written (what its handle drags, copies, puts in the page).
 */
export function AnswerMarkdown({ text: markdown, className, pages, blocks = false, streaming = false, insert, copy, originals }: { text: string; className: string; pages: PageRef[]; blocks?: boolean; streaming?: boolean; insert(markdown: string): void; copy(text: string): Promise<boolean>; originals?: { folded: string; original: string; key?: string }[] }) {
	const key = pagesKey(pages);
	// An `<svg>` written as HTML made an ```svg block (inline-svg.ts), only the new words scanned as they come.
	const svgScan = useRef<InlineSvgState | undefined>(undefined);
	svgScan.current = fenceInlineSvgIncremental(markdown, streaming, svgScan.current);
	const shown = svgScan.current.output;
	const rehypePlugins = useMemo((): PluggableList => [[rehypeAnswer, { pages: key }]], [key]);
	const metas = useRef<Meta[]>([]);
	const folds = useRef(originals);
	folds.current = originals;
	// Streamdown cuts what it is given (the words so far, closed) with this: our blocks, by our Markdown's rules.
	// While they come in, only their end read again (displayBlockReader); all of them once, when they are all there.
	const read = useMemo(() => {
		const reader = streaming ? displayBlockReader(blocks) : (words: string) => displayBlocks(words, blocks);
		let last: { words: string; blocks: DisplayBlock[] } | null = null;
		return (words: string) => (last?.words === words ? last : (last = { words, blocks: reader(words) })).blocks;
	}, [blocks, streaming]);
	const split = useMemo(
		() => (words: string) => {
			const { contents, metas: found } = splitBlocks(words, read);
			metas.current = folds.current?.length ? withOriginals(found, folds.current) : found;
			return contents;
		},
		[read],
	);
	// A fold's parts known anew (opened, another level) with the same words: its blocks told again (Streamdown keeps a
	// block drawn while its words are the same; a new context draws its blocks again).
	useMemo(() => {
		if (originals?.length) metas.current = withOriginals(splitBlocks(shown, read).metas, originals);
	}, [shown, originals, read]);
	const context = useMemo(() => ({ metas, insert, copy, answer: blocks, originals, rehypePlugins }), [insert, copy, blocks, originals, rehypePlugins]);
	return (
		<BlocksContext.Provider value={context}>
			<Streamdown
				className={className}
				data-host=""
				data-pages={key}
				data-streaming={streaming ? '' : undefined}
				mode="streaming"
				isAnimating={streaming}
				animated={ANIMATED}
				caret="circle"
				parseIncompleteMarkdown={streaming}
				remend={REMEND}
				controls={false}
				remarkPlugins={REMARK_PLUGINS}
				rehypePlugins={rehypePlugins}
				urlTransform={defaultUrlTransform}
				components={COMPONENTS}
				parseMarkdownIntoBlocksFn={split}
				BlockComponent={blocks ? AnswerBlock : Block}
			>
				{shown}
			</Streamdown>
		</BlocksContext.Provider>
	);
}
