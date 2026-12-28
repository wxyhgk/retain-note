import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previewArticle } from './article-preview.mjs';
import { ArticleRepository } from './article-repository.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createPagesCapability } from '../capabilities/pages.mjs';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';

const PROPERTIES = "---\ntitle: Note\ndescription: ''\npubDate: 2026-10-16\n---\n";

async function blog(t) {
	const blogRoot = await mkdtemp(join(tmpdir(), 'retainnote-preview-'));
	t.after(() => rm(blogRoot, { recursive: true, force: true }));
	const articles = new ArticleRepository(blogRoot);
	await articles.create({ slug: 'note', title: 'Note' });
	await articles.create({ slug: 'newton', title: '牛顿法' });
	const paths = articleBundlePaths(blogRoot, 'note');
	await writeFile(join(paths.img, 'plot.png'), 'png');
	await writeFile(join(paths.assets, 'search.html'), '<script src="https://cdn.jsdelivr.net/npm/jsxgraph@1.14.2/distrib/jsxgraphcore.js"></script><script>note.file("assets/e.txt")</script>');
	const preview = (source, options) => previewArticle(blogRoot, 'note', source, options);
	preview.blogRoot = blogRoot;
	return preview;
}

test('each block is said as it shows: page links (a line, in a sentence), figures, formulas, widgets and their files', async (t) => {
	const preview = await blog(t);
	const source = `${PROPERTIES}
## 方法

[牛顿法](/blog/newton/)

参见 [第三章](/blog/newton/) 和 [没有的](/blog/gone/)，还有 $E$ 与 [外链](https://example.com)。

![势能面](./img/plot.png){width=60%}

$$
E = mc^2 \\tag{2}
$$

\`\`\`widget title="搜索" height=600
@file ./assets/search.html
\`\`\`

\`\`\`widget
@file ./assets/missing.html
\`\`\`
`;
	const { blocks, issues, note } = await preview(source);
	assert.deepEqual(blocks.map((block) => block.line), [7, 9, 11, 13, 15, 19, 23]);
	assert.equal(blocks[0].shows, '2 级标题「方法」');
	assert.match(blocks[1].shows, /^单独一行的页面链接.*「牛顿法」→ newton，是草稿/u);
	assert.match(blocks[2].has[0], /^句子里的页面链接.*「第三章」→ newton（标题「牛顿法」），是草稿/u);
	assert.match(blocks[2].has[1], /「没有的」→ gone，没有这篇文章/u);
	assert.deepEqual(blocks[2].has.slice(2), ['外部链接 1 个', '行内公式 1 个']);
	assert.equal(blocks[3].shows, '图 1「势能面」：./img/plot.png，宽 60%，文件在');
	assert.equal(blocks[4].shows, '独立公式，编号 (2)');
	assert.match(blocks[5].shows, /^交互模块「搜索」：一个沙盒框，先占 600px 高/u);
	assert.deepEqual(blocks[5].has.slice(1), ['加载的脚本：https://cdn.jsdelivr.net/npm/jsxgraph@1.14.2/distrib/jsxgraphcore.js', '脚本读的数据：assets/e.txt']);
	assert.match(blocks[6].has[0], /missing\.html 不在/u);
	assert.ok(issues.some((issue) => issue.message.includes('/blog/gone/')));
	assert.match(note, /用 check_widgets 在后台浏览器里运行它/u);
});

test('a long page is said in parts, figures numbered from its top', async (t) => {
	const preview = await blog(t);
	const source = `${PROPERTIES}\n![一](./img/plot.png)\n\n${Array.from({ length: 250 }, (_, index) => `第 ${index} 段。`).join('\n\n')}\n\n![二](./img/plot.png)\n`;
	const first = await preview(source);
	assert.equal(first.blocks.length, 200);
	assert.ok(first.next);
	const rest = await preview(source, { from: first.next });
	assert.equal(rest.issues, undefined);
	assert.equal(rest.blocks.at(-1).shows, '图 2「二」：./img/plot.png，文件在');
});

test('citation preview shows actual whole-page numbering and KaTeX warnings at their source lines', async (t) => {
	const preview = await blog(t);
	await writeFile(join(preview.blogRoot, 'note', 'assets', 'refs.bib'), '@article{a, title = {A}}\n@article{b, title = {B}}\n');
	const source = `${PROPERTIES}
前面 [@b]。

第 201 个块。

$$
\\notACommand{x}
$$

末尾 [@a; @b, p. 3]。
`;
	const result = await preview(source);
	assert.deepEqual(result.blocks[0].citations, [{ label: '[1]', keys: ['b'] }]);
	const formula = result.blocks.find(({ mathWarnings }) => mathWarnings);
	assert.equal(formula.mathWarnings[0].rule, 'formula');
	assert.equal(formula.mathWarnings[0].line, 11);
	assert.match(formula.mathWarnings[0].message, /notACommand/u);
	assert.deepEqual(result.blocks.at(-1).citations, [{ label: '[1,2]', keys: ['a', 'b'] }]);

	const long = `${PROPERTIES}${Array.from({ length: 201 }, (_, index) => `第 ${index} 段。`).join('\n\n')}\n\n最后 [@b]。\n`;
	const first = await preview(long);
	assert.ok(first.next);
	const rest = await preview(long, { from: first.next });
	assert.deepEqual(rest.blocks.at(-1).citations, [{ label: '[1]', keys: ['b'] }]);
});

