import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseRetainNoteDocument } from '@blog/document/index.ts';
import { cellMarkdown, editBlocks, setTableCell, viewBlock, type BlockEdit } from '../block-edits.ts';
import { BlockEditError, blockId, indexBlocks } from '../block-ids.ts';
import { ownText } from '../block-tree.ts';

const F = '```';
/** One of every kind of block, in one another too. */
const KINDS = `
# 标题

正文一段，有 $E$ 和 **粗体**。

- 甲

  第二段

  ${F}js
  a

  b
  ${F}
- 乙
  1. 乙一
  2. 乙二

     乙二的第二段

* 紧的一
* 紧的二

说明。

- [ ] 待办
- [x] 做完了

> 引用
>
> - 引用项
>
>   续段
>
> ${F}
> x
> ${F}

> [!TIP]- 标题
> 提示正文
>
> - 一
> - 二

<details>
<summary>外</summary>

段

<details>
<summary>内</summary>

内段

</details>

</details>

<div class="columns">
<div>

左

- 左项

</div>
<div>

右

</div>
</div>

| 方法 | 能量 |
| --- | ---: |
| HF | -76.0 |

$$
E = mc^2
$$

![图](./img/a.png)

[文件](./assets/a.pdf)

[子页](/blog/child/)

---

[TOC]

${F}database
source: x
${F}

<section>
别的 HTML
</section>

脚注[^a]和[引用链接][r]。

[^a]: 注文

    注文第二段

[r]: https://example.com

重复。

重复。
`;
const samples: Array<[string, string]> = [
	['各种块', KINDS],
	...['chemistry-rendering', 'hartree-fock-start', 'retainnote-fixture'].map((name): [string, string] => [name, parseRetainNoteDocument(readFileSync(new URL(`../../../tests/fixtures/articles/${name}/index.md`, import.meta.url), 'utf8').replace(/\r\n/gu, '\n')).body.raw]),
];

/** The id of the block (of `type`) saying `text`, the `nth` such. */
function named(body: string, text: string, type?: string, nth = 0): string {
	const index = indexBlocks(body);
	const found = index.entries.filter(({ node }) => ownText(body, node).text.includes(text) && (!type || node.type === type) && !(node.children ?? []).some((child) => index.of.has(child) && ownText(body, child).text.includes(text) && !type));
	assert.ok(found[nth], `有「${text}」这一块`);
	return blockId(index, found[nth]!);
}
const refused = (code: string, message?: RegExp) => (error: unknown) => {
	assert.ok(error instanceof BlockEditError, String(error));
	assert.equal(error.code, code, error.message);
	assert.ok(error.hint);
	if (message) assert.match(error.message, message);
	return true;
};
const edited = (body: string, ...edits: BlockEdit[]) => editBlocks(body, edits).body;

for (const [name, text] of samples) for (const [ends, body] of [['LF', text], ['CRLF', text.replace(/\n/gu, '\r\n')]] as const) {
	test(`${name}（${ends}）：每一块插入、替换、删除后，其余部分逐字节相同`, () => {
		const index = indexBlocks(body);
		assert.ok(index.entries.length > 5);
		for (const entry of index.entries) {
			const { node } = entry;
			const id = blockId(index, entry);
			const words = node.type === 'list_item' ? '- 新放的字' : '新放的字。';
			const [before, after] = [body.slice(0, node.from), body.slice(node.to)];
			const where = `${node.type}：${body.slice(node.from, node.to).slice(0, 40)}`;
			const pure = (made: string) => {
				if (ends === 'CRLF') assert.doesNotMatch(made, /(?<!\r)\n/u, where);
				return made;
			};
			assert.equal(edited(body, { op: 'replace', id, markdown: ownText(body, node).text }), body, `原样换回：${where}`);

			const later = pure(edited(body, { op: 'insert', after: id, markdown: words }));
			assert.ok(later.startsWith(body.slice(0, node.to)) && later.endsWith(after) && later.includes('新放的字'), `后面插入：${where}`);
			const sooner = pure(edited(body, { op: 'insert', before: id, markdown: words }));
			assert.ok(sooner.startsWith(before.replace(/[>\s]+$/u, '')) && sooner.endsWith(body.slice(node.from)) && sooner.includes('新放的字'), `前面插入：${where}`);

			// Still used by the text: not taken away by itself.
			if (['footnote_def', 'link_def'].includes(node.type)) {
				assert.throws(() => edited(body, { op: 'delete', id }), refused('STRUCTURE_CHANGED', /牵动别的块/u), where);
				continue;
			}
			const instead = pure(edited(body, { op: 'replace', id, markdown: words }));
			assert.ok(instead.startsWith(before.replace(/[>\s]+$/u, '')) && instead.endsWith(after.replace(/^[>\s]+/u, '')) && instead.includes('新放的字'), `替换：${where}`);
			const gone = pure(edited(body, { op: 'delete', id }));
			// The mark before the first item or block of a list goes with it; the next item says what the list counts from.
			assert.ok(gone.startsWith(before.replace(/[>\s]+$/u, '').replace(/(?:[-*+]|\d+[.)])$/u, '').replace(/[>\s]+$/u, '')), `删除，前面：${where}`);
			assert.ok(gone.endsWith(after.replace(/^[>\s]+/u, '').replace(/^\d+/u, '')), `删除，后面：${where}`);
		}
	});
}

