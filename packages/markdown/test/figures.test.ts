import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import { figureAlign, figureAlt, figureCaption, figureOriginal, figureWidth, onlyAttributes, withAlign, withAlt, withOriginal, withWidth } from '../figures/figures.mjs';
import remarkFigures from '../plugins/remark-figures.mjs';

const render = async (markdown: string) =>
	String(await unified().use(remarkParse).use(remarkGfm).use(remarkFigures).use(remarkRehype).use(rehypeStringify).process(markdown));

test('attributes after an image: the width, kept or changed as written', () => {
	assert.equal(onlyAttributes('{width=60%}'), 'width=60%');
	assert.equal(onlyAttributes(' {width=60%}  '), 'width=60%');
	assert.equal(onlyAttributes('{width=60%} 后面还有字'), null);
	assert.equal(figureWidth('width=60%'), '60%');
	assert.equal(figureWidth('width=300'), '300px');
	assert.equal(figureWidth('width="12.5em" #fig:pes'), '12.5em');
	assert.equal(figureWidth('width=wide'), null);
	assert.equal(figureWidth(''), null);
	assert.equal(withWidth('#fig:pes width=60%', '40%'), 'width=40% #fig:pes');
	assert.equal(withWidth('width=60%', null), '');
	assert.equal(withWidth('', '50%'), 'width=50%');
});

test('the alt text is the caption, unless it only names the file or says image', () => {
	assert.equal(figureCaption('水分子的势能面', './img/pes.png'), '水分子的势能面');
	assert.equal(figureCaption('pes', './img/pes.png'), '');
	assert.equal(figureCaption('pes.png', './img/pes.png'), '');
	assert.equal(figureCaption('势能面', './img/%E5%8A%BF%E8%83%BD%E9%9D%A2.png'), '');
	assert.equal(figureCaption('image', './img/a.png'), '');
	assert.equal(figureCaption(' ', './img/a.png'), '');
});

test('an image alone in its paragraph is a figure, numbered when it has a caption', async () => {
	const html = await render([
		'![水分子的势能面](./img/pes.png){width=60%}',
		'![image](./img/a.png)',
		'文字里 ![小图](./img/x.png){width=20} 接着写。',
		'> ![引用里的图](./img/b.png "标题")',
	].join('\n\n'));
	assert.match(html, /<figure class="article-figure" style="--figure-width: 60%"><img src="\.\/img\/pes\.png" alt="水分子的势能面"><figcaption><span class="figure-label">图 1<\/span>水分子的势能面<\/figcaption><\/figure>/u);
	assert.match(html, /<figure class="article-figure"><img src="\.\/img\/a\.png" alt="image"><\/figure>/u, 'no caption, no number');
	assert.match(html, /<p>文字里 <img src="\.\/img\/x\.png" alt="小图" style="width: 20px"> 接着写。<\/p>/u);
	assert.match(html, /<blockquote>\n<figure class="article-figure"><img src="\.\/img\/b\.png" alt="引用里的图" title="标题"><figcaption><span class="figure-label">图 2<\/span>引用里的图<\/figcaption><\/figure>/u);
	assert.doesNotMatch(html, /\{width/u);
});

test('where a figure sits: left or right when written, the middle otherwise; set and unset with the rest kept', () => {
	assert.equal(figureAlign('width=60% align=left'), 'left');
	assert.equal(figureAlign('align="right"'), 'right');
	assert.equal(figureAlign('align=centre'), null);
	assert.equal(figureAlign(''), null);
	assert.equal(withAlign('width=60%', 'left'), 'width=60% align=left');
	assert.equal(withAlign('width=60% align=left', 'right'), 'width=60% align=right');
	assert.equal(withAlign('width=60% align=left', null), 'width=60%');
	assert.equal(withAlign('', null), '');
	assert.equal(withWidth('width=60% align=left', '80%'), 'width=80% align=left');
});

test('words for who cannot see it, when not the caption: read, written, taken off, whatever is in them', () => {
	assert.equal(figureAlt('width=60%'), null, 'none written: the caption says it');
	assert.equal(withAlt('width=60% align=left', ' 一条  上升的线 '), 'width=60% align=left alt="一条 上升的线"');
	assert.equal(withAlt('alt="旧的" width=60%', '新的'), 'width=60% alt="新的"');
	assert.equal(withAlt('width=60% alt="旧的"', ''), 'width=60%');
	assert.equal(withAlt('', '标着 "A" 的峰'), `alt='标着 "A" 的峰'`);
	for (const words of ['标着 "A" 的峰', `"A" 和 'B'`, '{x} & &quot; &amp;', 'width=3 align=left 时', 'a_b *c* $d$ <e>']) {
		const written = withAlt('width=60%', words);
		assert.equal(figureAlt(written), words);
		assert.equal(figureWidth(written), '60%', 'not what the words say');
		assert.equal(figureAlign(written), null);
		assert.equal(figureAlt(withWidth(written, '40%')), words);
		assert.equal(onlyAttributes(`{${written}}`), written);
	}
});

test('a cropped picture says what it was cut from; whole again, only that goes', () => {
	const cropped = withOriginal('width=60%', { src: './img/my_plot%201.png', crop: { x: 10, y: 0, width: 300, height: 200 } });
	assert.equal(cropped, 'width=60% original="./img/my_plot%201.png" crop=10,0,300,200');
	assert.deepEqual(figureOriginal(cropped), { src: './img/my_plot%201.png', crop: { x: 10, y: 0, width: 300, height: 200 } });
	assert.equal(withOriginal(withAlign(cropped, 'left'), null), 'width=60% align=left');
	for (const half of ['original="./img/a.png"', 'crop=1,2,3,4', 'original="./img/a.png" crop=1,2,0,4', 'original="./img/a.png" crop=a']) assert.equal(figureOriginal(half), null, half);
});

test('on the page: the alt text of its own on the picture, the caption under it, its place, nothing of the crop', async () => {
	const html = await render([
		'![势能面](./img/pes-crop.png){width=60% align=left original="./img/pes.png" crop=1,2,3,4 alt="一条线，见 https://x.cn/a"}',
		'文字里 ![小图](./img/x.png){alt="一个点"} 接着写。',
	].join('\n\n'));
	assert.match(html, /<figure class="article-figure" style="--figure-width: 60%" data-align="left"><img src="\.\/img\/pes-crop\.png" alt="一条线，见 https:\/\/x\.cn\/a"><figcaption><span class="figure-label">图 1<\/span>势能面<\/figcaption><\/figure>/u);
	assert.match(html, /<img src="\.\/img\/x\.png" alt="一个点"> 接着写/u);
	assert.doesNotMatch(html, /original|crop=/u);
});
