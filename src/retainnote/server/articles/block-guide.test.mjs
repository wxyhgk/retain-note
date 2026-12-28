import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { createPagesCapability } from '../capabilities/pages.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { previewArticle } from './article-preview.mjs';
import { ArticleRepository } from './article-repository.mjs';
import { blockGuide, blockGuides } from './block-guide.mjs';
import { pluginBlocks, rehypePlugins, remarkPlugins } from './markdown-pipeline.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const plugins = join(root, 'plugins');

async function blog(t) {
	const blogRoot = await mkdtemp(join(tmpdir(), 'retainnote-guide-'));
	t.after(() => rm(blogRoot, { recursive: true, force: true }));
	const articles = new ArticleRepository(blogRoot);
	await articles.create({ slug: 'note', title: 'Note' });
	await articles.create({ slug: 'newton', title: '牛顿法' });
	return { blogRoot, articles, ...articleBundlePaths(blogRoot, 'note') };
}

const water = (z = 0.1173) => `3\nwater\nO 0 0 ${z}\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n`;
/** One water molecule's orbital on a 2×2×2 grid. */
const CUBE = 'homo\n\n 1 0 0 0\n 2 1 0 0\n 2 0 1 0\n 2 0 0 1\n 8 0 0 0 0\n 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8\n';

/** The files the examples name. */
async function exampleFiles({ img, assets }) {
	await Promise.all([
		writeFile(join(img, 'plot.png'), 'png'),
		writeFile(join(img, 'run.jpg'), 'jpg'),
		writeFile(join(assets, 'run.mp4'), 'mp4'),
		writeFile(join(assets, 'data.csv'), 'a,b\n'),
		writeFile(join(assets, 'paper.pdf'), '%PDF-1.4\n'),
		writeFile(join(assets, 'refs.bib'), '@article{becke1993, title = {Density-functional thermochemistry}, author = {Becke, Axel}, year = {1993}}\n'),
		writeFile(join(assets, 'reference.xyz'), water()),
		writeFile(join(assets, 'water.xyz'), water()),
		writeFile(join(assets, 'target.xyz'), water(0.13)),
		writeFile(join(assets, 'homo.cube'), CUBE),
		copyFile(join(root, 'packages/compute/test/fixtures/qc/co2-g16.log'), join(assets, 'freq.log')),
	]);
}

