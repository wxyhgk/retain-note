import assert from 'node:assert/strict';
import test from 'node:test';

import { groupToggles } from '../html-blocks.ts';
import { blocksIn, readBlockTree } from '../block-tree.ts';
import { readTitle, readToggleHead, titleWords, writeTitle, writeToggleHead } from '../toggle-title.ts';

test('a title’s formats are read from their HTML and written as HTML again', () => {
	for (const html of [
		'推导过程',
		'推导 <strong>第<em>一</em>步</strong> 和 <code>a &lt; b &amp;&amp; c</code>',
		'<del>旧</del><u>下划线</u>H<sub>2</sub>O x<sup>2</sup> <kbd>⌘K</kbd> <mark>重点</mark>',
		'<mark data-color="blue" style="background: #e7f3f8">蓝底</mark><span data-color="red" style="color: #d44c47">红字</span>',
		'见 <a href="/blog/other/?a=1&amp;b=2" title="说&quot;明&quot;">另一页</a>',
		'能量 <code class="language-math math-inline">E_a &lt; \\frac{1}{2}</code> 很低',
		'两行<br>标题',
		'甲&nbsp;乙 R&amp;D &lt;b&gt;',
	]) {
		const nodes = readTitle(html);
		assert.ok(nodes, html);
		assert.equal(writeTitle(nodes), html);
	}
	assert.equal(titleWords(readTitle('a <b>b</b> <code class="language-math math-inline">x^2</code>')!), 'a b x^2');
});

test('other ways of writing the same are read, and written one way', () => {
	assert.equal(writeTitle(readTitle(' <b>粗</b><i>斜</i>\n  <s>删</s> &#39;&#x4e2d;&alpha;&hellip; ')!), "<strong>粗</strong><em>斜</em> <del>删</del> '中α…");
	assert.equal(writeTitle(readTitle('<code class="language-math">x</code><br/>')!), '<code class="language-math math-inline">x</code><br>');
});

test('HTML a title is not edited with is no title: nothing in it is taken off', () => {
	for (const html of [
		'<h3>标题</h3>', '<img src="a.png">', '<b class="x">粗</b>', '<span style="color: red">红</span>', '<a href="x" target="_blank">链接</a>', '<a name="x">锚</a>',
		'<a href="javascript:alert(1)">x</a>', '<!-- 注释 -->标题', '<b>没关', '没开</b>', '<b><i>交叉</b></i>', '&unknown; 字', 'a < b', '<code>a <b>b</b></code>', '<code></code>',
		'<mark data-color="blue" style="background: pink">x</mark>', '<a href="x"><a href="y">z</a></a>',
	]) assert.equal(readTitle(html), null, html);
});

test('a toggle’s first lines stay letter for letter while they say the same', () => {
	for (const head of ['<details>\n<summary>甲</summary>', '<details open>\n  <summary> <b>粗</b> </summary>', '<details><summary>a &gt; "b"</summary>', '<details>', '<DETAILS>\n<summary></summary>']) {
		const read = readToggleHead(head);
		assert.ok(read, head);
		assert.equal(writeToggleHead(read, head), head);
	}
	const old = '<details>\n<summary><b>粗</b></summary>';
	const read = readToggleHead(old)!;
	assert.equal(writeToggleHead({ ...read, nodes: [...read.nodes!, { type: 'text', value: ' 新' }] }, old), '<details>\n<summary><strong>粗</strong> 新</summary>');
	assert.equal(writeToggleHead({ ...read, open: true }, old), '<details open>\n<summary><strong>粗</strong></summary>');
	assert.equal(writeToggleHead({ open: false, nodes: null }), '<details>');
});

test('<details> become toggles with their title’s formats; one with other HTML in its title stays HTML', () => {
	const html = (value: string) => ({ type: 'html', value });
	const tree = (head: string) => ({ type: 'root', children: [html(head), { type: 'paragraph', children: [{ type: 'text', value: '内容' }] }, html('</details>')] });
	const known = tree('<details open>\n<summary><b>推导</b></summary>');
	groupToggles(known);
	assert.equal(known.children.length, 1);
	const [toggle] = known.children as Array<Record<string, unknown>>;
	assert.deepEqual([toggle!.type, toggle!.summary, toggle!.summaryHtml, toggle!.open, toggle!.titled], ['toggle', '推导', '<strong>推导</strong>', true, true]);
	const other = tree('<details>\n<summary><h3>推导</h3></summary>');
	const before = structuredClone(other);
	groupToggles(other);
	assert.deepEqual(other, before);
	const untitled = tree('<details>');
	groupToggles(untitled);
	assert.equal((untitled.children[0] as Record<string, unknown>).titled, false);
});

test('a format put on a title is a change of what the toggle says; how its HTML is written is not', () => {
	const means = (title: string) => [...blocksIn(readBlockTree(`<details>\n<summary>${title}</summary>\n\n内容\n\n</details>\n`))][0]!.means;
	assert.notEqual(means('推导'), means('<b>推导</b>'));
	assert.equal(means('<b>推导</b>'), means('<strong>推导</strong>'));
});
