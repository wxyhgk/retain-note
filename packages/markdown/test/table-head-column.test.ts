import assert from 'node:assert/strict';
import { test } from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import remarkTableHeadColumn from '../plugins/remark-table-head-column.mjs';

const TABLE = '| 方法 | 能量 |\n| ---- | ---: |\n| HF | 1 |\n';
const html = async (markdown: string) => String(await unified().use(remarkParse).use(remarkGfm).use(remarkTableHeadColumn).use(remarkRehype).use(rehypeStringify).process(markdown));
const again = (markdown: string) => {
	const processor = unified().use(remarkParse).use(remarkGfm).use(remarkTableHeadColumn, { take: true }).use(remarkStringify);
	return processor.stringify(processor.parse(markdown));
};

test('the first cell of each row is a row title on the page; other tables as they were', async () => {
	assert.match(await html(`<!-- tablehead: column -->\n${TABLE}`), /<tr>\s*<th scope="row" align="left">HF<\/th>\s*<td align="right">1<\/td>/u);
	assert.match(await html(`<!-- tablehead: column -->\n<!-- tableshades: row 2 light -->\n<!-- colwidths: 120 80 -->\n${TABLE}`), /<th scope="row"/u);
	for (const before of ['', '<!-- 别的 -->\n', '<!-- tablehead: column -->\n\n一段。\n\n']) assert.doesNotMatch(await html(before + TABLE), /scope/u);
});

test('read and written back as it was, over the comments of its shades and widths', () => {
	const plain = again(TABLE);
	assert.equal(again(`<!-- tablehead: column -->\n${TABLE}`), `<!-- tablehead: column -->\n${plain}`);
	assert.doesNotMatch(plain, /tablehead/u);
	const read = unified().use(remarkParse).use(remarkGfm).use(remarkTableHeadColumn).parse(`<!-- tablehead: column -->\n${TABLE}`);
	assert.deepEqual(read.children.map((node) => node.type), ['html', 'table']);
});
