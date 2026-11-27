// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src-tauri/src/web_clip.rs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { fromHtmlIsomorphic as fromHtml } from 'hast-util-from-html-isomorphic';
import { toMdast } from 'hast-util-to-mdast';
import { toText } from 'hast-util-to-text';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { t } from '@blog/i18n/index.mjs';
import { fetchPage, isHtml, isTextType, localAllowed, WebError } from './web-fetch.mjs';
import { renderInBrowser } from './web-render.mjs';

/**
 * A page of the web as a note: its article (the part of the page that is one: <article>, <main>…, else the whole
 * body; what is no article, scripts, menus, forms, taken out first) as the RetainNote's Markdown: headings, lists, tables,
 * code, quotes, links; pictures as links to where they are (not kept here); formulas as formulas ($…$, $$…$$), from
 * KaTeX's and MathJax's pages, MathML, Wikipedia's, and TeX written in the text. Its title: its first <h1>, else
 * og:title, else <title>, a site's name after it taken away. Long ones cut at about 24 000 characters.
 *
 * Fewer than 200 characters read: most likely a page made by its JavaScript (an app's), which a page read over HTTP has
 * nothing of. Then it is shown in a browser without a window (web-render.mjs) and read again; no browser, or still
 * nothing: said so, never anything made up.
 */

/** Fewer characters than this: no article read. */
export const MIN_TEXT = 200;
/** More Markdown than this: cut, at a block's end. */
export const MAX_MARKDOWN = 24_000;

/** What is never an article's: taken out before anything is read. */
const NOISE = new Set(['script', 'style', 'noscript', 'svg', 'iframe', 'form', 'nav', 'header', 'footer', 'aside', 'template', 'button', 'input', 'select', 'textarea', 'dialog', 'object', 'embed', 'canvas']);
/** Where an article is, the first of these that holds one (MIN_TEXT): else the whole body. */
const CONTAINERS = ['article', 'main', '[role=main]', '.article-content', '.post-content', '.entry-content', '.rich_media_content', '.markdown-body', '.content', '#content', '#app'];

const stringifier = unified()
	.use(remarkStringify, { bullet: '-', emphasis: '*', strong: '*', fence: '`', fences: true, rule: '-', listItemIndent: 'one', incrementListMarker: true })
	.use(articleSyntax);

const classesOf = (node) => {
	const value = node.properties?.className;
	return Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(/\s+/u) : [];
};

/** Whether `node` is what a simple selector says: `tag`, `.class`, `#id`, `[name=value]`. */
function matches(node, selector) {
	if (node.type !== 'element') return false;
	if (selector.startsWith('.')) return classesOf(node).includes(selector.slice(1));
	if (selector.startsWith('#')) return node.properties?.id === selector.slice(1);
	const attribute = /^\[(\w+)=["']?([^"'\]]+)["']?\]$/u.exec(selector);
	if (attribute) return String(node.properties?.[attribute[1]] ?? '') === attribute[2];
	return node.tagName === selector;
}

/** The first element under `tree` for which `test` holds, in document order. */
function first(tree, test) {
	for (const child of tree.children ?? []) {
		if (child.type !== 'element') continue;
		if (test(child)) return child;
		const found = first(child, test);
		if (found) return found;
	}
	return null;
}

/** The elements under `tree` for which `test` holds, none inside another found. */
function all(tree, test, found = []) {
	for (const child of tree.children ?? []) {
		if (child.type !== 'element') continue;
		if (test(child)) found.push(child);
		else all(child, test, found);
	}
	return found;
}

/** `tree` with what `drop` says taken out, all the way down. */
function prune(tree, drop) {
	if (!tree.children) return;
	tree.children = tree.children.filter((child) => !drop(child));
	for (const child of tree.children) prune(child, drop);
}

/** Elements hidden on the page (`hidden`, `display: none`): a menu's, a dialog's. */
const hidden = (node) => node.type === 'element' && (node.properties?.hidden === true || /display\s*:\s*none/iu.test(String(node.properties?.style ?? '')));

