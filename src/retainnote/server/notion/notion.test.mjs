import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ArticleRepository } from '../articles/article-repository.mjs';
import { Databases } from '../articles/databases.mjs';
import { ArticleFileManager } from '../files/file-manager.mjs';
import { FakeNotion, rich } from './fake-notion.mjs';
import { markdownToNotion } from './markdown-notion.mjs';
import { NotionConnector } from './notion-connector.mjs';
import { notionToMarkdown } from './notion-markdown.mjs';

const reading = {
	file: async (url, name, kind) => `./${kind === 'image' ? 'img' : 'assets'}/${name}`,
	childPage: async (block) => ({ slug: 'sub-page', title: block.child_page.title }),
	childDatabase: async () => ({ slug: 'runs-db', title: '计算' }),
	page: async (id, { known = false } = {}) => (known && id !== '0123abcd-0000-0000-0000-00000000beef' ? null : { href: '/blog/other/', title: '另一页' }),
};
const writing = { file: async (path) => ({ id: `up-${path}` }), page: (slug) => (slug === 'other' ? { id: 'page-other', url: 'https://www.notion.so/Other-0123abcd00000000000000000000beef' } : null) };
const block = (type, value, children) => ({ type, has_children: Boolean(children), [type]: value, ...(children ? { children } : {}) });
const marked = (content, annotations) => ({ ...rich(content)[0], annotations: { ...rich(content)[0].annotations, ...annotations } });

test('a Notion page as the RetainNote’s Markdown: its marks, lists, callouts, toggles, columns, code, formulas, tables, files, sub-pages', async () => {
	const markdown = await notionToMarkdown(
		[
			block('heading_2', { rich_text: rich('方法') }),
			block('paragraph', { rich_text: [...rich('能量 '), marked('很低', { bold: true }), ...rich('，见 '), { type: 'equation', equation: { expression: 'E=mc^2' }, plain_text: 'E=mc^2' }, ...rich('。')] }),
			block('paragraph', { rich_text: [] }),
			block('bulleted_list_item', { rich_text: rich('甲') }),
			block('bulleted_list_item', { rich_text: rich('乙') }, [block('numbered_list_item', { rich_text: rich('乙一') })]),
			block('to_do', { rich_text: rich('算完'), checked: true }),
			block('callout', { rich_text: rich('先优化再算频率'), icon: { type: 'emoji', emoji: '💡' } }),
			block('toggle', { rich_text: rich('推导 <过程>') }, [block('paragraph', { rich_text: rich('内容') })]),
			block('column_list', {}, [block('column', {}, [block('paragraph', { rich_text: rich('左') })]), block('column', {}, [block('paragraph', { rich_text: rich('右') })])]),
			block('code', { rich_text: rich('print(1)'), language: 'python', caption: [] }),
			block('code', { rich_text: rich('@file ./assets/water.xyz'), language: 'plain text', caption: rich('xyz') }),
			block('equation', { expression: '\\int f' }),
			block('table', { table_width: 2, has_column_header: true }, [block('table_row', { cells: [rich('方法'), rich('能量')] }), block('table_row', { cells: [rich('B3LYP'), rich('-76.4')] })]),
			block('image', { type: 'file', file: { url: 'https://files.test/a/plot.png?x=1' }, caption: rich('能量图'), name: 'plot.png' }),
			block('pdf', { type: 'file', file: { url: 'https://files.test/b/paper.pdf' }, caption: [], name: 'paper.pdf' }),
			block('divider', {}),
			block('child_page', { title: '子页面' }),
			block('child_database', { title: '计算' }),
			block('table_of_contents', {}),
		],
		reading,
	);
	assert.equal(
		markdown,
		[
			'## 方法',
			'能量 **很低**，见 $E=mc^2$。',
			'- 甲\n- 乙\n  1. 乙一',
			// After another list: marked otherwise, or the two would be one.
			'* [x] 算完',
			'> [!TIP]\n> 先优化再算频率',
			'<details>\n<summary>推导 &lt;过程&gt;</summary>',
			'内容',
			'</details>',
			'<div class="columns">\n<div>',
			'左',
			'</div>\n<div>',
			'右',
			'</div>\n</div>',
			'```python\nprint(1)\n```',
			'```xyz\n@file ./assets/water.xyz\n```',
			'$$\n\\int f\n$$',
			'| 方法    | 能量    |\n| ----- | ----- |\n| B3LYP | -76.4 |',
			'![能量图](./img/plot.png)',
			'[paper.pdf](./assets/paper.pdf)',
			'---',
			'[子页面](/blog/sub-page/)',
			'```database\n{"source":"runs-db"}\n```',
		].join('\n\n'),
	);
});