/** The lines with something on them, without what goes before a line in a quote or list. */
const linesOf = (text: string) => text.split(/\r?\n/u).map((line) => line.replace(/^[>\s]+/u, '')).filter(Boolean);

for (const [name, text] of samples) for (const [ends, body] of [['LF', text], ['CRLF', text.replace(/\n/gu, '\r\n')]] as const) {
	test(`${name}（${ends}）：每一块移到末尾，其余部分逐字节相同；移回来和原来一样`, () => {
		const index = indexBlocks(body);
		const kept: string[] = [];
		for (const entry of index.entries) {
			const { node } = entry;
			const id = blockId(index, entry);
			const own = ownText(body, node).text;
			const where = `${node.type}：${body.slice(node.from, node.to).slice(0, 40)}`;
			const plan = editBlocks(body, [{ op: 'move', id, at: 'end' }]);
			if (plan.results[0]!.unchanged) {
				assert.equal(plan.body, body, where);
				continue;
			}
			if (ends === 'CRLF') assert.doesNotMatch(plan.body, /(?<!\r)\n/u, where);
			// Its own words at the end, as they were; before them the page without it, as when it is deleted.
			const tail = plan.body.trimEnd().replace(/\r\n/gu, '\n');
			assert.ok(tail.endsWith(`\n\n${own}`), `末尾：${where}`);
			if (!['footnote_def', 'link_def'].includes(node.type)) {
				const without = edited(body, { op: 'delete', id }).trimEnd();
				assert.equal(plan.body.slice(0, without.length), without, `其余：${where}`);
				assert.equal(tail.length, without.replace(/\r\n/gu, '\n').length + 2 + own.length, `其余：${where}`);
			}
			assert.deepEqual(plan.lostPages, []);

			// Back beside the block it was beside.
			const beside = node.parent!.children!;
			const at = beside.indexOf(node);
			const near = beside[at - 1] ?? beside[at + 1];
			const now = indexBlocks(plan.body);
			const same = near ? now.entries.filter((each) => each.node.type === near.type && ownText(plan.body, each.node).text === ownText(body, near).text) : [];
			if (same.length !== 1) {
				kept.push(`${node.type} ${near ? '旁边那块有几处一样' : '原来的容器里只有它'}`);
				continue;
			}
			const back = edited(plan.body, { op: 'move', id: plan.results[0]!.ids[0]!, [beside[at - 1] ? 'after' : 'before']: blockId(now, same[0]!) });
			// Only one blank line between blocks is what a move leaves: none, or several, become one.
			const usual = node.parent!.type === 'list' || [beside[at - 1], node, beside[at + 1]].every((each, order, all) => order === 0 || !each || !all[order - 1] || body.slice(all[order - 1]!.to, each.from).match(/\n/gu)?.length === 2);
			if (!usual) assert.deepEqual(linesOf(back), linesOf(body), `移回：${where}`);
			else assert.equal(back, body, `移回：${where}`);
		}
		assert.ok(kept.length < index.entries.length / 2, kept.join('\n'));
	});
}