/** TeX as a page wraps it for MathJax or Wikipedia (`{\displaystyle …}`), unwrapped. */
function cleanTex(tex) {
	let text = String(tex ?? '').trim();
	const wrapped = /^\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}$/u.exec(text);
	if (wrapped) text = wrapped[1].trim();
	return text;
}

/** A formula, made an element of the RetainNote's own for toMdast (`retainnote-math`) to make a formula of; its TeX in it too, as words (or the spaces around it are taken for nothing's). */
const formula = (tex, display) => ({ type: 'element', tagName: 'retainnote-math', properties: { dataTex: tex, dataDisplay: display ? '1' : '' }, children: [{ type: 'text', value: tex }] });

/** The TeX in a formula a page shows: KaTeX's and MathML's annotation, MathML's alttext, Wikipedia's picture's alt. */
function texIn(node) {
	const annotation = first(node, (element) => element.tagName === 'annotation' && /tex/iu.test(String(element.properties?.encoding ?? '')));
	if (annotation) return cleanTex(toText(annotation));
	const math = node.tagName === 'math' ? node : first(node, (element) => element.tagName === 'math');
	if (math?.properties?.alttext) return cleanTex(math.properties.alttext);
	const picture = first(node, (element) => element.tagName === 'img' && classesOf(element).some((name) => name.startsWith('mwe-math-fallback')));
	if (picture?.properties?.alt) return cleanTex(picture.properties.alt);
	return '';
}

/**
 * The page's formulas made formulas (before scripts are taken out: MathJax 2 keeps its TeX in them): KaTeX's
 * (`.katex`, `.katex-display` a block), Wikipedia's (`.mwe-math-element`), MathML (`<math>`, display="block" a block),
 * MathJax 2's `<script type="math/tex">`, a lone fallback picture of Wikipedia's.
 */
function formulasOf(tree) {
	const visit = (parent) => {
		parent.children = (parent.children ?? []).map((node) => {
			if (node.type !== 'element') return node;
			const classes = classesOf(node);
			const type = String(node.properties?.type ?? '');
			if (node.tagName === 'script' && /^math\/tex/iu.test(type)) return formula(cleanTex(toText(node)), /mode\s*=\s*display/iu.test(type));
			const katex = classes.includes('katex-display') || classes.includes('katex') || classes.includes('mwe-math-element') || node.tagName === 'math';
			const picture = node.tagName === 'img' && classes.some((name) => name.startsWith('mwe-math-fallback'));
			if (katex || picture) {
				const tex = texIn(node) || (picture ? cleanTex(node.properties?.alt) : '');
				const display = classes.includes('katex-display') || node.properties?.display === 'block' || classes.some((name) => /display|block/u.test(name)) || Boolean(first(node, (element) => (element.tagName === 'math' && element.properties?.display === 'block') || classesOf(element).some((name) => /mathml-display|fallback-image-display/u.test(name))));
				if (tex) return formula(tex, display);
			}
			visit(node);
			return node;
		});
	};
	visit(tree);
}

/** TeX written in the text (a page MathJax shows once its script runs): `$$…$$`, `\[…\]` blocks; `\(…\)`, `$…$` in a line. */
const TEX_IN_TEXT = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])((?:\\\$|[^$\n]){1,300}?)(?<![\s\\])\$(?![\w$])/gu;

