import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { sanitize } from 'hast-util-sanitize';
import { defaultHandlers } from 'mdast-util-to-hast';
import { normalizeUri } from 'micromark-util-sanitize-uri';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import { splitQuiet } from '@blog/agents/quiet.mjs';
import { answerLinkSyntax } from '@blog/answer-text/cjk-links.ts';
import { blockClass, displayBlocks, withOriginals } from '@blog/answer-text/display-blocks.ts';
import { maskTableMathPipes, restoreTableMathPipes } from '@blog/answer-text/table-math.ts';
import { cutAnswer, render } from '@blog/answer-text/fold.ts';
import { hashText } from '@blog/answer-text/hash.ts';
import { fenceInlineSvg } from '@blog/answer-text/inline-svg.ts';
import { looksLikePath } from '@blog/answer-text/paths.ts';
import { chipTitle, indexOf, isLongCell, linkKind, pageAt, pageOfCode, pictureSource, pictureWords, refWords, TITLE_MARKS, widthAfter } from '@blog/answer-text/references.ts';
import { citationsInText, linesLabel } from '@blog/document/note-citations.ts';
import { t } from '@blog/i18n/index.mjs';
import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { macrosFor } from '@blog/math/macros.mjs';
import { renderMathHtml } from '@blog/math/render.ts';
import { MOLECULE_LANGUAGES } from '@blog/science/parsers/molecule-block.ts';
import { ANSWER_CODE_LIMIT, codeTokens, languageNamed } from '../../ai/code-tokens.ts';