test('移动：各种位置；连续几块；移到原位、移到自己里面、和别的改动碰到一起', () => {
	const body = '## 甲\n\n一\n\n二\n\n## 乙\n\n三\n\n四\n';
	const id = (text: string) => named(body, text);
	assert.equal(edited(body, { op: 'move', id: id('四'), before: id('二') }), '## 甲\n\n一\n\n四\n\n二\n\n## 乙\n\n三\n');
	assert.equal(edited(body, { op: 'move', id: id('一'), section: '乙' }), '## 甲\n\n二\n\n## 乙\n\n三\n\n四\n\n一\n');
	assert.equal(edited(body, { op: 'move', id: id('一'), section: '乙', at: 'start' }), '## 甲\n\n二\n\n## 乙\n\n一\n\n三\n\n四\n');
	const section = editBlocks(body, [{ op: 'move', id: id('乙'), through: id('四'), at: 'start' }]);
	assert.equal(section.body, '## 乙\n\n三\n\n四\n\n## 甲\n\n一\n\n二\n');
	assert.deepEqual([section.results[0]!.ids.length, section.results[0]!.line, section.results[0]!.unchanged], [3, 1, undefined]);
	assert.equal(edited(section.body, { op: 'move', id: section.results[0]!.ids[0]!, through: section.results[0]!.ids[2]!, at: 'end' }), body);

	for (const place of [{ after: id('一') }, { before: id('二') }, { after: id('二') }, { section: '甲' }] as const) {
		const plan = editBlocks(body, [{ op: 'move', id: id('二'), ...place }, { op: 'replace_text', id: id('三'), old: '三', new: '叁' }]);
		assert.equal(plan.body, body.replace('三', '叁'));
		assert.deepEqual([plan.results[0]!.unchanged, plan.results[0]!.ids.length], [true, 1]);
	}

	assert.throws(() => edited(body, { op: 'move', id: id('甲'), section: '甲' }), refused('INVALID_ARGUMENTS', /它自己里面/u));
	const quote = '前\n\n> 一\n>\n> 二\n';
	assert.throws(() => edited(quote, { op: 'move', id: named(quote, '一', 'quote'), after: named(quote, '一', 'paragraph') }), refused('INVALID_ARGUMENTS', /它自己里面/u));
	assert.throws(() => edited(body, { op: 'move', id: id('一') }), refused('INVALID_ARGUMENTS', /没写移到哪里/u));
	assert.throws(() => edited(body, { op: 'move', id: id('四'), through: id('三'), at: 'start' }), refused('INVALID_ARGUMENTS', /同一层/u));
	assert.throws(() => edited(quote, { op: 'move', id: named(quote, '前'), through: named(quote, '二', 'paragraph'), at: 'end' }), refused('INVALID_ARGUMENTS', /同一层/u));

	// Beside a block that goes, or that another takes the place of: where it was.
	assert.equal(edited(body, { op: 'delete', id: id('一') }, { op: 'move', id: id('四'), after: id('一') }), '## 甲\n\n四\n\n二\n\n## 乙\n\n三\n');
	assert.equal(edited(body, { op: 'replace', id: id('一'), markdown: '壹' }, { op: 'move', id: id('四'), before: id('一') }), '## 甲\n\n四\n\n壹\n\n二\n\n## 乙\n\n三\n');
	// In one that goes, or itself changed otherwise: refused.
	assert.throws(() => edited(quote, { op: 'delete', id: named(quote, '一', 'quote') }, { op: 'insert', after: named(quote, '一', 'paragraph'), markdown: 'x' }), refused('INVALID_ARGUMENTS', /还有别的改动/u));
	assert.throws(() => edited(quote, { op: 'delete', id: named(quote, '一', 'quote') }, { op: 'move', id: named(quote, '前'), after: named(quote, '一', 'paragraph') }), refused('INVALID_ARGUMENTS', /还有别的改动/u));
	for (const other of [{ op: 'delete', id: id('一') }, { op: 'replace', id: id('一'), markdown: 'x' }, { op: 'move', id: id('一'), at: 'start' }] as BlockEdit[]) {
		assert.throws(() => edited(body, { op: 'move', id: id('一'), at: 'end' }, other), refused('INVALID_ARGUMENTS', /同一块/u));
	}
	// Beside one that is moved too: before it goes, or after?
	assert.throws(() => edited(body, { op: 'move', id: id('一'), at: 'end' }, { op: 'move', id: id('二'), after: id('一') }), refused('INVALID_ARGUMENTS', /要移走/u));
	assert.throws(() => edited(body, { op: 'insert', after: id('一'), markdown: 'x' }, { op: 'move', id: id('一'), at: 'end' }), refused('INVALID_ARGUMENTS', /要移走/u));
	assert.equal(edited(body, { op: 'move', id: id('一'), at: 'end' }, { op: 'move', id: id('二'), at: 'end' }), '## 甲\n\n## 乙\n\n三\n\n四\n\n一\n\n二\n');
});