test('a toggle’s title keeps its formats to Notion and back; other HTML in it goes as its words', async () => {
	const title = '推导 <strong>第一步</strong>，<code>x &lt; y</code>，<code class="language-math math-inline">E=mc^2</code>，<a href="https://example.com">网页</a>';
	const markdown = `<details>\n<summary>${title}</summary>\n\n内容\n\n</details>`;
	const [toggle] = await markdownToNotion(markdown, writing);
	const words = toggle.toggle.rich_text;
	assert.deepEqual(words.map((part) => part.equation?.expression ?? part.text.content), ['推导 ', '第一步', '，', 'x < y', '，', 'E=mc^2', '，', '网页']);
	assert.equal(words[1].annotations.bold, true);
	assert.equal(words[3].annotations.code, true);
	assert.equal(words[7].text.link.url, 'https://example.com');
	assert.equal(await notionToMarkdown([toggle], reading), markdown);
	const [other] = await markdownToNotion('<details>\n<summary><h3>大</h3></summary>\n\n内容\n\n</details>', writing);
	assert.equal(other.toggle.rich_text[0].text.content, '大');
});

test('the RetainNote’s Markdown as Notion’s blocks, and back as it was', async () => {
	const markdown = [
		'## 方法',
		'能量 **很低**，见 $E=mc^2$，[另一页](/blog/other/)和[网页](https://example.com)。',
		'- 甲\n- 乙\n  1. 乙一',
		'* [ ] 没算完',
		'> [!WARNING]\n> 小心虚频',
		'> 引用',
		'<details>\n<summary>推导</summary>',
		'内容',
		'</details>',
		'<div class="columns">\n<div>',
		'左',
		'</div>\n<div>',
		'右',
		'</div>\n</div>',
		'```xyz\n@file ./assets/water.xyz\n```',
		'$$\n\\int f\n$$',
		'| 方法 | 能量 |\n| --- | --- |\n| B3LYP | -76.4 |',
		'![能量图](./img/plot.png)',
		'[论文](./assets/paper.pdf)',
		'[另一页](/blog/other/)',
		'---',
	].join('\n\n');
	const blocks = await markdownToNotion(markdown, writing);
	assert.deepEqual(blocks.map((each) => each.type), ['heading_2', 'paragraph', 'bulleted_list_item', 'bulleted_list_item', 'to_do', 'callout', 'quote', 'toggle', 'column_list', 'code', 'equation', 'table', 'image', 'pdf', 'link_to_page', 'divider']);
	const words = blocks[1].paragraph.rich_text;
	assert.deepEqual(words.map((part) => part.type === 'equation' ? `$${part.equation.expression}$` : part.text.content), ['能量 ', '很低', '，见 ', '$E=mc^2$', '，', '另一页', '和', '网页', '。']);
	assert.equal(words[1].annotations.bold, true);
	assert.equal(words[5].text.link.url, 'https://www.notion.so/Other-0123abcd00000000000000000000beef');
	assert.equal(words[7].text.link.url, 'https://example.com');
	assert.equal(blocks[3].children[0].type, 'numbered_list_item');
	assert.deepEqual(blocks[5].callout.icon, { type: 'emoji', emoji: '⚠️' });
	assert.deepEqual((await markdownToNotion('> [!TIP]\n> <!-- callout: icon 🧪, color pink -->\n> 内容', writing)).map(({ callout }) => [callout.icon.emoji, callout.color, callout.rich_text[0].text.content, callout.children?.length ?? 0]), [['🧪', 'pink_background', '内容', 0]]);
	assert.equal(blocks[7].toggle.rich_text[0].text.content, '推导');
	assert.equal(blocks[8].children.length, 2);
	assert.deepEqual([blocks[9].code.language, blocks[9].code.caption[0].text.content], ['plain text', 'xyz']);
	assert.deepEqual(blocks[12].image, { type: 'file_upload', file_upload: { id: 'up-img/plot.png' }, caption: [blocks[12].image.caption[0]] });
	assert.equal(blocks[13].pdf.file_upload.id, 'up-assets/paper.pdf');
	assert.equal(blocks[14].link_to_page.page_id, 'page-other');

	// Back, as Notion would give them (its words as `plain_text`, its files at addresses of its own).
	const given = (list) => list.map((each) => {
		const value = structuredClone(each[each.type]);
		for (const key of ['rich_text', 'caption']) if (value[key]) value[key] = value[key].map((part) => ({ ...part, plain_text: part.text?.content ?? part.equation?.expression, href: part.text?.link?.url ?? null }));
		if (value.cells) value.cells = value.cells.map((cell) => cell.map((part) => ({ ...part, plain_text: part.text.content })));
		if (value.type === 'file_upload') {
			const name = value.file_upload.id.split('/').pop();
			Object.assign(value, { type: 'file', file: { url: `https://files.test/${name}` }, name });
		}
		return { type: each.type, has_children: Boolean(each.children), [each.type]: value, ...(each.children ? { children: given(each.children) } : {}) };
	});
	const back = await notionToMarkdown(given(blocks), reading);
	assert.equal(
		back,
		markdown.replace('| 方法 | 能量 |\n| --- | --- |\n| B3LYP | -76.4 |', '| 方法    | 能量    |\n| ----- | ----- |\n| B3LYP | -76.4 |'),
	);
});

