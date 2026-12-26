import assert from 'node:assert/strict';
import test from 'node:test';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import remarkInlineMarks from '../plugins/remark-inline-marks.mjs';

type Node = { type: string; tag?: string; value?: string; children?: Node[] };

const processor = () => unified().use(remarkParse).use(remarkGfm).use(remarkInlineMarks).use(remarkStringify);
const read = (source: string) => processor().runSync(processor().parse(source)) as unknown as Node;

test('a tag and its closing tag in one paragraph are one marked run; nested and mixed with bold too', () => {
	const tree = read('H<sub>2</sub>O，<mark>**重点**和 <sup>18</sup>O</mark>，按 <KBD>⌘</KBD>\n');
	const words = tree.children![0]!.children!;
	assert.deepEqual(
		words.map((node) => node.tag ?? node.type),
		['text', 'sub', 'text', 'mark', 'text', 'kbd'],
	);
	const mark = words[3]!;
	assert.deepEqual(
		mark.children!.map((node) => node.tag ?? node.type),
		['strong', 'text', 'sup', 'text'],
	);
});

test('a tag left open, or other HTML, stays HTML as it was', () => {
	const tree = read('只有 <sup>开头\n\n<span>别的</span> <u>下划线</u>\n');
	assert.deepEqual(tree.children![0]!.children!.map((node) => node.type), ['text', 'html', 'text']);
	assert.deepEqual(
		tree.children![1]!.children!.map((node) => node.tag ?? node.type),
		['html', 'text', 'html', 'text', 'u'],
	);
});

test('written back, the marks are the same tags around the same words', () => {
	const source = 'H<sub>2</sub>O，<mark>**重点**和 <sup>18</sup>O</mark>，按 <kbd>⌘</kbd> 和 <u>这里</u>\n';
	assert.equal(String(processor().processSync(source)), source);
	const written = processor().stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: '10' }, { type: 'inlineMark', tag: 'sup', children: [{ type: 'text', value: '-6' }] }] }] } as never);
	assert.equal(written, '10<sup>-6</sup>\n');
});

type Marked = Node & { color?: string };

test('words in a colour, or on one: a span or a mark with data-color, read as its colour and written back so', () => {
	const source = '<span data-color="red" style="color: #d44c47">红字</span>和<mark data-color="blue" style="background: #e7f3f8">蓝底</mark>和<mark>灰底</mark>\n';
	const words = read(source).children![0]!.children! as Marked[];
	assert.deepEqual(
		words.map((node) => [node.tag ?? node.type, node.color ?? '']),
		[['span', 'red'], ['text', ''], ['mark', 'blue'], ['text', ''], ['mark', '']],
	);
	assert.equal(String(processor().processSync(source)), source);
	// Written from a colour alone (as the editor writes it): the light hex for readers that know no names.
	const written = processor().stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'inlineMark', tag: 'span', color: 'green', children: [{ type: 'text', value: '绿' }] }, { type: 'inlineMark', tag: 'mark', color: 'yellow', children: [{ type: 'text', value: '黄底' }] }] }] } as never);
	assert.equal(written, '<span data-color="green" style="color: #448361">绿</span><mark data-color="yellow" style="background: #fbf3db">黄底</mark>\n');
});

test('a whole line in a colour and on one, bold, a link and code in it: read as that, and written back as it was', () => {
	const source = '<mark data-color="yellow" style="background: #fbf3db"><span data-color="red" style="color: #d44c47">字 **粗体**，[链接](https://example.com/a_b) 和 `code`。</span></mark>\n';
	const [mark, ...rest] = read(source).children![0]!.children! as Marked[];
	assert.deepEqual([mark!.tag, mark!.color, rest.length], ['mark', 'yellow', 0]);
	assert.deepEqual((mark!.children![0] as Marked).children!.map((node) => node.type), ['text', 'strong', 'text', 'link', 'text', 'inlineCode', 'text']);
	assert.equal(String(processor().processSync(source)), source);
});

test('a colour read however it is written; a span without one this knows stays HTML, and so do nested spans round it', () => {
	const words = read("<span style='color:red' data-color='PINK'>粉</span> <span data-color=\"teal\">青</span> <mark data-color=\"nope\">底</mark>\n").children![0]!.children! as Marked[];
	assert.deepEqual(words.map((node) => [node.tag ?? node.type, node.color ?? '']), [['span', 'pink'], ['text', ''], ['html', ''], ['text', ''], ['html', ''], ['text', ''], ['mark', '']]);
	// A span of someone else's inside a colour: the colour still ends at its own closing tag.
	const nested = read('<span data-color="red">外<span class="x">里</span>外</span>后\n').children![0]!.children! as Marked[];
	assert.deepEqual(nested.map((node) => node.tag ?? node.type), ['span', 'text']);
	assert.deepEqual(nested[0]!.children!.map((node) => node.type), ['text', 'html', 'text', 'html', 'text']);
});

test('Obsidian’s ==highlight== is read as a highlight; a lone == or one next to a space is not', () => {
	const words = read('这是 ==重点== 和 ==**粗**==，a == b，x==\n').children![0]!.children! as Marked[];
	assert.deepEqual(words.map((node) => node.tag ?? node.type), ['text', 'mark', 'text', 'mark', 'text']);
	assert.equal(words[1]!.children![0]!.value, '重点');
	assert.equal(words[3]!.children![0]!.type, 'strong');
	assert.equal(words[4]!.value, '，a == b，x==');
	// Code is code.
	assert.equal(read('`a==b==c`\n').children![0]!.children![0]!.type, 'inlineCode');
});

test('==highlight== read is written back as ==, a coloured one as its mark', () => {
	assert.equal(String(processor().processSync('这是 ==重点== 和 ==**粗**==\n')), '这是 ==重点== 和 ==**粗**==\n');
	const written = processor().stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'inlineMark', tag: 'mark', marker: '==', color: 'red', children: [{ type: 'text', value: '红底' }] }] }] } as never);
	assert.equal(written, '<mark data-color="red" style="background: #fdebec">红底</mark>\n');
});