test('移动列表项：同一列表里连空格都不变；换列表换符号，宽度变了里面的行跟着缩进；起始号不变', () => {
	const item = (body: string, text: string, nth = 0) => named(body, text, 'list_item', nth);
	const own = '- 一\n-   二\n\n    续\n- 三\n';
	assert.equal(edited(own, { op: 'move', id: item(own, '二'), after: item(own, '三') }), '- 一\n- 三\n-   二\n\n    续\n');
	const counted = '3. 三\n4. 四\n5. 五\n';
	const first = editBlocks(counted, [{ op: 'move', id: item(counted, '五'), before: item(counted, '三') }]);
	assert.equal(first.body, '3. 五\n3. 三\n4. 四\n');
	assert.equal(edited(first.body, { op: 'move', id: first.results[0]!.ids[0]!, after: item(first.body, '四') }), counted);
	assert.equal(edited(counted, { op: 'move', id: item(counted, '三'), after: item(counted, '五') }), '3. 四\n5. 五\n6. 三\n');
	// From one mark to another, in a quote, with Windows line ends.
	const two = '- 甲\n\n  第二段\n\n  ```\n  a\n   \n  b\n  ```\n- 乙\n\n隔开\n\n> 9. 九\n> 10. 十\n>\n> 尾\n'.replaceAll('\n', '\r\n');
	const moved = editBlocks(two, [{ op: 'move', id: item(two, '甲'), after: item(two, '十') }]);
	assert.equal(moved.body, '- 乙\n\n隔开\n\n> 9. 九\n> 10. 十\n> 11. 甲\n>\n>     第二段\n>\n>     ```\n>     a\n>      \n>     b\n>     ```\n>\n> 尾\n'.replaceAll('\n', '\r\n'));
	assert.equal(edited(moved.body, { op: 'move', id: moved.results[0]!.ids[0]!, before: item(moved.body, '乙') }), two);
	// Nested, several at once, a whole list in among items; out of a list, a list of its own.
	const deep = '- 甲\n  - 子一\n  - 子二\n  - 子三\n- 乙\n\n段\n';
	assert.equal(edited(deep, { op: 'move', id: item(deep, '子一', 1), through: item(deep, '子二', 1), after: item(deep, '乙') }), '- 甲\n  - 子三\n- 乙\n- 子一\n- 子二\n\n段\n');
	assert.equal(edited(deep, { op: 'move', id: named(deep, '子一', 'list', 1), after: item(deep, '乙') }), '- 甲\n- 乙\n- 子一\n- 子二\n- 子三\n\n段\n');
	assert.equal(edited(deep, { op: 'move', id: item(deep, '子二', 1), at: 'end' }), '- 甲\n  - 子一\n  - 子三\n- 乙\n\n段\n\n- 子二\n');
	assert.throws(() => edited(deep, { op: 'move', id: named(deep, '段'), after: item(deep, '乙') }), refused('INVALID_ARGUMENTS', /列表项/u));
	assert.throws(() => edited(deep, { op: 'move', id: item(deep, '甲'), after: item(deep, '子二', 1) }), refused('INVALID_ARGUMENTS', /它自己里面/u));
	// The only item: its list goes with it.
	assert.equal(edited('甲\n\n1. 一\n\n- 二\n', { op: 'move', id: item('甲\n\n1. 一\n\n- 二\n', '一'), after: item('甲\n\n1. 一\n\n- 二\n', '二') }), '甲\n\n- 二\n- 一\n');
	const lists = '- 一\n\n隔开\n\n- 二\n';
	assert.equal(editBlocks(lists, [{ op: 'move', id: named(lists, '隔开'), at: 'end' }]).merged.length, 1);
});

test('移进移出引用、提示块、折叠块；子页块不算去掉；重名定义不能越过去；没合上的代码块不能移到前面', () => {
	const body = '段一\n续行\n\n> 引用\n>\n> 二\n\n> [!TIP] 题\n> 提示\n>\n> 三\n\n<details>\n<summary>外</summary>\n\n内\n\n四\n\n</details>\n\n[子页](/blog/child/)\n';
	const paragraph = (text: string) => named(body, text, 'paragraph');
	assert.equal(edited(body, { op: 'move', id: paragraph('段一'), after: paragraph('引用') }), body.replace('段一\n续行\n\n', '').replace('> 引用\n>\n', '> 引用\n>\n> 段一\n> 续行\n>\n'));
	assert.equal(edited(body, { op: 'move', id: paragraph('提示'), before: paragraph('段一') }), `提示\n\n${body.replace('> 提示\n>\n', '')}`);
	const plan = editBlocks(body, [{ op: 'move', id: named(body, '子页'), before: paragraph('四') }]);
	assert.equal(plan.body, body.replace('\n\n[子页](/blog/child/)', '').replace('四', '[子页](/blog/child/)\n\n四'));
	assert.deepEqual(plan.lostPages, []);
	const twice = '见[^a]\n\n[^a]: 甲\n\n[^a]: 乙\n';
	assert.throws(() => edited(twice, { op: 'move', id: named(twice, '乙'), at: 'start' }), refused('STRUCTURE_CHANGED', /另一处定义/u));
	const open = `一\n\n二\n\n${F}js\nlet a\n`;
	assert.throws(() => edited(open, { op: 'move', id: named(open, 'let a'), after: named(open, '一') }), refused('STRUCTURE_CHANGED'));
});

test('读出的块：类型、编号、容器里的块；引用和列表里的内容不带外面的前缀', () => {
	const index = indexBlocks(KINDS);
	const types = new Set(index.entries.map(({ node }) => node.type));
	assert.deepEqual([...types].sort(), ['callout', 'code', 'columns', 'database', 'divider', 'file', 'footnote_def', 'heading', 'image', 'link_def', 'list', 'list_item', 'math', 'page_link', 'paragraph', 'quote', 'raw', 'table', 'toc', 'toggle'].sort());
	assert.equal(new Set(index.entries.map((entry) => blockId(index, entry))).size, index.entries.length);
	const views = index.root.children!.map((node) => viewBlock(index, node));
	const quote = views.find(({ type }) => type === 'quote')!;
	assert.deepEqual(quote.blocks!.map(({ type, markdown }) => [type, markdown]), [['paragraph', '引用'], ['list', undefined], ['code', `${F}\nx\n${F}`]]);
	const callout = views.find(({ type }) => type === 'callout')!;
	assert.equal(callout.title, '[!TIP]- 标题');
	assert.equal(callout.blocks![0]!.markdown, '提示正文');
	const toggle = views.find(({ type }) => type === 'toggle')!;
	assert.deepEqual([toggle.title, toggle.blocks!.map(({ type }) => type)], ['外', ['paragraph', 'toggle']]);
	assert.equal(views.find(({ type }) => type === 'page_link')!.page, 'child');
	// In code, neither a page's link nor a database.
	assert.deepEqual(indexBlocks(`${F}md\n[子页](/blog/child/)\n${F}\n`).entries.map(({ node }) => node.type), ['code']);
});

