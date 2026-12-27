import { visit } from 'unist-util-visit';

import { parseArticle } from '../syntax.mjs';
import { ARTICLE_ADDRESS } from './rules.mjs';

/**
 * The page a paragraph is the block of: it links to that page and says nothing else. Null for any other node.
 * `definitions`: the addresses of the article's link definitions, by identifier.
 * @param {{ type: string, children?: any[] }} node
 * @param {ReadonlyMap<string, string>} definitions
 * @returns {string | null}
 */
export function pageBlockOf(node, definitions) {
	if (node.type !== 'paragraph') return null;
	const parts = (node.children ?? []).filter((child) => !(child.type === 'text' && !child.value.trim()));
	const pages = parts.map((child) => {
		const address = child.type === 'link' ? child.url : child.type === 'linkReference' ? definitions.get(child.identifier) : '';
		return ARTICLE_ADDRESS.exec(address ?? '')?.[2] ?? null;
	});
	return pages.length && pages.every((page) => page && page === pages[0]) ? pages[0] : null;
}

/**
 * Whether `source` has a page block of `slug`: a paragraph (in a list or a quote too) that is only its link, as the
 * editor tells one (page-line.ts). Read as Markdown, so whichever way the link is written.
 * @param {string} source
 * @param {string} slug
 */
export function hasPageBlock(source, slug) {
	const root = parseArticle(source);
	const defined = new Map();
	visit(root, 'definition', (node) => {
		if (!defined.has(node.identifier)) defined.set(node.identifier, node.url);
	});
	let found = false;
	visit(root, 'paragraph', (node) => {
		if (pageBlockOf(node, defined) === slug) found = true;
	});
	return found;
}
