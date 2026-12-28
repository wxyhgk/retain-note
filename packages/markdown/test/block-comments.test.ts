import assert from 'node:assert/strict';
import { test } from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified, type PluggableList } from 'unified';

import { markdownPlugins } from '../pipeline.mjs';

// What Markdown has no words for is in a comment by its block (callout, toggle, tablehead, tableshades, colwidths):
// several next to each other are each read.
test('a callout’s look and a toggle heading first in it are both read; a table’s after a toggle heading too', async () => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins() as { remarkPlugins: PluggableList; rehypePlugins: PluggableList };
	const source = [
		'> [!TIP] 自选',
		'> <!-- callout: icon 🧪, color blue -->',
		'> <!-- toggle -->',
		'> ### 里面',
		'>',
		'> 里面的正文。',
		'',
		'<!-- toggle -->',
		'## 外面',
		'',
		'<!-- tablehead: column -->',
		'<!-- tableshades: row 2 dark -->',
		'<!-- colwidths: 200 120 -->',
		'| 甲 | 乙 |',
		'| --- | --- |',
		'| 一 | 二 |',
	].join('\n');
	const html = String(await unified().use(remarkParse).use(remarkGfm).use(remarkPlugins).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins).use(rehypeStringify, { allowDangerousHtml: true }).process({ value: source, path: '/x/index.md' }));
	assert.match(html, /🧪/u);
	assert.equal(html.match(/<details[^>]*toggle-heading/gu)?.length, 2, html);
	assert.match(html, /<th scope="row"/u);
	assert.doesNotMatch(html, /<!-- (?:toggle|callout)/u);
});