test('位置：某节或整页的开头、末尾；空页面；# 写在代码块里不是标题', () => {
	const body = `\n开头。\n\n## 甲\n\n一\n\n${F}\n## 乙\n${F}\n\n### 甲下\n\n二\n\n## 乙\n\n三\n`;
	assert.equal(edited(body, { op: 'insert', section: '甲', markdown: '新' }), body.replace('二\n', '二\n\n新\n'));
	assert.equal(edited(body, { op: 'insert', section: '## 甲', at: 'start', markdown: '新' }), body.replace('## 甲\n', '## 甲\n\n新\n'));
	assert.equal(edited(body, { op: 'insert', section: '乙', at: 'end', markdown: '新' }), `${body}\n新\n`);
	assert.equal(edited(body, { op: 'insert', at: 'start', markdown: '新' }), body.replace('开头。', '新\n\n开头。'));
	assert.equal(edited(body, { op: 'insert', markdown: '新一\n\n新二\n' }), `${body.trimEnd()}\n\n新一\n\n新二\n`);
	assert.equal(edited('\n', { op: 'insert', markdown: '新' }), '\n新\n');
	assert.equal(edited('', { op: 'insert', markdown: '一' }, { op: 'insert', markdown: '二' }), '一\n\n二\n');
	assert.throws(() => edited(body, { op: 'insert', section: '没有', markdown: '新' }), refused('INVALID_ARGUMENTS', /没有标题/u));
	assert.throws(() => edited(body, { op: 'insert', section: '甲', before: 'b', markdown: '新' }), refused('INVALID_ARGUMENTS'));

	const twice = '## 甲\n\n一\n\n## 甲\n\n二\n';
	assert.throws(() => edited(twice, { op: 'insert', section: '甲', markdown: '新' }), (error: unknown) => {
		refused('AMBIGUOUS_TARGET')(error);
		const { candidates } = error as BlockEditError;
		assert.deepEqual(candidates!.map(({ after }) => after), ['一', '二']);
		// One of them, sent as it was given.
		assert.equal(edited(twice, { op: 'insert', section: candidates![1]!.id, markdown: '新' }), `${twice}\n新\n`);
		return true;
	});
});

test('一次几处：都按改之前的编号算；一处不行就全不改；结果给出新编号', () => {
	const body = '## 甲\n\n一\n\n二\n\n三\n\n四\n';
	const ids = ['一', '二', '三', '四'].map((text) => named(body, text));
	const plan = editBlocks(body, [
		{ op: 'delete', id: ids[0]! },
		{ op: 'replace', id: ids[1]!, markdown: '贰\n\n贰又' },
		{ op: 'insert', before: ids[1]!, markdown: '前' },
		{ op: 'insert', after: ids[1]!, markdown: '后' },
		{ op: 'replace_text', id: ids[2]!, old: '三', new: '叁' },
		{ op: 'delete', id: ids[3]! },
	]);
	assert.equal(plan.body, '## 甲\n\n前\n\n贰\n\n贰又\n\n后\n\n叁\n');
	assert.deepEqual(plan.results.map(({ ids, line }) => [ids.length, line]), [[0, undefined], [2, 5], [1, 3], [1, 9], [1, 11], [0, undefined]]);
	assert.equal(edited(plan.body, { op: 'delete', id: plan.results[1]!.ids[1]! }), '## 甲\n\n前\n\n贰\n\n后\n\n叁\n');
	assert.throws(() => editBlocks(body, [{ op: 'delete', id: ids[0]! }, { op: 'replace', id: ids[0]!, markdown: 'x' }]), refused('INVALID_ARGUMENTS', /同一块/u));
	const quote = '> 一\n>\n> 二\n';
	assert.throws(() => editBlocks(quote, [{ op: 'replace', id: named(quote, '一', 'quote'), markdown: 'x' }, { op: 'delete', id: named(quote, '二', 'paragraph') }]), refused('INVALID_ARGUMENTS', /还有别的改动/u));
	assert.throws(() => editBlocks(body, [{ op: 'replace', id: ids[0]!, markdown: ' \n' }]), refused('INVALID_ARGUMENTS', /不能为空/u));
	assert.equal(edited(body, ...ids.map((id): BlockEdit => ({ op: 'delete', id })), { op: 'delete', id: named(body, '甲') }), '\n');
});

