import assert from 'node:assert/strict';
import { test } from 'node:test';

import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import remarkToggleHeadings from '../plugins/remark-toggle-headings.mjs';
import rehypeToggleHeadings from '../plugins/rehype-toggle-headings.mjs';

const processor = (options = {}) => unified().use(remarkParse).use(remarkGfm).use(remarkToggleHeadings, options).use(remarkStringify);
const read = (markdown: string, options = {}) => processor(options).parse(markdown) as any;
const again = (markdown: string) => processor().stringify(read(markdown));

test('a heading under the comment is a toggle heading, and is written back so', () => {
	const source = '<!-- toggle -->\n## 推导\n\n正文\n';
	const tree = read(source);
	assert.deepEqual(tree.children.map((node: any) => node.type), ['heading', 'paragraph']);
	assert.equal(tree.children[0].toggle, true);
	assert.equal(tree.children[0].position.start.offset, 0);
	assert.equal(again(source), source);
});

test('the editor keeps the place of the heading itself', () => {
	assert.equal(read('<!-- toggle -->\n## 推导\n', { span: false }).children[0].position.start.line, 2);
});

test('in a quote and a list too; before anything else the comment stays as it is', () => {
	assert.equal(read('> <!-- toggle -->\n> ## 引\n').children[0].children[0].toggle, true);
	for (const source of ['<!-- toggle -->\n\n正文\n', '## 普通\n\n正文\n', '<!-- 别的 -->\n\n## 普通\n']) {
		assert.equal(again(source), source);
		assert.ok(!read(source).children.some((node: any) => node.toggle));
	}
});

const h = (level: number, words: string, toggle = false): any => ({ type: 'element', tagName: `h${level}`, properties: toggle ? { dataToggleHeading: '', id: words } : { id: words }, children: [{ type: 'text', value: words }] });
const p = (words: string): any => ({ type: 'element', tagName: 'p', properties: {}, children: [{ type: 'text', value: words }] });
/** The tree as nested words: `[heading, ...held]` for a toggle heading. */
const shape = (nodes: any[]): any[] => nodes.map((node) => (node.tagName === 'details' ? [node.children[0].children[0].children[0].value, ...shape(node.children.slice(1))] : (node.children[0]?.value ?? node.tagName)));
const folded = (children: any[]) => {
	const tree = { type: 'root', children };
	(rehypeToggleHeadings as any)()(tree);
	return shape(tree.children);
};

test('on the page it holds its section, one in another inside it', () => {
	assert.deepEqual(folded([p('前'), h(2, '甲', true), p('一'), h(3, '乙', true), p('二'), h(3, '丙'), p('三'), h(2, '丁'), p('四')]), ['前', ['甲', '一', ['乙', '二'], '丙', '三'], '丁', '四']);
	assert.deepEqual(folded([h(3, '甲', true), p('一'), h(2, '乙', true), p('二')]), [['甲', '一'], ['乙', '二']]);
	assert.deepEqual(folded([h(2, '甲', true), h(2, '乙', true)]), [['甲'], ['乙']]);
});

test("the article's footnotes and references are not the last section's", () => {
	const notes = { type: 'element', tagName: 'section', properties: { dataFootnotes: true }, children: [] };
	const references = { type: 'element', tagName: 'ol', properties: { className: ['references'] }, children: [] };
	assert.deepEqual(folded([h(1, '甲', true), p('一'), h(2, '参考文献'), references, notes]), [['甲', '一'], '参考文献', 'ol', 'section']);
});
