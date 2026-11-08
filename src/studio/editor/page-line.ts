import type { Node as ProseNode } from '@milkdown/prose/model';

import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';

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