test('列表：沿用原来的符号、松紧和编号；删掉第一项，起始号交给下一项；项之间只能放列表项', () => {
	const loose = '*   一\n\n*   二\n';
	assert.equal(edited(loose, { op: 'insert', after: named(loose, '一', 'list_item'), markdown: '- 新\n  续' }), '*   一\n\n*   新\n    续\n\n*   二\n');
	const counted = '3) 三\n4) 四\n5) 五\n';
	assert.equal(edited(counted, { op: 'delete', id: named(counted, '三', 'list_item') }), '3) 四\n5) 五\n');
	assert.equal(edited(counted, { op: 'insert', before: named(counted, '三', 'list_item'), markdown: '1. 新' }), '3) 新\n3) 三\n4) 四\n5) 五\n');
	assert.equal(edited(counted, { op: 'insert', after: named(counted, '五', 'list_item'), markdown: '- 六\n- 七' }), `${counted}6) 六\n7) 七\n`);
	const ones = '1. 一\n1. 二\n';
	assert.equal(edited(ones, { op: 'insert', after: named(ones, '一', 'list_item'), markdown: '- 新' }), '1. 一\n1. 新\n1. 二\n');
	const todo = '> - [ ] 一\n> - [x] 二\n';
	assert.equal(edited(todo, { op: 'insert', after: named(todo, '一', 'list_item'), markdown: '- [ ] 新\n\n  续' }), '> - [ ] 一\n> - [ ] 新\n>\n>   续\n> - [x] 二\n');
	assert.throws(() => edited(todo, { op: 'insert', after: named(todo, '一', 'list_item'), markdown: '一段' }), refused('INVALID_ARGUMENTS', /列表项/u));
	assert.equal(edited('甲\n\n- 一\n\n乙\n', { op: 'delete', id: named('甲\n\n- 一\n\n乙\n', '一', 'list_item') }), '甲\n\n乙\n');
	const deep = '- 甲\n  - 子\n';
	assert.equal(edited(deep, { op: 'insert', after: named(deep, '甲', 'paragraph'), markdown: '新' }), '- 甲\n\n  新\n\n  - 子\n');
});

test('两个列表挨到一起并成一个，写进结果', () => {
	const body = '- 一\n\n隔开\n\n- 二\n';
	const plan = editBlocks(body, [{ op: 'delete', id: named(body, '隔开') }]);
	assert.equal(plan.body, '- 一\n\n- 二\n');
	assert.equal(plan.merged.length, 1);
	assert.equal(edited(plan.body, { op: 'delete', id: plan.merged[0]! }), '\n');
	// Of another kind, they stay two.
	assert.deepEqual(editBlocks('- 一\n\n隔开\n\n1. 二\n', [{ op: 'delete', id: named('- 一\n\n隔开\n\n1. 二\n', '隔开') }]).merged, []);
});

test('脚注和链接定义：补上定义，正文里的引用生效，写进结果；还在用的不能单独去掉，也不能换成别的', () => {
	const body = '见[^a]和[文献][r]。\n\n别的。\n';
	const plan = editBlocks(body, [{ op: 'insert', markdown: '[^a]: 注文\n\n[r]: https://example.com' }]);
	assert.equal(plan.body, `${body}\n[^a]: 注文\n\n[r]: https://example.com\n`);
	assert.deepEqual(plan.activated, [named(plan.body, '见[^a]')]);
	assert.throws(() => edited(plan.body, { op: 'delete', id: named(plan.body, '注文') }), refused('STRUCTURE_CHANGED', /牵动/u));
	// With what uses it, it goes.
	const without = edited(plan.body, { op: 'delete', id: named(plan.body, '注文') }, { op: 'replace_text', id: named(plan.body, '见[^a]'), old: '[^a]', new: '' });
	assert.equal(without, '见和[文献][r]。\n\n别的。\n\n[r]: https://example.com\n');
	assert.throws(() => edited(plan.body, { op: 'insert', at: 'start', markdown: '[r]: https://other.example' }), refused('STRUCTURE_CHANGED', /另一处定义/u));
	assert.match(edited(plan.body, { op: 'replace', id: named(plan.body, 'example.com'), markdown: '[r]: https://other.example' }), /\[r\]: https:\/\/other\.example\n$/u);
});

test('会牵动别的块就不改：没合上的代码块', () => {
	const body = '一\n\n二\n';
	assert.throws(() => edited(body, { op: 'insert', after: named(body, '一'), markdown: `${F}js\nlet a` }), refused('STRUCTURE_CHANGED'));
	assert.throws(() => edited(body, { op: 'insert', after: named(body, '一'), markdown: '<!-- 没合上' }), refused('STRUCTURE_CHANGED'));
});