/** Text of the page with TeX in it (TEX_IN_TEXT), made text and formulas; not in code. */
function texOfText(tree) {
	const visit = (parent) => {
		if (parent.type === 'element' && ['pre', 'code', 'kbd', 'samp', 'retainnote-math'].includes(parent.tagName)) return;
		const children = [];
		for (const node of parent.children ?? []) {
			if (node.type !== 'text' || !/[$\\]/u.test(node.value)) {
				if (node.children) visit(node);
				children.push(node);
				continue;
			}
			let at = 0;
			for (const found of node.value.matchAll(TEX_IN_TEXT)) {
				const [whole, block, bracket, inline, dollar] = found;
				const tex = (block ?? bracket ?? inline ?? dollar ?? '').trim();
				// $5 and $10: money, not a formula (TeX has a backslash, a ^, a _, a letter-and-symbol mix…).
				if (dollar !== undefined && !/[\\^_{}=+]|^[A-Za-z]$/u.test(tex)) continue;
				if (found.index > at) children.push({ type: 'text', value: node.value.slice(at, found.index) });
				children.push(formula(tex, block !== undefined || bracket !== undefined));
				at = found.index + whole.length;
			}
			if (at === 0) children.push(node);
			else if (at < node.value.length) children.push({ type: 'text', value: node.value.slice(at) });
		}
		parent.children = children;
	};
	visit(tree);
}

/** An address on the page made whole (from `base`); none for one that leads nowhere (javascript:, a picture in data:). */
function whole(href, base) {
	const text = String(href ?? '').trim();
	if (!text || /^(?:javascript|data|blob|about):/iu.test(text)) return '';
	try {
		return new URL(text, base).href;
	} catch {
		return '';
	}
}

/** Links and pictures pointed at where they are: a picture loaded late (data-src…) by its real address. */
function addressesOf(tree, base) {
	const visit = (node) => {
		for (const child of node.children ?? []) {
			if (child.type !== 'element') continue;
			const properties = child.properties ?? {};
			if (child.tagName === 'img') {
				const late = properties.dataSrc ?? properties.dataOriginal ?? properties.dataLazySrc ?? properties.dataActualsrc;
				const src = whole(late, base) || whole(properties.src, base);
				properties.src = src;
			} else if (child.tagName === 'a' && properties.href !== undefined) {
				properties.href = String(properties.href).startsWith('#') ? '' : whole(properties.href, base);
			}
			visit(child);
		}
	};
	visit(tree);
	// A picture with nowhere to be shown from: nothing.
	prune(tree, (node) => node.type === 'element' && node.tagName === 'img' && !node.properties?.src);
}

/**
 * A site's title made the article's (normalize_article_title): only what is before a site's name after ` | `, ` - `
 * (and the like: ｜ – — _), when there are at least 4 characters before it; spaces made one; still over 60 characters
 * (a summary run on): up to its first 。？！?!; at most 100.
 */
export function normalizeArticleTitle(raw) {
	const trimmed = String(raw ?? '').trim();
	if (!trimmed) return '';
	let cut = trimmed;
	for (const separator of [' | ', '｜', ' - ', ' – ', ' — ', ' _ ']) {
		const at = cut.indexOf(separator);
		if (at >= 4) {
			cut = cut.slice(0, at);
			break;
		}
	}
	let cleaned = cut.split(/\s+/u).filter(Boolean).join(' ').replace(/^[\s|_-]+|[\s|_-]+$/gu, '');
	if (!cleaned) return [...trimmed].slice(0, 100).join('');
	if ([...cleaned].length > 60) {
		const end = /[？?。！!]/u.exec(cleaned);
		if (end && [...cleaned.slice(0, end.index + 1)].length >= 4) cleaned = cleaned.slice(0, end.index + 1).trim();
	}
	return [...cleaned].slice(0, 100).join('');
}

/** Words of an element, spaces made one. */
const wordsOf = (node) => toText(node).replace(/\s+/gu, ' ').trim();

/**
 * The page's article (`html`, read from `url`): its title (normalizeArticleTitle; '' when it has none), its site's
 * name (og:site_name, '' for none), its Markdown, how many characters of text it has (spaces made one).
 * @param {string} html
 * @param {{ url?: string, max?: number }} [options] `max`: how long its Markdown may be (MAX_MARKDOWN)
 */