const page = (body) => `${PROPERTIES}\n${body}\n`;

test('a molecule is said to be drawn or not, by the reader that draws it, with the line that is wrong', async (t) => {
	const preview = await blog(t);
	const { blocks } = await preview(page([
		'```xyz height=360 width=60%\n3\nwater\nO 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n```',
		'```xyz\n3\nwater\nO 0 0 0.1173\nH 0 0.7572\nH 0 -0.7572 -0.4692\n```',
		'```sdf\nwater\n  hand  3D\n\nnot a counts line\n```',
		'```smiles\nCCO\n```',
		'```gjf\n# HF\n\nwater\n\n0 1\nO\nH 1 0.96\n```',
	].join('\n\n')));
	assert.deepEqual(blocks[0], { line: 7, shows: '分子（xyz），3 个原子，能画，三维' });
	assert.equal(blocks[1].shows, '分子（xyz）读不出来：第 4 行：不是「元素 x y z」：「H 0 0.7572」');
	assert.match(blocks[2].shows, /^分子（sdf）读不出来：第 4 行：应该是计数行/u);
	// RDKit runs in the page alone: not said to be checked.
	assert.equal(blocks[3].shows, '分子（smiles），二维，能不能画出来要在页面里看');
	assert.match(blocks[4].shows, /^分子（gjf）读不出来：.*Z-matrix/u);
});

