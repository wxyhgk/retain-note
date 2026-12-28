import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applyPlugins } from '@blog/kernel/index.mjs';
import { checkArticle } from './article-check.mjs';
import { ArticleRepository } from './article-repository.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { publishChecks } from './markdown-pipeline.mjs';

const PROPERTIES = "---\ntitle: Note\ndescription: ''\npubDate: 2026-10-16\n---\n";

async function article(t) {
	const blogRoot = await mkdtemp(join(tmpdir(), 'retainnote-check-'));
	t.after(() => rm(blogRoot, { recursive: true, force: true }));
	await new ArticleRepository(blogRoot).create({ slug: 'note', title: 'Note' });
	const paths = articleBundlePaths(blogRoot, 'note');
	await writeFile(join(paths.img, 'plot.png'), 'png');
	await writeFile(join(paths.assets, 'opt.log'), 'SCF Done\n');
	await writeFile(join(paths.ai, 'notes.md'), 'notes');
	return Object.assign((source) => checkArticle(blogRoot, 'note', source), { blogRoot, paths });
}

test('an article whose files are there and formulas sound has nothing to fix', async (t) => {
	const check = await article(t);
	const source = `${PROPERTIES}
![势能面](./img/plot.png){width=60%}

![裁过](./img/plot.png){original="./img/thrown-away.png" crop=0,0,1,1}

$$
E = mc^2 \\tag{1} \\label{eq:energy}
$$

由 $\\eqref{eq:energy}$ 可知。

\`\`\`output
@file ./assets/opt.log
\`\`\`
`;
	assert.deepEqual(await check(source), []);
});

test('what would break the build comes first, then what the page would show broken, each at its line', async (t) => {
	const check = await article(t);
	const source = `---
title: Note
pubDate: 2026-10-16
---

![缺图](./img/missing.png)

[数据](./assets/data.csv) 和 [笔记](./ai/notes.md)

$$
x \\tag{1} \\label{eq:a}
$$

$$
y \\tag{2} \\label{eq:a}
$$

见 $\\eqref{eq:none}$，还有 $\\frac{1}{$。

\`\`\`output
@file ./assets/gone.log
\`\`\`
`;
	const issues = await check(source);
	assert.match(issues[6].message, /^公式有错，会显示为红字：/u);
	assert.deepEqual(issues, [
		{ severity: 'error', message: "缺少简介（description）；没有简介也要写 description: ''" },
		{ severity: 'error', message: '找不到图片 ./img/missing.png，博客构建会失败', line: 6 },
		{ severity: 'warning', message: '找不到文件 ./assets/data.csv，页面上的链接会失效', line: 8 },
		{ severity: 'warning', message: './ai/notes.md 不在 img/ 或 assets/ 里，不会随页面发布', line: 8 },
		{ severity: 'warning', message: '公式标签 \\label{eq:a} 用了不止一次，引用的是第一个', line: 14 },
		{ severity: 'warning', message: '找不到公式标签 eq:none：没有公式写 \\label{eq:none}，这里显示为 (??)', line: 18 },
		{ severity: 'warning', message: issues[6].message, line: 18 },
		{ severity: 'warning', message: '找不到文件 ./assets/gone.log，页面上的链接会失效', line: 21 },
	]);
});

test('links to the blog’s own articles must lead somewhere published', async (t) => {
	const blogRoot = await mkdtemp(join(tmpdir(), 'retainnote-check-links-'));
	t.after(() => rm(blogRoot, { recursive: true, force: true }));
	const repository = new ArticleRepository(blogRoot);
	for (const [slug, extra] of [['note', ''], ['published', ''], ['draft-one', ''], ['wiki-page', 'kind: wiki\n']]) {
		await repository.create({ slug, title: slug });
		await writeFile(articleBundlePaths(blogRoot, slug).markdown, `---\ntitle: ${slug}\ndescription: ''\npubDate: 2026-10-16\n${extra}draft: ${slug === 'draft-one'}\n---\n`);
	}
	const source = `${PROPERTIES}
[好](/blog/published/) [缺](/blog/gone/) [草稿](/blog/draft-one/) [错处](/blog/wiki-page/) [对](/wiki/wiki-page/#eq-1) [外](https://example.com/blog/x/)
`;
	const issues = await checkArticle(blogRoot, 'note', source);
	assert.deepEqual(issues.map((issue) => issue.message), [
		'链接的页面 /blog/gone/ 不存在',
		'链接的页面「draft-one」还是草稿，发布前这个链接打不开',
		'「wiki-page」的网址是 /wiki/wiki-page/，不是 /blog/wiki-page/',
	]);
	assert.ok(issues.every((issue) => issue.severity === 'warning' && issue.line === 7));
});

