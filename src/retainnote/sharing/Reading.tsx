import { createElement, useMemo, type ReactNode } from 'react';
import { unified } from 'unified';
import parse from 'remark-parse';
import gfm from 'remark-gfm';
import rehype from 'remark-rehype';
import type { RootContent } from 'hast';
import { t } from '@blog/i18n/index.mjs';

const processor = unified().use(parse).use(gfm).use(rehype);
const safe = new Set('p br hr pre code blockquote em strong del h1 h2 h3 h4 h5 h6 ul ol li table thead tr th td tbody sup sub section'.split(' '));

// No arbitrary HTML or attributes. No remote images, embedded apps, or requests
// to local files when reading a page from another person.
function render(node: RootContent, key: number): ReactNode {
	if (node.type === 'text') return node.value;
	if (node.type !== 'element') return null;
	const { tagName, properties } = node;
	if (tagName === 'input') return properties.checked ? '☑ ' : '☐ ';
	if (tagName === 'img') return t('〔图片 {name}〕', { name: String(properties.alt || '') });
	const children = node.children.map(render);
	if (tagName === 'a' && /^https?:\/\//iu.test(String(properties.href))) {
		return <a key={key} href={String(properties.href)} target="_blank" rel="noreferrer noopener">{children}</a>;
	}
	return createElement(safe.has(tagName) ? tagName : 'span', { key }, children);
}
export function Reading({ source }: { source: string }) {
	const content = useMemo(() => {
		try { return processor.runSync(processor.parse(source)).children.map(render); }
		catch { return <pre>{source}</pre>; }
	}, [source]);
	return <article className="rn-read">{content}</article>;
}