test('a molecule’s wrong parameters are said, and what a structure file has', async (t) => {
	const preview = await blog(t);
	const put = (name, text) => writeFile(join(preview.blogRoot, 'note', 'assets', name), text);
	await put('h.xyz', '\ufeff1\r\nh\r\nH 0 0 0\r\n');
	await put('empty.xyz', '\n');
	await put('large.xyz', ' '.repeat(8 * 1024 * 1024 + 1));
	await put('crowd.xyz', `4001\nx\n${'C 0 0 0\n'.repeat(4001)}`);
	await put('page.sdf', '<!doctype html>\n');
	await put('two.smi', 'CCO ethanol\nCCC propane\n');
	// Its name line empty, as many programs write it.
	const molfile = '\n  made  3D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    1.0000 O   0  0\nM  END\n';
	await put('noname.mol', molfile);
	const { blocks } = await preview(page([
		'```xyz height=20 width=600 colour=red\n1\nh\nH 0 0 0\n```',
		'```smiles height=300\nCCO\n```',
		'```xyz\n@file ./assets/h.xyz\n```',
		'```xyz\n@file ./assets/gone.xyz\n```',
		'```xyz\n@file ../h.xyz\n```',
		...['xyz\n@file ./assets/empty.xyz', 'xyz\n@file ./assets/large.xyz', 'sdf\n@file ./assets/page.sdf', 'smiles\n@file ./assets/two.smi', 'mol\n@file ./assets/noname.mol', `mol\n${molfile}`, 'xyz\n@file ./assets/crowd.xyz'].map((block) => `\`\`\`${block}\n\`\`\``),
	].join('\n\n')));
	assert.equal(blocks[0].shows, '分子（xyz），1 个原子，能画，三维');
	assert.equal(blocks[0].has.length, 3);
	assert.match(blocks[0].has[0], /^参数 height=20 写得不对.*80–2000/u);
	assert.match(blocks[0].has[1], /^参数 width=600 写得不对.*要带 %/u);
	assert.match(blocks[0].has[2], /^参数 colour 不认识，不起作用；能写的：height、width/u);
	assert.match(blocks[1].has[0], /只对三维的有用/u);
	assert.equal(blocks[2].shows, '分子（xyz），1 个原子，能画，三维');
	assert.deepEqual(blocks[2].has, ['文章里的文件 ./assets/h.xyz']);
	assert.match(blocks[3].shows, /\.\/assets\/gone\.xyz 不在文章里/u);
	assert.match(blocks[4].shows, /读不出来：.*\.\/assets\//u);
	assert.equal(blocks[5].shows, '分子（xyz）读不出来：文件是空的');
	assert.match(blocks[6].shows, /读不出来：文件超过 8 MB/u);
	assert.match(blocks[7].shows, /读不出来：文件里没有 SDF/u);
	assert.ok(blocks[8].has.includes('文件里有 2 个结构，只画第一个'));
	assert.equal(blocks[9].shows, '分子（mol），1 个原子，能画，三维');
	assert.equal(blocks[10].shows, '分子（mol），1 个原子，能画，三维');
	assert.match(blocks[11].shows, /读不出来：有 4001 个原子，超过三维能画的 4000 个/u);
});

test('another plugin’s block is said by its name, with what the check found and the parameters in the wrong place', async (t) => {
	const preview = await blog(t);
	const { blocks } = await preview(page([
		'```energy\n反应物 0\nTS 12 kcal\n```',
		'```embed width=80%\nhttps://example.com\nheight: 50\n```',
		'```bookmark\nhttps://example.com\n```',
		'```widget width=600\n<p>字</p>\n```',
		'```database\n{"source": "newton"}\n```',
		'```database\n{oops\n```',
		'```js\n1\n```',
	].join('\n\n')));
	assert.equal(blocks[0].shows, '反应能量图（energy），2 行');
	assert.match(blocks[0].has[0], /^检查：.*第 2 行.*TS 12 kcal/u);
	assert.match(blocks[1].has[0], /^参数 width 写错了地方/u);
	assert.match(blocks[1].has[1], /^参数 height=50 写得不对/u);
	assert.deepEqual(blocks[2].has, ['写法检查没发现问题；画出来的样子要在页面里看']);
	assert.match(blocks[3].has[0], /^参数 width=600 写得不对/u);
	assert.equal(blocks[4].shows, '数据库视图：newton「牛顿法」');
	assert.match(blocks[5].shows, /^数据库读不出来/u);
	assert.deepEqual(blocks[6], { line: blocks[6].line, shows: '代码块（js），1 行' });
});

test('HTML says what the editor shows as source and what the blog leaves out; toggles, columns and marks are neither', async (t) => {
	const preview = await blog(t);
	const { blocks } = await preview(page([
		'<div onclick="x()" class="a"><script>1</script><a href="javascript:1">a</a><iframe srcdoc="b"></iframe></div>',
		'一个 <font color="red">红</font> 字，<mark>高亮</mark><br>换行。',
		'<details>\n<summary><strong>标题</strong></summary>',
		'里面',
		'</details>',
		'<details>\n<summary><h3>标题</h3></summary>',
		'里面',
		'</details>',
		'> [!FOO] 没有的\n> 字',
	].join('\n\n')));
	assert.match(blocks[0].has[0], /编辑器里显示成源码.*<div>；博客上会渲染/u);
	assert.equal(blocks[0].has[1], '博客上会去掉：<div> 的 onclick、<script>、<a> 的 href、<iframe> 的 srcdoc');
	assert.equal(blocks[1].has.length, 1);
	assert.match(blocks[1].has[0], /显示成源码，不渲染：<font>；/u);
	assert.equal(blocks[2].has, undefined);
	assert.equal(blocks[4].has, undefined);
	assert.match(blocks[5].has[0], /显示成源码.*<details>/u);
	assert.match(blocks[8].has[0], /没有「FOO」这种提示块，按 note 显示/u);
});

test('preview_page is exposed as a read-only control-tree operation', async (t) => {
	const blogRoot = await mkdtemp(join(tmpdir(), 'retainnote-preview-control-'));
	const notesRoot = await mkdtemp(join(tmpdir(), 'retainnote-preview-notes-'));
	const oldBlogDir = process.env.RETAINNOTE_BLOG_DIR;
	const oldNotesDir = process.env.RETAINNOTE_NOTES_DIR;
	process.env.RETAINNOTE_BLOG_DIR = blogRoot;
	process.env.RETAINNOTE_NOTES_DIR = notesRoot;
	t.after(() => rm(blogRoot, { recursive: true, force: true }));
	t.after(() => rm(notesRoot, { recursive: true, force: true }));
	t.after(() => {
		if (oldBlogDir === undefined) delete process.env.RETAINNOTE_BLOG_DIR;
		else process.env.RETAINNOTE_BLOG_DIR = oldBlogDir;
		if (oldNotesDir === undefined) delete process.env.RETAINNOTE_NOTES_DIR;
		else process.env.RETAINNOTE_NOTES_DIR = oldNotesDir;
	});
	const articles = new ArticleRepository(blogRoot);
	await articles.create({ slug: 'note', title: 'Note', body: '一段话。' });
	const ops = createRetainNoteOps({ root: process.cwd() });
	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(articles, ops));
	const entry = registry.list().find(({ id }) => id === 'pages.preview_page');
	assert.equal(entry?.access, 'read');
	const rendered = await registry.invoke('pages.preview_page', { slug: 'note' });
	assert.equal(rendered.blocks[0].shows, '段落：一段话。');
});
