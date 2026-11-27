// Reading (src/retainnote/reading/): bookmarks found again by their excerpts, after ArcMD's (MIT, Copyright (c) 2026 ArcMD
// contributors); hand-drawn marks written as spans and drawn the same each time, after ArcMD's port of Opensource UI's
// AnnotatedText (MIT, Copyright (c) 2026 Bidyut Kundu).
import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import rehypeArticleHtml from '../packages/markdown/plugins/rehype-article-html.mjs';
import { EXCERPT_RUNES, excerptOf, reattach, stepTo } from '../src/retainnote/reading/bookmark-model.ts';
import { glideShare } from '../src/retainnote/reading/glide.ts';
import { annotationBox, drawLook, fallbackStyle, flattenPath, lineBoxes, LOOKS, lookOf, roughOffset, seedOf } from '../src/retainnote/reading/annotations/looks.ts';
import remarkAnnotations, { readOpening, writeOpening } from '../src/retainnote/reading/annotations/remark-annotations.ts';

test('an excerpt is the start of the block’s words on one line, 80 characters and …; a block without words is named by its kind', () => {
	assert.equal(excerptOf({ kind: 'paragraph', text: '  第一行\n第二行\t  三  ' }), '第一行 第二行 三');
	const long = '长'.repeat(EXCERPT_RUNES + 5);
	assert.equal(excerptOf({ kind: 'paragraph', text: long }), `${'长'.repeat(EXCERPT_RUNES)}…`);
	// Characters, not UTF-16 units: an emoji counts once.
	assert.equal([...excerptOf({ kind: 'paragraph', text: '😀'.repeat(EXCERPT_RUNES + 1) })].length, EXCERPT_RUNES + 1);
	assert.equal(excerptOf({ kind: 'image', text: '', src: './img/plot.png?v=2' }), '图片 · plot.png');
	assert.equal(excerptOf({ kind: 'table', text: '' }), '表格');
	assert.equal(excerptOf({ kind: 'rule', text: '' }), '分隔线');
	assert.equal(excerptOf({ kind: 'paragraph', text: '' }), '空白段落');
});

test('a bookmark is found where it was, else where its words went, else by how they begin; one bookmark per block; none found is lost', () => {
	const kept = [
		{ block: 1, excerpt: '第二段。' },
		{ block: 3, excerpt: '第四段，后来改过。' },
		{ block: 2, excerpt: '删掉的一段。' },
	];
	// As it was.
	assert.deepEqual(reattach(kept.slice(0, 1), ['第一段。', '第二段。']), [1]);
	// Two paragraphs written above, the fourth's end rewritten, the third deleted.
	assert.deepEqual(reattach(kept, ['新一。', '新二。', '第一段。', '第二段。', '第四段，后来改过。还补了。']), [3, 4, null]);
	// The same words twice: the nearest to where it was, each block taken once.
	assert.deepEqual(reattach([{ block: 4, excerpt: '重复。' }, { block: 0, excerpt: '重复。' }], ['重复。', 'a', 'b', 'c', 'x', '重复。']), [5, 0]);
	// A kind of block named (表格) is found only near where it was.
	assert.deepEqual(reattach([{ block: 0, excerpt: '表格' }], ['a', 'b', 'c', 'd', 'e', '表格']), [null]);
	assert.deepEqual(reattach([{ block: 3, excerpt: '表格' }], ['a', 'b', 'c', 'd', '表格']), [4]);
	// Too few words to go by their start.
	assert.deepEqual(reattach([{ block: 0, excerpt: '短。' }], ['短。改了']), [null]);
});

test('⌃⌘↑ ⌃⌘↓ go to the bookmark before or after the caret’s block, round the article', () => {
	assert.equal(stepTo([30, 10, 20], 15, 1), 20);
	assert.equal(stepTo([30, 10, 20], 30, 1), 10);
	assert.equal(stepTo([30, 10, 20], 15, -1), 10);
	assert.equal(stepTo([30, 10, 20], 10, -1), 30);
	assert.equal(stepTo([], 0, 1), null);
});

test('a glide goes a share of the way each frame, by its time constant; a long pause does not jump', () => {
	assert.ok(Math.abs(glideShare(0.05, 0.05) - (1 - Math.exp(-1))) < 1e-9);
	assert.equal(glideShare(10, 0.05), glideShare(0.25, 0.05));
});

test('the twelve looks are AnnotatedText’s, their paths flattened as ArcMD flattens them', () => {
	assert.deepEqual(LOOKS.map((look) => look.name), ['wavy', 'circle', 'highlight', 'underline', 'line', 'dotted', 'double', 'strike', 'cross', 'arrow', 'bracket', 'box']);
	// A move and a curve: 16 steps of it. Q and T: 8 each.
	assert.equal(flattenPath('M3,6 C40,3 100,3 137,5')[0]!.length, 17);
	assert.equal(flattenPath(lookOf('wavy')!.strokes[0]!.d)[0]!.length, 1 + 17 * 8);
	// Z goes back to the start.
	const closed = flattenPath(lookOf('box')!.strokes[0]!.d)[0]!;
	assert.deepEqual(closed.at(-1), closed[0]);
	assert.deepEqual(flattenPath('M132,3 L142,8 L131,13'), [[[132, 3], [142, 8], [131, 13]]]);
});

