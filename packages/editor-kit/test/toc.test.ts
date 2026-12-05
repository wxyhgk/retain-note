import assert from 'node:assert/strict';
import test from 'node:test';

import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { remarkToc } from '../blocks/toc-block.ts';

type Node = { type: string; value?: string; children?: Node[] };

const processor = () => unified().use(remarkParse).use(remarkGfm).use(remarkToc as never).use(remarkStringify);
const read = (source: string) => processor().runSync(processor().parse(source)) as unknown as Node;

test('a line that is [TOC] and nothing else is the block; written back as it was', () => {
	const source = '# 标题\n\n[TOC]\n\n## 第一节\n\n正文\n';
	assert.deepEqual(read(source).children!.map((node) => node.type), ['heading', 'toc', 'heading', 'paragraph']);
	assert.equal(String(processor().processSync(source)), source);
	assert.deepEqual(read('[toc]\n').children!.map((node) => node.type), ['toc']);
	// In a list or a quote too.
	assert.deepEqual(read('> [TOC]\n').children![0]!.children!.map((node) => node.type), ['toc']);
});

test('[TOC] among other words, or a link, stays words', () => {
	for (const source of ['[TOC] 在这里\n', '目录 [TOC]\n', '[TOC](https://example.com)\n', '[TOC]\n\n[TOC]: https://example.com\n']) {
		assert.notEqual(read(source).children![0]!.type, 'toc', source);
	}
	const written = processor().stringify({ type: 'root', children: [{ type: 'toc' }, { type: 'paragraph', children: [{ type: 'text', value: '后' }] }] } as never);
	assert.equal(written, '[TOC]\n\n后\n');
});