test('局部替换：在这一块里恰好一处，只换那几个字', () => {
	const body = '> 甲乙\r\n>丙丁 甲\r\n>\r\n> 尾\r\n\r\n甲乙\r\n';
	const id = named(body, '丙丁');
	assert.equal(edited(body, { op: 'replace_text', id, old: '乙\n丙', new: '乙。\n新\n丙' }), '> 甲乙。\r\n> 新\r\n> 丙丁 甲\r\n>\r\n> 尾\r\n\r\n甲乙\r\n');
	assert.throws(() => edited(body, { op: 'replace_text', id, old: '甲', new: 'x' }), refused('AMBIGUOUS_TARGET'));
	assert.throws(() => edited(body, { op: 'replace_text', id, old: '没有', new: 'x' }), refused('INVALID_ARGUMENTS'));
	assert.throws(() => edited('<section>\n甲\n</section>\n', { op: 'replace_text', id: named('<section>\n甲\n</section>\n', '甲'), old: '甲', new: 'x' }), refused('INVALID_ARGUMENTS', /HTML/u));
	const two = '甲和乙\n';
	assert.equal(edited(two, { op: 'replace_text', id: named(two, '甲'), old: '甲', new: '子' }, { op: 'replace_text', id: named(two, '甲'), old: '乙', new: '丑' }), '子和丑\n');
});

test('读过以后页面改了：认得准才照做，认不准给出候选', () => {
	const read = '## 甲\n\n待定\n\n## 乙\n\n写报告\n\n## 丙\n\n说明\n\n结尾\n';
	const id = named(read, '待定');
	// Elsewhere: still that one.
	assert.equal(edited(read.replace('结尾', '改了结尾'), { op: 'replace', id, markdown: '好了' }), read.replace('待定', '好了').replace('结尾', '改了结尾'));
	// Filled in, and another now says the same: not that one.
	const swapped = read.replace('待定', '填好了').replace('写报告', '待定');
	assert.throws(() => edited(swapped, { op: 'replace', id, markdown: '好了' }), (error: unknown) => {
		refused('AMBIGUOUS_TARGET')(error);
		assert.deepEqual((error as BlockEditError).candidates!.map(({ heading, text }) => [heading, text]), [['乙', '待定']]);
		return true;
	});
	// The same within one section: the words before each item tell them apart.
	const items = '- 甲：\n  - 待定\n- 乙：\n  - 写报告\n';
	const first = named(items, '待定', 'list_item', 1);
	assert.throws(() => edited(items.replace('待定', '填好了').replace('写报告', '待定'), { op: 'replace', id: first, markdown: '- 好了' }), refused('AMBIGUOUS_TARGET'));
	// Itself changed.
	assert.throws(() => edited(read.replace('待定', '填好了'), { op: 'replace', id, markdown: '好了' }), (error: unknown) => {
		refused('BLOCK_CHANGED')(error);
		assert.deepEqual((error as BlockEditError).candidates!.map(({ text }) => text), ['填好了']);
		return true;
	});
	assert.throws(() => edited(read, { op: 'delete', id: 'b1' }), refused('INVALID_ARGUMENTS'));
});

test('重复的块：整篇没变按次序认；变了，所在小节没变才能改，不能删', () => {
	const read = '## 今天\n\n- [ ] 待办\n- [ ] 待办\n\n## 明天\n\n说明\n';
	const second = named(read, '待办', 'list_item', 1);
	assert.equal(edited(read, { op: 'delete', id: second }), read.replace('- [ ] 待办\n- [ ] 待办', '- [ ] 待办'));
	const elsewhere = read.replace('说明', '改了说明');
	assert.equal(edited(elsewhere, { op: 'replace', id: second, markdown: '- [x] 待办' }), elsewhere.replace('- [ ] 待办\n- [ ] 待办', '- [ ] 待办\n- [x] 待办'));
	assert.throws(() => edited(elsewhere, { op: 'delete', id: second }), refused('AMBIGUOUS_TARGET'));
	assert.throws(() => edited(read.replace('- [ ] 待办', '- [ ] 新的\n- [ ] 待办'), { op: 'replace', id: second, markdown: '- [x] 待办' }), refused('AMBIGUOUS_TARGET'));
});

test('去掉了哪些页面块；换个地方、改标题不算去掉', () => {
	const body = '[子页](/blog/child/)\n\n[另一页](/blog/other/)\n\n见 [子页](/blog/child/)。\n';
	assert.deepEqual(editBlocks(body, [{ op: 'delete', id: named(body, '子页') }]).lostPages, ['child']);
	assert.deepEqual(editBlocks(body, [{ op: 'replace', id: named(body, '子页'), markdown: '[新名](/blog/child/)' }]).lostPages, []);
	assert.deepEqual(editBlocks(body, [{ op: 'delete', id: named(body, '子页') }, { op: 'insert', markdown: '[子页](/blog/child/)' }]).lostPages, []);
});

