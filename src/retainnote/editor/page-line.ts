import type { Node as ProseNode } from '@milkdown/prose/model';

import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import { parseArticle } from '@blog/markdown/syntax.mjs';

/** The article a paragraph links to when it is that link and nothing else; null for any other block. */
export function pageLinked(node: ProseNode): string | null {
	if (node.type.name !== 'paragraph' || !node.childCount) return null;
	let href: string | null = null;
	let alone = true;
	node.forEach((child) => {
		const link = child.isText ? child.marks.find((mark) => mark.type.name === 'link') : undefined;
		const address = link ? String(link.attrs.href ?? '') : null;
		if (!address || (href !== null && address !== href)) alone = false;
		href ??= address;
	});
	return alone && href ? (ARTICLE_ADDRESS.exec(href)?.[2] ?? null) : null;
}

type MarkdownNode = { type: string; url?: string; identifier?: string; value?: string; children?: MarkdownNode[] };

/**
 * Whether `source` has a page block of `slug`: a paragraph (in a list or a quote too) that is only its link, as
 * `pageLinked` tells one in the editor. Read as Markdown, so whichever way the link is written.
 */
export function hasPageLine(source: string, slug: string): boolean {
	const root = parseArticle(source) as MarkdownNode;
	const defined = new Map<string, string>();
	const every = (node: MarkdownNode, visit: (node: MarkdownNode) => void) => {
		visit(node);
		for (const child of node.children ?? []) every(child, visit);
	};
	every(root, (node) => {
		if (node.type === 'definition' && node.identifier && !defined.has(node.identifier)) defined.set(node.identifier, node.url ?? '');
	});
	const isIts = (node: MarkdownNode) => {
		const address = node.type === 'link' ? node.url : node.type === 'linkReference' ? defined.get(node.identifier ?? '') : undefined;
		return ARTICLE_ADDRESS.exec(address ?? '')?.[2] === slug;
	};
	let found = false;
	every(root, (node) => {
		if (node.type !== 'paragraph') return;
		const parts = (node.children ?? []).filter((child) => !(child.type === 'text' && !child.value?.trim()));
		if (parts.length && parts.every(isIts)) found = true;
	});
	return found;
}