test('a widget that loads a script from elsewhere without a version is a warning, at its line', async (t) => {
	const check = await article(t);
	const source = `${PROPERTIES}
正文。

\`\`\`widget title="图"
<script src="https://cdn.jsdelivr.net/npm/plotly.js-dist-min@2.35.2/plotly.min.js"></script>
<script src="https://unpkg.com/three"></script>
\`\`\`
`;
	assert.deepEqual(await check(source), [
		{ severity: 'warning', message: '交互模块加载的 https://unpkg.com/three 没写版本号，以后它一变，模块可能就打不开了', line: 9 },
	]);
});

test('a file block that looks for lines its file does not have is a warning', async (t) => {
	const check = await article(t);
	const source = `${PROPERTIES}
\`\`\`output match="SCF Done|Normal termination"
@file ./assets/opt.log
\`\`\`

\`\`\`output match="虚频"
@file ./assets/opt.log
\`\`\`
`;
	assert.deepEqual(await check(source), [{ severity: 'warning', message: './assets/opt.log 里没有找到「虚频」', line: 11 }]);
});

test('a citation of a work the library has not, or without a library, is a warning', async (t) => {
	const check = await article(t);
	assert.deepEqual(await check(`${PROPERTIES}\n见 [@becke1993]。\n`), [
		{ severity: 'warning', message: '页面引用了文献，但没有 assets/refs.bib' },
	]);
});

test('a parent must be an article, and a draft parent is allowed', async (t) => {
	const check = await article(t);
	const { blogRoot, paths } = check;
	await new ArticleRepository(blogRoot).create({ slug: 'actual-parent', title: 'Parent' });
	await mkdir(join(blogRoot, 'empty'));
	await symlink(paths.directory, join(blogRoot, 'link-parent'), 'dir');
	const source = (parent) => PROPERTIES.replace('pubDate:', `parent: "${parent}"\npubDate:`);
	assert.deepEqual(await check(source('actual-parent')), []);
	for (const [parent, message] of [
		['empty', '上级页面 empty 不存在'],
		['link-parent', '上级页面 link-parent 不存在'],
		['../outside', '上级页面的文件夹名 ../outside 无效'],
		['note', '页面不能把自己设为上级页面'],
	]) {
		assert.deepEqual(await check(source(parent)), [{ check: 'article-parent', severity: 'warning', message }]);
	}
});

test('bibliography checks follow citations used in the published body in both directions', async (t) => {
	const check = await article(t);
	await writeFile(join(check.paths.assets, 'refs.bib'), '@article{alpha, title={Alpha}}\n@article{beta, title={Beta}}\n@article{example, title={Example}}\n');
	const source = `${PROPERTIES}\n见 **[@alpha; @beta, p. 21]** 和 [@missing]。\n\n写法示例：\`[@example]\`。\n`;
	assert.deepEqual(await check(source), [
		{ check: 'bibliography-unused', severity: 'warning', message: 'assets/refs.bib 里有 1 条文献没有被正文引用：example' },
		{ severity: 'warning', message: '找不到文献 @missing：assets/refs.bib 里没有这个 key', line: 7 },
	]);
	assert.deepEqual(await check(`${PROPERTIES}\n这里没有引用。\n`), [
		{ check: 'bibliography-unused', severity: 'warning', message: 'assets/refs.bib 里有 3 条文献没有被正文引用：alpha, beta, example' },
	]);
	assert.deepEqual(await check(`${PROPERTIES}\n见 [@alpha; @beta; @example]。\n`), []);
});

test('publishing checks report a missing widget entry file at the directive', async (t) => {
	const check = await article(t);
	assert.deepEqual(await check(`${PROPERTIES}\n\`\`\`widget\n@file ./assets/view.html\n\`\`\`\n`), [
		{ severity: 'warning', message: '找不到文件 ./assets/view.html，页面上的链接会失效', line: 8 },
	]);
});

test('trusted build plugins can report publishing findings and dispose their checks', async (t) => {
	const check = await article(t);
	const [plugin] = await applyPlugins(publishChecks.ctx, [{ id: 'example', module: { inject: ['checks'], apply(ctx) {
		ctx.checks.register({ id: 'example.title', run: ({ slug, frontmatter }) =>
			slug === 'note' && frontmatter?.title === 'Note' ? [{ severity: 'error', message: 'Set a title', line: 2 }] : [] });
		ctx.checks.register({ id: 'example.fails', run() { throw new Error('test failure'); } });
	} } }]);
	t.after(() => plugin.fiber?.dispose());
	assert.equal(plugin.state, 'active');
	assert.deepEqual(await check(PROPERTIES), [
		{ check: 'example.title', severity: 'error', message: 'Set a title', line: 2 },
		{ check: 'example.fails', severity: 'warning', message: '发布检查 example.fails 未能完成' },
	]);
	await plugin.fiber.dispose();
	assert.deepEqual(await check(PROPERTIES), []);
});