export function extractArticle(html, { url = 'https://example.invalid/', max = MAX_MARKDOWN } = {}) {
	const tree = fromHtml(html);
	const meta = (name) => {
		const found = first(tree, (node) => node.tagName === 'meta' && (node.properties?.property === name || node.properties?.name === name));
		return String(found?.properties?.content ?? '').trim();
	};
	const ogTitle = meta('og:title');
	const siteName = meta('og:site_name');
	const titleElement = first(tree, (node) => node.tagName === 'title');
	const pageTitle = titleElement ? wordsOf(titleElement) : '';
	formulasOf(tree);
	prune(tree, (node) => node.type === 'comment' || (node.type === 'element' && (NOISE.has(node.tagName) || hidden(node))));
	// Its first heading, menus and headers gone: a site's <title> may be the title, a summary and the site's name.
	const h1 = first(tree, (node) => node.tagName === 'h1');
	const h1Title = h1 ? wordsOf(h1) : '';
	const title = normalizeArticleTitle(h1Title || ogTitle || pageTitle);
	const body = first(tree, (node) => node.tagName === 'body') ?? tree;
	let container = body;
	for (const selector of CONTAINERS) {
		const found = all(body, (node) => matches(node, selector)).find((node) => wordsOf(node).length >= MIN_TEXT);
		if (found) {
			container = found;
			break;
		}
	}
	const text = wordsOf(container);
	addressesOf(container, url);
	texOfText(container);
	const root = /** @type {any} */ (toMdast({ type: 'root', children: container.children ?? [] }, {
		handlers: {
			'retainnote-math': (_state, node) => (node.properties?.dataDisplay ? { type: 'math', value: String(node.properties.dataTex) } : { type: 'inlineMath', value: String(node.properties?.dataTex ?? '') }),
		},
	}));
	liftFormulas(root);
	// The title is the page's own: not again as its first heading.
	const top = root.children.findIndex((node) => node.type !== 'html');
	if (top >= 0 && root.children[top].type === 'heading' && root.children[top].depth === 1) root.children.splice(top, 1);
	const { markdown, truncated } = markdownOf(root, max);
	return { title, site: siteName, markdown, chars: [...text].length, truncated };
}

/** A formula shown as a block inside a paragraph (`<p>… $$x$$ …</p>`), made a block between its two halves. */
function liftFormulas(parent) {
	if (!Array.isArray(parent.children)) return;
	parent.children = parent.children.flatMap((node) => {
		liftFormulas(node);
		if (node.type !== 'paragraph' || !node.children.some((child) => child.type === 'math')) return [node];
		const out = [];
		let words = [];
		const close = () => {
			const first = words[0];
			const last = words.at(-1);
			if (first?.type === 'text') first.value = first.value.trimStart();
			if (last?.type === 'text') last.value = last.value.trimEnd();
			const kept = words.filter((child) => child.type !== 'text' || child.value);
			if (kept.length) out.push({ type: 'paragraph', children: kept });
			words = [];
		};
		for (const child of node.children) {
			if (child.type === 'math') {
				close();
				out.push(child);
			} else {
				words.push(child);
			}
		}
		close();
		return out;
	});
}

/** The tree as Markdown, cut after the block that takes it over `max` (said so at its end). */
function markdownOf(root, max) {
	const blocks = [];
	let length = 0;
	let truncated = false;
	for (const node of root.children) {
		const size = stringifier.stringify({ type: 'root', children: [node] }).length;
		if (length + size > max && blocks.length) {
			truncated = true;
			break;
		}
		blocks.push(node);
		length += size + 2;
	}
	let markdown = stringifier.stringify({ type: 'root', children: blocks }).trim();
	// One block longer than all that (a page that is one long paragraph): cut in it.
	if (markdown.length > max) {
		markdown = markdown.slice(0, max).replace(/\s+\S*$/u, '');
		truncated = true;
	}
	return { markdown: truncated ? `${markdown}\n\n*…（原文太长，后面的没有剪下来）*` : markdown, truncated }; // i18n-ignore: written into the note
}

/**
 * The article at `url` (fetchPage, extractArticle): its title (the site's address when it has none), the site it is
 * on, its address after redirects, its Markdown. Too little text read over HTTP: read again as a browser shows it
 * (`render`; null: not), and still too little, a WebError saying so.
 * @param {string} url
 * @param {{ render?: ((url: string, options: { allowLocal: boolean }) => Promise<string>) | null, fetchOptions?: Parameters<typeof fetchPage>[1] }} [options]
 */