/** A RetainNote's pages and files in a folder of its own, and Notion's stand-in. */
async function retainnote(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-notion-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const articles = new ArticleRepository(blogRoot);
	const manager = new ArticleFileManager(blogRoot);
	const notion = new FakeNotion();
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify({ notion: { token: notion.token, api: notion.base } }));
	let count = 0;
	const connector = new NotionConnector({
		settingsFile,
		blogRoot,
		articles,
		manager,
		databases: new Databases({ articles, history: null }),
		slugs: (taken) => {
			let slug;
			do slug = `page-${(count += 1)}`;
			while (taken.has(slug));
			return slug;
		},
		fetch: notion.fetch,
		spacing: 0,
	});
	return { root, blogRoot, articles, notion, connector, settingsFile };
}

test('a Notion page brought in: its sub-page, its database with its rows and their values, its picture kept here', async (t) => {
	const { blogRoot, articles, notion, connector } = await retainnote(t);
	notion.downloads.set('https://files.test/s3/plot.png?sig=1', { bytes: Buffer.from('PNG'), type: 'image/png' });
	const top = notion.addPage({ title: '项目', icon: '🧪', blocks: [block('paragraph', { rich_text: rich('开头') }), block('image', { type: 'file', file: { url: 'https://files.test/s3/plot.png?sig=1' }, caption: [] })] });
	notion.addPage({ title: '子页', parent: top.id, blocks: [block('paragraph', { rich_text: rich('子页的话') })] });
	const database = notion.addDatabase({ title: '计算', parent: top.id, properties: { 能量: { type: 'number', number: {} }, 方法: { type: 'select', select: { options: [{ name: 'B3LYP' }, { name: 'PBE0' }] } }, 收敛: { type: 'checkbox', checkbox: {} } } });
	notion.addPage({ title: '水', database: database.id, properties: { 能量: { type: 'number', number: -76.4 }, 方法: { type: 'select', select: { name: 'B3LYP' } }, 收敛: { type: 'checkbox', checkbox: true } }, blocks: [block('paragraph', { rich_text: rich('水的笔记') })] });

	assert.deepEqual((await connector.search('项目')).map((found) => [found.kind, found.title, found.icon, found.here]), [['page', '项目', '🧪', null]]);
	const made = await connector.import(top.id);
	assert.equal(made.title, '项目');
	assert.deepEqual([made.pages, made.files, made.missing], [4, 1, []]);
	const pages = await articles.list();
	const named = (title) => pages.find((page) => page.title === title);
	const source = await readFile(join(blogRoot, made.slug, 'index.md'), 'utf8');
	assert.match(source, /^icon: "🧪"$/mu);
	assert.match(source, /开头\n\n!\[plot\]\(\.\/img\/plot\.png\)/u);
	assert.equal(await readFile(join(blogRoot, made.slug, 'img', 'plot.png'), 'utf8'), 'PNG');
	assert.match(source, new RegExp(`\\[子页\\]\\(/blog/${named('子页').slug}/\\)`, 'u'));
	assert.match(source, new RegExp(`\`\`\`database\\n\\{"source":"${named('计算').slug}"\\}\\n\`\`\``, 'u'));
	assert.equal(named('子页').parent, made.slug);
	assert.equal(named('计算').type, 'database');
	const row = await readFile(join(blogRoot, named('水').slug, 'index.md'), 'utf8');
	assert.match(row, /props: \{ "能量": -76\.4, "方法": "B3LYP", "收敛": true \}/u);
	assert.match(row, /水的笔记/u);
	assert.match(await readFile(join(blogRoot, named('计算').slug, 'index.md'), 'utf8'), /"name": "方法",\n\s+"type": "select",\n\s+"options": \[\n\s+"B3LYP",\n\s+"PBE0"/u);
	// Found again: here already.
	assert.equal((await connector.search('项目'))[0].here, made.slug);
	// Sent back: the page it came from, changed (nothing changed there since).
	const sent = await connector.sendPage(made.slug);
	assert.deepEqual([sent.url, sent.created], [top.url, false]);
});

test('a page sent to Notion: made under the page chosen, its files sent up; sent again, changed in place, its sub-pages there kept; changed there since, not written over unless asked', async (t) => {
	const { blogRoot, articles, notion, connector, settingsFile } = await retainnote(t);
	const parent = notion.addPage({ title: '收件箱' });
	await articles.create({ slug: 'mine', title: '我的笔记', body: '第一段，**重点**。\n\n![图](./img/plot.png)\n\n```xyz\n@file ./assets/water.xyz\n```\n' });
	await mkdir(join(blogRoot, 'mine', 'img'), { recursive: true });
	await writeFile(join(blogRoot, 'mine', 'img', 'plot.png'), 'PNG');

	assert.equal(await connector.link('mine'), null);
	await assert.rejects(connector.sendPage('mine'), { statusCode: 400, code: 'parent' });
	const first = await connector.sendPage('mine', { parent: parent.id });
	assert.equal(first.created, true);
	const page = [...notion.objects.values()].find((thing) => thing.object === 'page' && thing.parent.page_id === parent.id);
	assert.equal(first.url, page.url);
	assert.deepEqual(notion.tree(page.id).map((each) => each.type), ['paragraph', 'image', 'code']);
	const upload = [...notion.uploads.values()][0];
	assert.deepEqual([upload.name, upload.type, upload.bytes.toString()], ['plot.png', 'image/png', 'PNG']);
	assert.deepEqual(await connector.link('mine'), { id: page.id, url: page.url });
	assert.equal(JSON.parse(await readFile(settingsFile, 'utf8')).notion.token, notion.token);

	// A sub-page made there; the page changed here and sent again: changed in place, the sub-page kept.
	notion.addPage({ title: 'Notion 里的子页', parent: page.id });
	const { revision, source } = await articles.read('mine');
	await articles.save('mine', { source: source.replace('第一段', '改过的第一段'), expectedRevision: revision });
	const again = await connector.sendPage('mine');
	assert.equal(again.created, false);
	assert.deepEqual(notion.tree(page.id).map((each) => each.type), ['child_page', 'paragraph', 'image', 'code']);
	assert.equal(notion.tree(page.id)[1].paragraph.rich_text[0].text.content, '改过的第一段，');

	// Changed in Notion since: refused, unless written over.
	notion.touch(page.id);
	await assert.rejects(connector.sendPage('mine'), { statusCode: 409, code: 'changed' });
	assert.equal((await connector.sendPage('mine', { force: true })).created, false);
	// Gone from Notion: sent anew, under a page chosen.
	notion.objects.get(page.id).in_trash = true;
	await assert.rejects(connector.sendPage('mine'), { code: 'parent' });
});

test('a page’s pictures and files go to Notion as the RetainNote writes them: a picture with its size, one among words, files linked in a sentence or a list; a large one in parts; one too large for the workspace said so', async (t) => {
	const { blogRoot, articles, notion, connector } = await retainnote(t);
	const parent = notion.addPage({ title: '收件箱' });
	const body = [
		'![势能曲线](./img/plot.png){width=65%}',
		'前面的话 ![小图](./img/small.png){width=30%} 后面的话',
		'原文在此：[论文.pdf](./assets/paper.pdf)（可复现）。',
		'- 全部文章：[文章.7z](./assets/articles.7z)\n- 视频：[视频.7z](./assets/video.7z)',
	].join('\n\n');
	await articles.create({ slug: 'files', title: '有文件的页', body: `${body}\n` });
	await mkdir(join(blogRoot, 'files', 'img'), { recursive: true });
	await mkdir(join(blogRoot, 'files', 'assets'), { recursive: true });
	await writeFile(join(blogRoot, 'files', 'img', 'plot.png'), 'PNG');
	await writeFile(join(blogRoot, 'files', 'img', 'small.png'), 'small');
	await writeFile(join(blogRoot, 'files', 'assets', 'paper.pdf'), '%PDF');
	const large = Buffer.alloc(25 * 1024 * 1024 + 3, 7);
	await writeFile(join(blogRoot, 'files', 'assets', 'articles.7z'), large);
	// Over the workspace's limit (30 MB here; 5 MB on a free plan): never read, never sent.
	await writeFile(join(blogRoot, 'files', 'assets', 'video.7z'), '');
	await truncate(join(blogRoot, 'files', 'assets', 'video.7z'), 40 * 1024 * 1024);
	notion.largestFile = 30 * 1024 * 1024;

	const sent = await connector.sendPage('files', { parent: parent.id });
	const page = [...notion.objects.values()].find((thing) => thing.object === 'page' && thing.parent.page_id === parent.id);
	const tree = notion.tree(page.id);
	assert.deepEqual(tree.map((each) => each.type), ['image', 'paragraph', 'image', 'paragraph', 'paragraph', 'pdf', 'bulleted_list_item', 'bulleted_list_item']);
	assert.equal(tree[1].paragraph.rich_text[0].text.content, '前面的话 ');
	assert.equal(tree[3].paragraph.rich_text[0].text.content, ' 后面的话');
	assert.equal(tree[0].image.caption[0].text.content, '势能曲线');
	assert.equal(tree[4].paragraph.rich_text.map((part) => part.text.content).join(''), '原文在此：论文.pdf（可复现）。');
	assert.deepEqual(tree[6].children.map((each) => [each.type, each.file.caption[0].text.content]), [['file', '文章.7z']]);
	assert.equal(tree[7].children, undefined);
	const byName = new Map([...notion.uploads.values()].map((each) => [each.name, each]));
	assert.equal(byName.get('plot.png').bytes.toString(), 'PNG');
	assert.equal(byName.get('paper.pdf').type, 'application/pdf');
	// 25 MB: in three parts of 10, 10 and 5 MB, put together as it was.
	assert.equal(byName.get('articles.7z').parts, 3);
	assert.equal(byName.get('articles.7z').type, 'application/x-7z-compressed');
	assert.ok(byName.get('articles.7z').bytes.equals(large));
	assert.equal(byName.has('video.7z'), false);
	assert.equal(sent.skipped.length, 1);
	assert.match(sent.skipped[0], /^assets\/video\.7z（.*上限）$/u);
});

test('a page sent in the background: refused at once when it cannot go; else how far it has come, then what came of it', async (t) => {
	const { blogRoot, articles, notion, connector } = await retainnote(t);
	const parent = notion.addPage({ title: '收件箱' });
	await articles.create({ slug: 'big', title: '大文件', body: '[数据.7z](./assets/data.7z)\n' });
	await mkdir(join(blogRoot, 'big', 'assets'), { recursive: true });
	await writeFile(join(blogRoot, 'big', 'assets', 'data.7z'), Buffer.alloc(21 * 1024 * 1024, 1));

	await assert.rejects(connector.startSending('big'), { code: 'parent' });
	const { id } = await connector.startSending('big', { parent: parent.id });
	const seen = [];
	let now = connector.sending(id);
	while (!now.done) {
		if (now.file) seen.push(`${now.file} ${now.sent}/${now.size}`);
		await new Promise((done) => setTimeout(done, 1));
		now = connector.sending(id);
	}
	assert.equal(now.error, null);
	assert.equal(now.result.created, true);
	assert.equal(now.files, 1);
	assert.ok(seen.includes(`data.7z ${10 * 1024 * 1024}/${21 * 1024 * 1024}`), seen.join(', '));
	assert.throws(() => connector.sending('nope'), { code: 'no-sending' });
});

test('the key: kept, never shown; one Notion does not take said so', async (t) => {
	const { connector, settingsFile, notion } = await retainnote(t);
	assert.deepEqual(await connector.shown(), { tokenSaved: true });
	assert.deepEqual(await connector.check(), { tokenSaved: true, name: 'RetainNote', workspace: '我的工作区' });
	await assert.rejects(connector.setToken('wrong'), { statusCode: 401 });
	assert.equal(JSON.parse(await readFile(settingsFile, 'utf8')).notion.token, 'wrong');
	assert.deepEqual(await connector.setToken(' '), { tokenSaved: false });
	assert.equal(JSON.parse(await readFile(settingsFile, 'utf8')).notion.token, undefined);
	assert.equal(JSON.parse(await readFile(settingsFile, 'utf8')).notion.api, notion.base);
	await assert.rejects(connector.search(''), { code: 'no-token' });
});