test('a mark is drawn the same each time: its roughness seeded by its words, not by where it is', () => {
	const [dx, dy] = roughOffset(12.5, 3.25, 0.035, 7);
	assert.ok(Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5);
	assert.deepEqual(roughOffset(12.5, 3.25, 0.035, 7), [dx, dy]);
	assert.notDeepEqual(roughOffset(12.5, 3.25, 0.035, 8), [dx, dy]);
	const circle = lookOf('circle')!;
	const seed = seedOf('circle真正重要的事');
	assert.deepEqual(drawLook(circle, { w: 120, h: 38 }, 16, seed), drawLook(circle, { w: 120, h: 38 }, 16, seed));
	const [first] = drawLook(circle, { w: 120, h: 38 }, 16, seed);
	assert.equal(first!.kind, 'stroke');
	// The stroke follows the box's height (the font), between 1.2 and 3.4.
	assert.ok(first!.kind === 'stroke' && first.width >= 1.2 && first.width <= 3.4);
	assert.equal(drawLook(lookOf('highlight')!, { w: 80, h: 18 }, 16, 1)[0]!.kind, 'fill');
	assert.deepEqual(drawLook(lookOf('line')!, { w: 80.04, h: 2 }, 16, 1), [{ kind: 'bar', x: 0, y: 0, w: 80, h: 2 }]);
	const dots = drawLook(lookOf('dotted')!, { w: 40, h: 8 }, 16, 1)[0]!;
	assert.ok(dots.kind === 'dots' && dots.cx.length === 5);
});

test('a look’s box sits round the text as AnnotatedText puts it; pieces of one mark on a line are one box', () => {
	assert.deepEqual(annotationBox(lookOf('underline')!, { x: 100, y: 0, w: 100, h: 20 }, 10), { x: 99, y: 14.2, w: 102, h: 5 });
	const circle = annotationBox(lookOf('circle')!, { x: 100, y: 0, w: 100, h: 20 }, 10);
	assert.equal(circle.x, 94.5);
	assert.equal(circle.h, 24);
	// Bold and plain, side by side on one line, and the rest on the next.
	assert.deepEqual(lineBoxes([{ x: 10, y: 0, w: 30, h: 20 }, { x: 40, y: 1, w: 20, h: 18 }, { x: 0, y: 30, w: 25, h: 20 }, { x: 5, y: 5, w: 0, h: 10 }]), [
		{ x: 10, y: 0, w: 50, h: 20 },
		{ x: 0, y: 30, w: 25, h: 20 },
	]);
});

// The plugin as remark takes it (its `this` is the processor).
const annotations = remarkAnnotations as unknown as () => void;
const toTree = (markdown: string) => unified().use(remarkParse).use(annotations).runSync(unified().use(remarkParse).use(annotations).parse(markdown));
const roundTrip = (markdown: string) => String(unified().use(remarkParse).use(remarkStringify).use(annotations).processSync(markdown));

test('a mark is written as a span with its look, its tone and the CSS other readers draw, and read back as it was', () => {
	assert.equal(writeOpening('wavy', 'gray'), '<span style="text-decoration:underline wavy #8F959E" data-mark="wavy" data-mark-color="gray">');
	assert.equal(fallbackStyle('strike', 'black'), 'text-decoration:line-through #37352F');
	assert.deepEqual(readOpening('<span style="x" data-mark="box" data-mark-color="silver">'), { look: 'box', tone: 'silver' });
	assert.deepEqual(readOpening("<span data-mark='circle'>"), { look: 'circle', tone: 'gray' });
	assert.equal(readOpening('<span data-mark="sparkles">'), null);
	assert.equal(readOpening('<span style="color:red">'), null);

	const markdown = '留住<span style="text-decoration:underline wavy #37352F" data-mark="wavy" data-mark-color="black">一闪**而过**的灵感</span>。\n';
	const paragraph = (toTree(markdown) as unknown as { children: Array<{ children: Array<{ type: string; look?: string; tone?: string; children?: unknown[] }> }> }).children[0]!;
	const mark = paragraph.children.find((child) => child.type === 'annotationMark')!;
	assert.equal(mark.look, 'wavy');
	assert.equal(mark.tone, 'black');
	assert.equal(mark.children!.length, 3);
	assert.equal(roundTrip(markdown), markdown);
	// Another span inside it, and one left open, stay as they were.
	assert.equal(roundTrip('a<span data-mark="box" data-mark-color="gray"><span style="color:red">b</span>c</span>d\n'), 'a<span style="border-bottom:1.5px solid #8F959E" data-mark="box" data-mark-color="gray"><span style="color:red">b</span>c</span>d\n');
	assert.equal(roundTrip('a<span data-mark="box">b\n'), 'a<span data-mark="box">b\n');
});

test('the blog keeps the span: its CSS and its data-mark, through the article’s HTML clean-up', () => {
	const html = String(
		unified()
			.use(remarkParse)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(rehypeArticleHtml)
			.use(rehypeStringify, { allowDangerousHtml: true })
			.processSync('留住<span style="text-decoration:underline wavy #8F959E" data-mark="wavy" data-mark-color="gray">灵感</span>。'),
	);
	assert.match(html, /<span style="text-decoration:underline wavy #8F959E" data-mark="wavy" data-mark-color="gray">灵感<\/span>/u);
});
