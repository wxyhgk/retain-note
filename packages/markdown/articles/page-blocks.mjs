import { visit } from 'unist-util-visit';

import { parseArticle } from '../syntax.mjs';
import { ARTICLE_ADDRESS } from './rules.mjs';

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
	const isIts = (node) => {
		const address = node.type === 'link' ? node.url : node.type === 'linkReference' ? defined.get(node.identifier) : '';
		return ARTICLE_ADDRESS.exec(address ?? '')?.[2] === slug;
	};
	let found = false;
	visit(root, 'paragraph', (node) => {
		const parts = node.children.filter((child) => !(child.type === 'text' && !child.value.trim()));
		if (parts.length && parts.every(isIts)) found = true;
	});
	return found;
}