/** What the blog has an example of each kind as: that it was read as that kind, not as plain words or code. */
const DRAWN = {
	基本文字: [/<details class="toggle-heading"><summary[^>]*><h2 [^>]*>推导<\/h2><\/summary>\s*<p>点开才看到的内容。<\/p>\s*<\/details>\s*<h2>结论/u, /<h2>方法<\/h2>[\s\S]*<strong>粗体<\/strong>[\s\S]*<ul>\n<li>一项\n<ul>[\s\S]*type="checkbox"[\s\S]*<blockquote>[\s\S]*<hr>[\s\S]*data-footnotes/u],
	高亮和颜色: [/<sub>2<\/sub>[\s\S]*<mark>高亮<\/mark>[\s\S]*<span data-color="red"[^>]*>红字<\/span>/u],
	表格: [/<table>[\s\S]*<td align="right">-76\.41<\/td>/u],
	提示块: [/class="callout callout-tip"[\s\S]*callout-title">小技巧/u, /callout-note"[^>]*data-color="purple">\s*<span class="callout-icon"[^>]*>🧪</u, /callout-warning[\s\S]*<details class="callout-body callout-fold">/u],
	折叠块: [/<details>\s*<summary>推导过程<\/summary>[\s\S]*<strong>Markdown<\/strong>[\s\S]*katex[\s\S]*<\/details>/u],
	分栏: [/<div class="columns">\s*<div>\s*<p>左边<\/p>\s*<\/div>\s*<div style="flex: 2">\s*<p>右边/u],
	目录: [/\[TOC\]/u],
	公式: [/id="eq-eq:mass"[\s\S]*<mtext>\(1\)[\s\S]*href="#eq-eq:mass"/u, /katex/u],
	引用文献: [/href="#[^"]*"[\s\S]*Density-functional/u],
	图片: [/<figure class="article-figure" style="--figure-width: 60%">[\s\S]*反应势能面/u],
	链接和文件: [/<a href="\/blog\/newton\/">/u, /\/article-assets\/note\/assets\/data\.csv/u, /--pdf-height: 640px[\s\S]*<iframe src="\/article-assets\/note\/assets\/paper\.pdf#/u],
	代码: [/water\.inp/u, /freq\.log|能量/u],
	数据库: [/^\s*$/u],
	HTML: [/<div style="text-align: center">居中的字<\/div>/u],
	小程序: [/小程序「todo」/u],
	网页书签: [/rdkit\.org/u, /class="link-mention"/u],
	分子: [/language-xyz" data-stage-height="360" data-stage-width="60"/u, /language-smiles/u, /language-xyz" data-stage-height="360"[^>]*>@file \.\/assets\/water\.xyz/u, /language-cube" data-stage-height="420"/u],
	结构比较: [/data-compare-target="assets\/target\.xyz"/u],
	嵌入网页: [/<iframe src="https:\/\/www\.desmos\.com[\s\S]*函数作图/u],
	'Mermaid 图': [/language-mermaid[\s\S]*建模/u],
	反应能量图: [/<svg[\s\S]*TS1/u],
	计算: [/note-job-title">水的结构优化/u],
	计算结果: [/水的频率计算/u],
	视频: [/run\.jpg[\s\S]*反应过程/u, /player\.bilibili\.com/u],
	交互模块: [/<iframe class="note-widget-frame"[\s\S]*平方/u],
	能运行的代码: [/language-python/u],
};
/** What the check says of an example written right: an app shows in RetainNote alone. */
const SAID_ANYWAY = { 小程序: ['app-block-page'] };

test('every example is read as its kind by the publishing pipeline, with nothing to say against it', async (t) => {
	const { blogRoot, markdown, ...folders } = await blog(t);
	await exampleFiles(folders);
	for (const { guide } of blockGuides()) {
		assert.equal(DRAWN[guide.name]?.length ?? 0, guide.examples.length, `${guide.name} 的每个例子都要有核对`);
		for (const [index, example] of guide.examples.entries()) {
			const file = new VFile({ path: markdown, value: example.markdown, data: { astro: { frontmatter: {} } } });
			const html = String(await unified().use(remarkParse).use(remarkPlugins).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins).use(rehypeStringify).process(file));
			assert.match(html, DRAWN[guide.name][index], `${guide.name} 例子 ${index + 1}`);
			assert.deepEqual(file.messages.map(({ ruleId }) => ruleId), SAID_ANYWAY[guide.name] ?? [], `${guide.name} 例子 ${index + 1}：${file.messages.map(({ reason }) => reason)}`);
			const { blocks, issues } = await previewArticle(blogRoot, 'note', `---\ntitle: Note\ndescription: ''\npubDate: 2026-10-16\n---\n\n${example.markdown}\n`);
			assert.deepEqual(issues.filter(({ severity }) => severity === 'error'), [], guide.name);
			const said = JSON.stringify(blocks);
			assert.doesNotMatch(said, /不起作用|读不出来|画不出来|不在/u, `${guide.name} 例子 ${index + 1}`);
			if (guide.name !== 'HTML') assert.doesNotMatch(said, /显示成源码|会去掉/u, `${guide.name} 例子 ${index + 1}`);
		}
	}
});

test('every plugin that has a block tells how it is written, and every guide is whole', () => {
	for (const block of pluginBlocks) assert.ok(block.guide, `插件的块 ${block.name} 没有写法说明（guide）`);
	// A plugin may register its block in the editor alone (no build.mjs): then it tells nothing, and is found here.
	for (const folder of readdirSync(plugins, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
		const editor = join(plugins, folder.name, 'retainnote.ts');
		if (!existsSync(editor) || !readFileSync(editor, 'utf8').includes('blocks.register(')) continue;
		const build = join(plugins, folder.name, 'build.mjs');
		assert.ok(existsSync(build) && /blocks\.register\([^\n]*\bguide\b/u.test(readFileSync(build, 'utf8')), `插件 ${folder.name} 有块，build.mjs 里没有给写法说明（guide）`);
	}
	const names = blockGuides().map(({ guide }) => guide.name);
	assert.equal(new Set(names).size, names.length);
	for (const { guide } of blockGuides()) {
		assert.ok(guide.when && guide.format && guide.mistakes.length, guide.name);
		assert.ok(guide.examples.length, guide.name);
	}
});

test('a kind is found by its Chinese or English name or its fence; the list is short; one there is not gives the nearest', () => {
	for (const [asked, name] of [['分子', '分子'], ['xyz', '分子'], ['SMILES', '分子'], ['```sdf', '分子'], ['molecule', '分子'], ['表格', '表格'], ['table', '表格'], ['提示块', '提示块'], ['callout', '提示块'], ['小程序', '小程序'], ['toggle', '折叠块'], ['html', 'HTML'], ['gaussian', '代码'], ['python', '能运行的代码']]) {
		assert.equal(blockGuide(asked).name, name, asked);
	}
	const { kinds } = blockGuide();
	assert.equal(kinds.length, blockGuides().length);
	assert.ok(Buffer.byteLength(JSON.stringify(kinds)) < 4000);
	assert.ok(kinds.some((line) => line.startsWith('分子（') && line.includes('smiles')));
	for (const { guide } of blockGuides()) assert.ok(Buffer.byteLength(JSON.stringify(blockGuide(guide.name))) < 5000, guide.name);
	const none = blockGuide('分子查看器');
	assert.match(none.problem, /没有「分子查看器」/u);
	assert.equal(none.nearest[0], '分子');
	const { options, choose } = blockGuide('分子');
	assert.ok(options.some((line) => line.startsWith('height=')) && options.some((line) => line.startsWith('width=')));
	assert.match(choose.join(), /不要在交互模块里自己写/u);
});

test('block_guide is asked by the function, the command, both MCPs and the control tree', async (t) => {
	const { blogRoot, articles } = await blog(t);
	const env = { ...process.env, RETAINNOTE_BLOG_DIR: blogRoot, RETAINNOTE_NOTES_DIR: blogRoot };
	const ops = createRetainNoteOps({ root });
	assert.equal((await ops.blockGuide({ kind: 'xyz' })).name, '分子');
	const command = (...words) => JSON.parse(execFileSync(process.execPath, [join(root, 'bin/retainnote.mjs'), 'block-guide', ...words], { encoding: 'utf8', env }));
	assert.equal(command('分子').name, '分子');
	assert.equal(command('--kind', '表格').name, '表格');
	assert.ok(command().kinds.length > 20);
	for (const panel of [false, true]) {
		const requests = [
			{ method: 'initialize', params: { protocolVersion: '2025-06-18' } },
			{ method: 'tools/call', params: { name: 'block_guide', arguments: { kind: 'smiles' } } },
		];
		const output = execFileSync(process.execPath, [join(root, 'bin/retainnote-mcp.mjs')], {
			encoding: 'utf8', timeout: 20_000,
			env: { ...env, ...(panel ? { RETAINNOTE_MCP_PANEL_READ_ONLY: '1' } : {}) },
			input: `${requests.map((request, id) => JSON.stringify({ jsonrpc: '2.0', id, ...request })).join('\n')}\n`,
		});
		const replies = output.trim().split('\n').map((line) => JSON.parse(line));
		const { instructions } = replies.find(({ id }) => id === 0).result;
		assert.match(instructions, /block_guide/u);
		assert.doesNotMatch(instructions, /AGENTS\.md/u);
		assert.equal(replies.find(({ id }) => id === 1).result.structuredContent.name, '分子');
	}
	const registry = new CapabilityRegistry();
	registry.register(createPagesCapability(articles, ops));
	assert.equal(registry.list().find(({ id }) => id === 'pages.block_guide')?.access, 'read');
	assert.equal((await registry.invoke('pages.block_guide', { kind: 'xyz' })).name, '分子');
});