const PLUGIN_LANGUAGES = ['bookmark', 'compare', 'energy', 'widget', ...MOLECULE_LANGUAGES];
const MATH_MAX_CHARS = 4_096;
const MATH_TAGS = 'math semantics annotation mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot mstyle mpadded mphantom menclose mover munder munderover mtable mtr mtd mmultiscripts mprescripts none'.split(' ');
const DIMENSION = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:em|ex|px|%)?$/u;
const IMAGE_WIDTH = /^width: \d+(?:\.\d+)?(?:%|px)$/u;
const PLUGIN_HEIGHT = /^min-height: \d+px$/u;
const MATH_STYLE = /^(?:(?:background-color|border-(?:(?:top|right|bottom|left)-)?(?:width|color|style)|color|bottom|height|left|margin(?:-(?:top|right|bottom|left))?|min-width|padding-left|position|text-shadow|top|vertical-align|width):[ #a-z0-9.,%+\-]+;?)+$/iu;
const WEB_URL = /^https?:\/\/[^\s]+$/iu;
const PICTURE_URL = /^\/api\/retainnote\/conversations\/picture\?path=(?:[a-z0-9_!.~*'()-]|%[\da-f]{2})+$/iu;
const ANCHOR = /^#/u;

const schema = {
	tagNames: [...'div span p br hr h1 h2 h3 h4 h5 h6 ul ol li blockquote strong em del s sup sub code pre a img table thead tbody tr th td section input button svg path line rect'.split(' '), ...MATH_TAGS],
	attributes: {
		'*': ['className', 'title', ['id', /^user-content-/u], 'ariaLabel', 'ariaHidden', 'ariaDescribedBy', 'ariaHasPopup', 'ariaExpanded'],
		div: [['dataHost', ''], 'dataRnAnswer', 'dataRnHtmlVersion', 'dataRnBlock', 'dataRnBlockIndex', 'dataMarkdown', 'dataFoldKey', 'dataLanguage', 'dataRnLang', 'dataRnMeta', 'dataRnHighlight', 'dataSource', 'dataTex', 'dataRnMacros', ['style', PLUGIN_HEIGHT]],
		span: ['dataSource', 'dataTex', 'dataRnMacros', ['style', MATH_STYLE]],
		a: [['href', WEB_URL, ANCHOR], ['target', '_blank'], ['rel', 'noopener', 'noreferrer'], ['role', 'link'], ['tabIndex', 0], 'dataTarget', 'dataFilePath', 'dataPage', 'dataRnPage', 'dataCite', 'dataFrom', 'dataTo', 'dataTitle', 'dataWritten', 'dataRnCite', 'dataFootnoteRef', 'dataFootnoteBackref', ['style', MATH_STYLE]],
		img: [['src', WEB_URL, PICTURE_URL], 'alt', ['loading', 'lazy'], ['style', IMAGE_WIDTH]],
		code: ['dataFilePath', ['role', 'link'], ['tabIndex', 0]],
		pre: ['dataRnFallback'],
		input: [['type', 'checkbox'], 'checked', 'disabled'],
		button: [['type', 'button'], 'dataCopy', 'dataRnHandle', ['draggable', 'true']],
		ol: ['start'],
		td: [['align', 'left', 'center', 'right']],
		th: [['align', 'left', 'center', 'right']],
		section: ['dataFootnotes'],
		math: [['xmlns', 'http://www.w3.org/1998/Math/MathML'], ['display', 'block']],
		annotation: [['encoding', 'application/x-tex']],
		svg: [['xmlns', 'http://www.w3.org/2000/svg'], ['width', DIMENSION], ['height', DIMENSION], 'viewBox', 'preserveAspectRatio', ['fill', 'none'], ['stroke', 'currentColor'], ['strokeWidth', DIMENSION], ['strokeLinecap', 'round'], ['strokeLinejoin', 'round']],
		path: [['d', /^[\d.,+\-a-z\s]+$/iu]],
		line: ['x1', 'y1', 'x2', 'y2', 'strokeWidth'].map((property) => [property, DIMENSION]),
		rect: ['x', 'y', 'width', 'height', 'rx'].map((property) => [property, DIMENSION]),
		...Object.fromEntries(MATH_TAGS.filter((tag) => tag !== 'math' && tag !== 'annotation').map((tag) => [tag, [
			'mathvariant', 'mathsize', 'mathcolor', 'mathbackground', 'displaystyle', 'scriptlevel', 'accent', 'accentunder', 'stretchy', 'fence', 'separator', 'lspace', 'rspace', 'minsize', 'maxsize', 'height', 'width', 'depth', 'voffset', 'notation', 'rowspacing', 'columnspacing', 'columnalign', 'rowalign', 'columnlines', 'rowlines', 'linethickness', 'frame', ['href', ANCHOR],
		]])),
	},
	strip: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'textarea', 'select', 'link', 'meta', 'base'],
	protocols: { href: ['https', 'http'], src: ['https', 'http'] },
	clobber: [],
	required: { input: { disabled: true, type: 'checkbox' }, button: { type: 'button' } },
};

const element = (tagName, properties = {}, children = []) => ({ type: 'element', tagName, properties, children });
const text = (value) => ({ type: 'text', value });
const wordsOf = (node) => node.type === 'text' ? node.value : (node.children ?? []).map(wordsOf).join('');
const classes = (node) => node.properties.className ?? [];
const renderer = unified().use(rehypeStringify).freeze();
/** An answer read as the panel reads it (ai-streamdown.tsx): as an article, its bare links ending where Chinese begins. */
const answerParser = unified().use(remarkParse).use([...articleSyntax, restoreTableMathPipes, ...answerLinkSyntax]).freeze();
const parseAnswer = (source) => answerParser.runSync(answerParser.parse(source));
const convert = (tree, options) => unified().use(remarkRehype, options).runSync(tree);
const COPY_ICON = element('svg', { viewBox: '0 0 24 24', width: '14', height: '14', fill: 'none', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round', ariaHidden: 'true' }, [
	element('rect', { x: '8', y: '8', width: '14', height: '14', rx: '2' }),
	element('path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }),
]);

function dropRawHtml(node) {
	if (!Array.isArray(node.children)) return;
	node.children = node.children.filter((child) => child.type !== 'html');
	for (const child of node.children) dropRawHtml(child);
}

function parsedAnswer(markdown, isPlugin) {
	const cut = cutAnswer(markdown, { picture: isPlugin });
	const { originals } = render(cut, { source: 'rule', rungs: [], gist: '' }, 1);
	const blocks = withOriginals(displayBlocks(markdown, true), originals);
	const tree = parseAnswer(maskTableMathPipes(markdown));
	const footnoteSuffix = tree.children.filter(({ type }) => type === 'footnoteDefinition')
		.map(({ position }) => markdown.slice(position.start.offset, position.end.offset)).join('\n\n');
	const references = new Map();
	const visit = (node) => {
		if (node.type === 'footnoteReference') {
			const identifier = String(node.identifier).toUpperCase();
			let record = references.get(identifier);
			if (!record) {
				record = { number: references.size + 1, count: 0 };
				references.set(identifier, record);
			}
			record.count += 1;
		}
		for (const child of node.children ?? []) visit(child);
	};
	visit(tree);
	const blocksTree = { type: 'root', children: blocks.flatMap((block, index) => {
		const parsed = parseAnswer(footnoteSuffix ? `${block.content}\n\n${footnoteSuffix}` : block.content);
		parsed.children = parsed.children.filter(({ type }) => type !== 'definition' && type !== 'footnoteDefinition');
		dropRawHtml(parsed);
		if (parsed.children.length === 0) return [];
		return [{
			type: 'answerBlock',
			data: { hName: 'div', hProperties: { className: blockClass(block).split(' '), dataRnBlockIndex: index, dataMarkdown: block.source, dataFoldKey: block.key } },
			children: parsed.children,
		}];
	}) };
	dropRawHtml(tree);
	return { blocksTree, footnoteTree: tree, references };
}

function pageLink(page, children, withIcon = true) {
	const label = element('span', { className: ['ai-page-title'] }, children);
	const icon = element('span', { className: ['ai-page-icon'], ariaHidden: 'true' }, page.icon ? [text(page.icon)] : []);
	return element('a', { className: ['ai-page-link'], dataPage: page.slug, dataRnPage: '', tabIndex: 0, role: 'link' }, withIcon ? [icon, label] : [label]);
}

function citedLine(ref, page, written) {
	if (!page) {
		const title = ref.slug ? t('没有这篇笔记：{slug}', { slug: ref.slug }) : t('不是笔记里的文章：{path}', { path: ref.path });
		return element('span', { className: ['ai-cite-unknown'], title }, [text(written)]);
	}
	const lines = ref.from === ref.to ? t('第 {from} 行', { from: ref.from }) : t('第 {from}–{to} 行', { from: ref.from, to: ref.to });
	return element('a', { className: ['ai-cite'], dataCite: page.slug, dataFrom: ref.from, dataTo: ref.to, dataTitle: page.title, dataWritten: written, dataRnCite: '', tabIndex: 0, role: 'link', ariaLabel: t('《{title}》{lines}', { title: page.title, lines }) }, [
		element('span', { className: ['ai-cite-title'] }, [text(chipTitle(page.title))]),
		element('span', { className: ['ai-cite-lines'] }, [text(linesLabel(ref.from, ref.to))]),
	]);
}

/** Replace ordered non-overlapping spans of a text node while preserving its surrounding text. */
function replaceText(value, replacements) {
	const parts = [];
	let last = 0;
	for (const { start, end, node } of replacements) {
		if (start > last) parts.push(text(value.slice(last, start)));
		parts.push(node);
		last = end;
	}
	if (last < value.length) parts.push(text(value.slice(last)));
	return parts;
}

function titleLinks(value, pages) {
	if (!value.includes('《')) return [text(value)]; // i18n-ignore: title delimiters
	const replacements = [];
	for (const match of value.matchAll(TITLE_MARKS)) {
		const page = pages.byTitle.get(match[1].trim());
		if (page) replacements.push({ start: match.index + 1, end: match.index + match[0].length - 1, node: pageLink(page, [text(match[1])], false) });
	}
	return replaceText(value, replacements);
}

function referencesIn(value, pages) {
	if (!pages) return [text(value)];
	const ranges = value.includes('#L') ? citationsInText(value) : [];
	return replaceText(value, ranges.map(({ start, end, source, refs }) => ({
		start,
		end,
		node: element('span', { className: ['ai-cites'], dataSource: source }, refs.map((ref) => citedLine(ref, pages.bySlug.get(ref.slug), refs.length === 1 ? source : refWords(ref)))),
	}))).flatMap((node) => node.type === 'text' ? titleLinks(node.value, pages) : [node]);
}

/** Cap generated KaTeX dimensions as a second bound on model-provided TeX. */
function boundMathStyles(node) {
	if (node.type !== 'element') return;
	if (typeof node.properties.style === 'string') {
		node.properties.style = node.properties.style.replace(/(-?)(\d+(?:\.\d+)?)(em|ex|px|%)/giu, (_match, sign, amount, unit) => {
			const bounded = Math.min(Number(amount), 64);
			return `${sign}${bounded}${unit}`;
		});
	}
	for (const child of node.children ?? []) boundMathStyles(child);
}

function scopeFootnoteLabel(node, prefix) {
	if (node.type !== 'element') return;
	if (node.tagName === 'h2' && node.properties.id === 'footnote-label') node.properties.id = `${prefix}footnote-label`;
	for (const child of node.children ?? []) scopeFootnoteLabel(child, prefix);
}

function math(code, display, { macros, macrosHash }) {
	const tex = wordsOf(code);
	const drawn = tex.length <= MATH_MAX_CHARS ? renderMathHtml(tex, display, undefined, { mathml: true, macros: { ...macros }, maxSize: 64 }) : { error: t('公式太长，无法预渲染') };
	const properties = { className: [display ? 'ai-math-display' : 'ai-math'], dataTex: tex, dataRnMacros: macrosHash, ...(drawn.error ? { title: drawn.error } : {}) };
	const children = drawn.error ? [text(tex)] : fromHtmlIsomorphic(drawn.html, { fragment: true }).children;
	for (const child of children) boundMathStyles(child);
	return element(display ? 'div' : 'span', properties, children);
}

function codeBlock(pre, code, { isPlugin, codeBlocks }) {
	const language = classes(code).map((part) => /^language-([\w+-]+)$/u.exec(part)?.[1]).find(Boolean) ?? '';
	const source = wordsOf(code).replace(/\n$/u, '');
	const meta = code.properties.dataMeta;
	if (language && isPlugin(language)) {
		const height = /(?:^|\s)height=["']?(\d+)/u.exec(meta ?? '')?.[1];
		const fence = '`'.repeat(Math.max(3, ...[...source.matchAll(/`+/gu)].map(({ 0: run }) => run.length + 1)));
		return element('div', {
			className: ['ai-preview'], dataRnBlock: 'plugin', dataRnLang: language, dataRnMeta: meta ?? '',
			dataSource: `${fence}${language}${meta ? ` ${meta}` : ''}\n${source}\n${fence}`,
			...(height ? { style: `min-height: ${Math.min(Number(height), 600)}px` } : {}),
		}, [element('pre', { dataRnFallback: '' }, [code])]);
	}
	const label = t('复制代码');
	const card = element('div', { className: ['ai-code', 'is-headed'], dataLanguage: language || undefined, dataRnBlock: 'code', dataRnLang: language, dataRnMeta: meta, dataRnHighlight: 'none' }, [
		element('div', { className: ['ai-code-head'] }, [
			element('span', { className: ['ai-code-language'] }, [text(language || t('代码'))]),
			element('button', { type: 'button', className: ['ai-copy'], dataCopy: source, title: label, ariaLabel: label }, [COPY_ICON, element('span', { className: ['ai-copy-words'] }, [text(t('复制'))])]),
		]),
		pre,
	]);
	if (language && source && source.length <= ANSWER_CODE_LIMIT) codeBlocks.push({ card, code, language, source });
	return card;
}

async function highlightBlock({ card, code, language, source }) {
	try {
		const support = await languageNamed(language);
		if (!support) return;
		code.children = codeTokens(support, source).map(([words, classes]) =>
			classes ? element('span', { className: classes.split(' ') }, [text(words)]) : text(words));
		delete card.properties.dataRnHighlight;
	} catch {
		// Keep the plain code and let the client try its highlighter.
	}
}

function link(node, pages) {
	const href = node.properties.href ?? '';
	const goes = linkKind(href);
	if (goes.kind === 'anchor') return node;
	const page = pages && pageAt(href, pages);
	if (page) return pageLink(page, node.children);
	if (goes.kind === 'web' && WEB_URL.test(href)) Object.assign(node.properties, { target: '_blank', rel: ['noopener', 'noreferrer'] });
	else {
		delete node.properties.href;
		if (goes.filePath !== undefined) Object.assign(node.properties, { dataTarget: href, dataFilePath: goes.filePath, className: ['ai-file-ref'], role: 'link', tabIndex: 0 });
		else if (/^[a-z][a-z\d+.-]*:/iu.test(href)) return text(wordsOf(node));
		else node.properties.dataTarget = href;
	}
	return node;
}

function picture(node, after) {
	const src = node.properties.src && pictureSource(node.properties.src);
	if (src === null || !src || (!WEB_URL.test(src) && !PICTURE_URL.test(src))) return text(pictureWords(node.properties.alt ?? ''));
	node.properties.src = src;
	node.properties.loading = 'lazy';
	const size = after?.type === 'text' ? widthAfter(after.value) : null;
	if (size) {
		node.properties.style = `width: ${size.width}`;
		after.value = size.rest;
	}
	return node;
}

function blockHandle() {
	return element('button', {
		type: 'button', className: ['ai-block-handle'], dataRnHandle: '', draggable: 'true',
		title: t('点开：复制、插入到页面；拖到页面里'), ariaLabel: t('这一块的菜单'), ariaHasPopup: 'menu', ariaExpanded: 'false',
	});
}

function prepare(node, context, { references = true } = {}) {
	const children = [];
	for (const child of node.children) {
		const previous = children.at(-1);
		if (child.type === 'text' && previous?.type === 'text') previous.value += child.value;
		else children.push(child);
	}
	node.children = children.flatMap((child, at) => {
		if (child.type === 'text' && references) return referencesIn(child.value, context.pages);
		if (child.type !== 'element') return [child];
		if (child.tagName === 'pre' && child.children[0]?.tagName === 'code') {
			const code = child.children[0];
			return [classes(code).includes('math-display') ? math(code, true, context) : codeBlock(child, code, context)];
		}
		if (child.tagName === 'code') {
			if (classes(child).includes('math-inline')) return [math(child, false, context)];
			const written = wordsOf(child).trim();
			const page = context.pages && pageOfCode(written, context.pages);
			if (page) return [pageLink(page, [child])];
			if (references && looksLikePath(written)) Object.assign(child.properties, { dataFilePath: written, className: ['ai-file-ref'], role: 'link', tabIndex: 0 });
			return [child];
		}
		if (child.tagName === 'img') return [picture(child, children[at + 1])];
		if (child.tagName === 'td' || child.tagName === 'th') {
			if (isLongCell(wordsOf(child))) child.properties.className = ['is-long'];
		}
		prepare(child, context, { references: references && child.tagName !== 'a' });
		if (child.tagName === 'a') return [link(child, context.pages)];
		if (child.tagName === 'table') return [element('div', { className: ['ai-table'], dataRnBlock: 'table' }, [element('div', { className: ['ai-table-scroll'] }, [child])])];
		if (child.properties.dataRnBlockIndex !== undefined) child.children.unshift(blockHandle());
		if (child.properties.id === 'footnote-label') child.properties.id = `${context.footnotePrefix}footnote-label`;
		if (child.properties.dataFootnoteRef) child.properties.ariaDescribedBy = [`${context.footnotePrefix}footnote-label`];
		return [child];
	});
}

/** Render a completed reply using the same display blocks and Markdown syntax as the AI panel. */
export async function renderAnswerHtml(source, { macros = macrosFor(null), macrosHash, pages, htmlVersion, pluginLanguages = [], answerId } = {}) {
	const markdown = fenceInlineSvg(splitQuiet(source).text, false);
	if (typeof macros !== 'object' || macros === null || Array.isArray(macros)) macros = macrosFor(null);
	const knownFences = new Set([...PLUGIN_LANGUAGES, ...pluginLanguages]);
	const isPlugin = (language) => knownFences.has(language.toLowerCase());
	const footnotePrefix = `user-content-${hashText(answerId ?? source)}-`;
	const { blocksTree, footnoteTree, references } = parsedAnswer(markdown, isPlugin);
	const footnoteUsage = new Map();
	const handlers = {
		code(state, node) {
			const result = defaultHandlers.code(state, node);
			const code = result.children?.[0];
			if (code?.type === 'element' && node.meta) code.properties.dataMeta = node.meta;
			return result;
		},
		footnoteReference(state, node) {
			const identifier = String(node.identifier).toUpperCase();
			const record = references.get(identifier);
			if (!record) return defaultHandlers.footnoteReference(state, node);
			const usage = (footnoteUsage.get(identifier) ?? 0) + 1;
			footnoteUsage.set(identifier, usage);
			const safeId = normalizeUri(identifier.toLowerCase());
			const link = element('a', {
				href: `#${footnotePrefix}fn-${safeId}`,
				id: `${footnotePrefix}fnref-${safeId}${usage > 1 ? `-${usage}` : ''}`,
				dataFootnoteRef: true,
				ariaDescribedBy: [`${footnotePrefix}footnote-label`],
			}, [text(String(record.number))]);
			const reference = element('sup', {}, [link]);
			state.patch(node, link);
			state.patch(node, reference);
			return state.applyData(node, reference);
		},
	};
	const codeBlocks = [];
	const common = { macros: { ...macros }, macrosHash: macrosHash ?? hashText(JSON.stringify(Object.entries(macros).sort(([left], [right]) => left.localeCompare(right)))), pages: pages?.length ? indexOf(pages) : null, isPlugin, codeBlocks };
	let tree = convert(blocksTree, { handlers });
	prepare(tree, common);
	const footnoteInput = { type: 'root', children: footnoteTree.children };
	dropRawHtml(footnoteInput);
	const footnotes = convert(footnoteInput, { clobberPrefix: footnotePrefix }).children.find((child) => child.type === 'element' && child.tagName === 'section' && child.properties.dataFootnotes);
	if (footnotes) {
		scopeFootnoteLabel(footnotes, footnotePrefix);
		const section = { type: 'root', children: [footnotes] };
		prepare(section, common);
		tree.children.push(...section.children);
	}
	tree.children = [element('div', { className: ['ai-message'], dataHost: '', dataRnAnswer: '', ...(htmlVersion ? { dataRnHtmlVersion: htmlVersion } : {}) }, tree.children)];
	await Promise.all(codeBlocks.map(highlightBlock));
	return renderer.stringify(sanitize(tree, schema));
}