export async function fetchArticle(url, { render = renderInBrowser, fetchOptions = {} } = {}) {
	const page = await fetchPage(url, fetchOptions);
	if (!isHtml(page)) throw new WebError(t('这个网址不是网页文章（{type}）', { type: page.contentType.split(';')[0] || t('不知道是什么') }), 422);
	let article = extractArticle(page.text, { url: page.finalUrl });
	let rendered = false;
	if (article.chars < MIN_TEXT) {
		const read = article.chars;
		if (!render) throw new WebError(t('只读到 {count} 个字：这个网页多半要运行 JavaScript 才显示正文，直接读取拿不到', { count: read }), 422);
		let html;
		try {
			html = await render(page.finalUrl, { allowLocal: fetchOptions.allowLocal ?? localAllowed() });
		} catch (error) {
			throw new WebError(t('只读到 {count} 个字：这个网页多半要运行 JavaScript 才显示正文；用浏览器打开它也没成：{why}', { count: read, why: (error instanceof Error ? error.message : String(error)).split('\n')[0] }), 422);
		}
		article = extractArticle(html, { url: page.finalUrl });
		rendered = true;
		if (article.chars < MIN_TEXT) throw new WebError(t('只读到 {count} 个字，用浏览器打开后也只有 {after} 个字：这个网页没有能剪下来的正文（要登录，或者不是文章）', { count: read, after: article.chars }), 422);
	}
	const site = new URL(page.finalUrl).hostname;
	return { url: page.url, finalUrl: page.finalUrl, title: article.title || site, site, siteName: article.site, markdown: article.markdown, chars: article.chars, truncated: article.truncated, rendered };
}

/** At most so much of a page is read for an AI at all; a part of it (`limit`) at a time. */
const WEB_FETCH_MOST = 200_000;

/**
 * A page of the web for an AI to read (web_fetch): HTML as its article's Markdown (extractArticle, the page's title
 * with it), other text as it is; a part at a time (`offset`, `limit`: 24 000 characters), `next` where the rest goes
 * on. Too little read from a page: said (`note`) that it is most likely made by its JavaScript.
 * @param {{ url: string, offset?: number, limit?: number }} args
 * @param {{ fetchOptions?: Parameters<typeof fetchPage>[1] }} [options]
 */
export async function webFetch({ url, offset = 0, limit = MAX_MARKDOWN }, { fetchOptions = {} } = {}) {
	const page = await fetchPage(url, fetchOptions);
	if (!isTextType(page.contentType)) throw new WebError(t('这个网址不是文字（{type}），读不了', { type: page.contentType.split(';')[0] }), 422);
	let text = page.text;
	let title = '';
	let note = '';
	if (isHtml(page)) {
		const article = extractArticle(page.text, { url: page.finalUrl, max: WEB_FETCH_MOST });
		({ title } = article);
		text = article.markdown;
		if (article.chars < MIN_TEXT) note = t('只读到 {count} 个字：这个网页多半要运行 JavaScript 才显示正文，直接读取拿不到；不要猜它写了什么', { count: article.chars }); // i18n-ignore: for the AI
	} else if (text.length > WEB_FETCH_MOST) {
		text = text.slice(0, WEB_FETCH_MOST);
	}
	const from = Math.max(0, Math.floor(Number(offset) || 0));
	const size = Math.min(MAX_MARKDOWN * 2, Math.max(100, Math.floor(Number(limit) || MAX_MARKDOWN)));
	const part = text.slice(from, from + size);
	const next = from + size < text.length ? from + size : null;
	return { url: page.url, finalUrl: page.finalUrl, contentType: page.contentType, ...(title ? { title } : {}), length: text.length, from, ...(next === null ? {} : { next }), text: part, ...(note ? { note } : {}) };
}