test('改表格一格：只有那一格变；行列用数字或文字；竖线、换行写成表格里的写法', () => {
	const table = '## 结果\r\n\r\n|  方法 | 能量  | 说明 |\r\n|---|--:|---|\r\n| HF | -76.0 |  |\r\n| `a\\|b` | $\\|x\\|$ |\r\n| HF2 | 1 | 见 [^a] |\r\n\r\n[^a]: 注\r\n';
	const set = (args: object) => setTableCell(table, args as Parameters<typeof setTableCell>[1]);
	assert.equal(set({ row: 1, column: '能量', value: '-76.4' }).body, table.replace('-76.0', '-76.4'));
	assert.deepEqual((({ row, column, before, line }) => ({ row, column, before, line }))(set({ section: '结果', row: 'HF', column: 2, value: '-76.4' })), { row: 1, column: 2, before: '-76.0', line: 5 });
	assert.equal(set({ row: 1, column: 3, value: '甲|乙\n丙' }).body, table.replace('-76.0 |  |', '-76.0 | 甲\\|乙<br>丙 |'));
	// A row with fewer cells than the table.
	assert.equal(set({ row: 2, column: '说明', value: '新' }).body, table.replace('$\\|x\\|$ |', '$\\|x\\|$ | 新 |'));
	assert.equal(set({ row: 0, column: 1, value: '名字' }).body, table.replace('  方法 ', '  名字 '));
	assert.equal(set({ row: 3, column: 3, value: '' }).body, table.replace('见 [^a]', ''));
	assert.throws(() => set({ row: 9, column: 1, value: 'x' }), refused('INVALID_ARGUMENTS', /没有行「9」/u));
	assert.throws(() => set({ row: 1, column: '没有', value: 'x' }), refused('INVALID_ARGUMENTS', /没有列/u));
	const id = named(table, '方法', 'table');
	const done = set({ table: id, row: 1, column: 1, value: 'MP2' });
	assert.equal(setTableCell(done.body, { table: done.id, row: 'MP2', column: 1, value: 'HF' }).body, table);
	const two = '| a |\n|---|\n| 1 |\n\n| b |\n|---|\n| 1 |\n';
	assert.throws(() => setTableCell(two, { row: 1, column: 1, value: 'x' }), (error: unknown) => refused('AMBIGUOUS_TARGET')(error) && (error as BlockEditError).candidates!.length === 2);
	assert.equal(setTableCell('> | a | b |\n> |---|---|\n> | 1 | 2\n', { row: 1, column: 2, value: '3' }).body, '> | a | b |\n> |---|---|\n> | 1 | 3\n');
	assert.throws(() => setTableCell('| 1 |\n|---|\n| 2 |\n| 1 |\n', { row: '1', column: 1, value: 'x' }), refused('AMBIGUOUS_TARGET'));
	assert.equal(setTableCell('| 1 |\n|---|\n| 2 |\n| 1 |\n', { row: '#1', column: '#1', value: 'x' }).body, '| 1 |\n|---|\n| x |\n| 1 |\n');
	assert.equal(cellMarkdown('$|x|$ 和 $\\|x\\|$ 和 a\\|b 和 c|d'), '$\\vert x\\vert $ 和 $\\|x\\|$ 和 a\\|b 和 c\\|d');
});

test('提示块自选的图标和底色：告诉 AI；整块换掉、改里面的块、移动时留着，换了种类就不留', () => {
	const look = '> <!-- callout: icon 🧪, color blue -->';
	const body = `> [!TIP] 标题\n${look}\n> 正文一\n>\n> 正文二\n\n末尾\n`;
	const index = indexBlocks(body);
	const [callout, last] = index.root.children!;
	const id = (node: typeof callout) => blockId(index, index.of.get(node!)!);
	assert.deepEqual([viewBlock(index, callout!).icon, viewBlock(index, callout!).color], ['🧪', 'blue']);
	const change = (edit: BlockEdit) => editBlocks(body, [edit]).body;
	assert.equal(change({ op: 'replace', id: id(callout), markdown: '> [!TIP] 新标题\n> 新正文' }), `> [!TIP] 新标题\n${look}\n> 新正文\n\n末尾\n`);
	assert.equal(change({ op: 'replace', id: id(callout), markdown: '> [!TIP]\n> <!-- callout: icon none -->\n> 新正文' }), '> [!TIP]\n> <!-- callout: icon none -->\n> 新正文\n\n末尾\n');
	assert.equal(change({ op: 'replace', id: id(callout), markdown: '> [!WARNING]\n> 新正文' }), '> [!WARNING]\n> 新正文\n\n末尾\n');
	assert.equal(change({ op: 'replace', id: id(callout!.children![0]), markdown: '改过' }), body.replace('正文一', '改过'));
	assert.equal(change({ op: 'insert', before: id(callout!.children![0]), markdown: '最前' }), body.replace('> 正文一', '> 最前\n>\n> 正文一'));
	assert.equal(change({ op: 'move', id: id(callout), after: id(last) }), `末尾\n\n> [!TIP] 标题\n${look}\n> 正文一\n>\n> 正文二\n`);
});
