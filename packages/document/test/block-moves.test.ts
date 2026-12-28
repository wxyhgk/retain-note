import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { editBlocks } from '../block-edits.ts';
import { BlockEditError, blockId, indexBlocks } from '../block-ids.ts';
import { moveBlocksToPage, withDefinitionsFor, type BlocksToMove } from '../block-moves.ts';
import { ownText, type BlockNode } from '../block-tree.ts';
import { sectionTakenOut, withPageInstead } from '../page-links.ts';

const F = '```';
const crlf = (text: string) => text.replaceAll('\n', '\r\n');
/** The id of the `nth` innermost block (of `type`) saying `text`. */
function named(body: string, text: string, type?: string, nth = 0): string {
	const index = indexBlocks(body);
	const says = (node: BlockNode) => ownText(body, node).text.includes(text);
	const found = index.entries.filter(({ node }) => says(node) && (type ? node.type === type : !(node.children ?? []).some((child) => index.of.has(child) && says(child))));
	assert.ok(found[nth], `有「${text}」这一块`);
	return blockId(index, found[nth]!);
}
const refused = (code: string, message?: RegExp) => (error: unknown) => {
	assert.ok(error instanceof BlockEditError, String(error));
	assert.equal(error.code, code, error.message);
	if (message) assert.match(error.message, message);
	return true;
};
/** Both bodies after a move, with either line end the same. */
function moved(source: string, target: string, what: BlocksToMove, place = {}, options = {}) {
	const plan = moveBlocksToPage(source, target, what, place, options);
	if (source === target.replaceAll('\r\n', '\n') || source.includes('\r\n') || what.id) return plan;
	const windows = moveBlocksToPage(crlf(source), crlf(target), what, place, options);
	assert.deepEqual([windows.source.body, windows.target.body], [crlf(plan.source.body), crlf(plan.target.body)]);
	return plan;
}

test('移到另一页：内容原样过去，另一页其余不变；换行各随各的页；连续几块、一节', () => {
	const source = '## 甲\n\n一\n\n- 二\n  - 子\n\n## 乙\n\n三\n';
	const target = '开头\n\n## 收\n\n收一\n\n## 尾\n';
	const plan = moved(source, target, { section: '甲' }, { section: '收' });
	assert.equal(plan.source.body, '## 乙\n\n三\n');
	assert.equal(plan.target.body, '开头\n\n## 收\n\n收一\n\n## 甲\n\n一\n\n- 二\n  - 子\n\n## 尾\n');
	assert.deepEqual([plan.target.ids.length, plan.target.line, plan.pages, plan.files, plan.renamed], [3, 7, [], [], []]);
	const run = moveBlocksToPage(crlf(source), target, { id: named(crlf(source), '一'), through: named(crlf(source), '二', 'list') }, { at: 'start' });
	assert.equal(run.source.body, crlf('## 甲\n\n## 乙\n\n三\n'));
	assert.equal(run.target.body, `一\n\n- 二\n  - 子\n\n${target}`);
	assert.equal(moveBlocksToPage(source, '', { id: named(source, '三') }, {}).target.body, '三\n');
	assert.equal(moveBlocksToPage('只有这一段\n', target, { id: named('只有这一段\n', '只有') }, {}).source.body, '\n');
	// An item among the items of another list; not a paragraph.
	const list = '> 1. 一\n> 2. 二\n';
	assert.equal(moveBlocksToPage(source, list, { id: named(source, '二', 'list_item') }, { after: named(list, '一', 'list_item') }).target.body, '> 1. 一\n> 2. 二\n>    - 子\n> 2. 二\n');
	assert.throws(() => moveBlocksToPage(source, list, { id: named(source, '三') }, { after: named(list, '一', 'list_item') }), refused('INVALID_ARGUMENTS', /列表项/u));
});

test('每种块移到另一页再移回来，两页都和原来一样', () => {
	const kinds = readFileSync(new URL('./block-edits.test.ts', import.meta.url), 'utf8');
	const source = /const KINDS = `([\s\S]*?\n)`;/u.exec(kinds)![1]!.replaceAll('${F}', F);
	const target = '收\n\n完\n';
	let back = 0;
	for (const body of [source, crlf(source)]) {
		const index = indexBlocks(body);
		for (const entry of index.entries) {
			const { node } = entry;
			// One that uses definitions takes them: they come back at the end (below).
			if (['footnote_def', 'link_def'].includes(node.type) || /\[\^a\]/u.test(ownText(body, node).text)) continue;
			const plan = moveBlocksToPage(body, target, { id: blockId(index, entry) }, { after: named(target, '收') });
			const own = ownText(body, node).text;
			assert.equal(plan.target.body, `收\n\n${own}\n\n完\n`);
			assert.equal(plan.source.body, editBlocks(body, [{ op: 'delete', id: blockId(index, entry) }]).body);
			const near = node.parent!.children![node.parent!.children!.indexOf(node) - 1];
			const now = indexBlocks(plan.source.body);
			const same = near ? now.entries.filter((each) => each.node.type === near.type && ownText(plan.source.body, each.node).text === ownText(body, near).text) : [];
			if (same.length !== 1) continue;
			const again = moveBlocksToPage(plan.target.body, plan.source.body, { id: plan.target.ids[0]! }, { after: blockId(now, same[0]!) });
			assert.equal(again.source.body, target);
			assert.equal(again.target.body, body, `${node.type}：${own.slice(0, 40)}`);
			back += 1;
		}
	}
	assert.ok(back > 40, String(back));
});

test('带走用到的脚注、链接定义，一层套一层的也带；源页还在用的留一份；代码里的不算', () => {
	const source = `甲[^a]和[文][r]。\n\n乙[^b]。\n\n${F}\n[^c] [别的][s]\n${F}\n\n[^a]: 注，见[书][k]\n\n[^b]: 乙注[^a]\n\n[^c]: 丙注\n\n[r]: https://r.example\n[k]: https://k.example\n[s]: https://s.example\n`;
	const plan = moveBlocksToPage(source, '收\n', { id: named(source, '甲[^a]') }, {});
	assert.equal(plan.target.body, '收\n\n甲[^a]和[文][r]。\n\n[^a]: 注，见[书][k]\n\n[r]: https://r.example\n\n[k]: https://k.example\n');
	// The note of 乙 uses `a`, and that `k`: only `r` goes.
	assert.equal(plan.source.body, source.replace('甲[^a]和[文][r]。\n\n', '').replace('[r]: https://r.example\n', ''));
	const code = moveBlocksToPage(source, '收\n', { id: named(source, '[^c] [别的]') }, {});
	assert.equal(code.target.body, `收\n\n${F}\n[^c] [别的][s]\n${F}\n`);
	assert.match(code.source.body, /\[\^c\]: 丙注[\s\S]*\[s\]: /u);
	// Both blocks that use it go, one at a time: with the second, the last of it.
	const rest = moveBlocksToPage(plan.source.body, plan.target.body, { id: named(plan.source.body, '乙[^b]') }, { after: named(plan.target.body, '甲[^a]') });
	assert.equal(rest.source.body, `${F}\n[^c] [别的][s]\n${F}\n\n[^c]: 丙注\n\n[s]: https://s.example\n`);
	assert.equal(rest.target.body, plan.target.body.replace('[文][r]。\n', '[文][r]。\n\n乙[^b]。\n') + '\n[^b]: 乙注[^a]\n');
	assert.deepEqual(rest.renamed, []);
});

test('定义写在要移的块里面：一起走；源页还在用就在末尾补一份；只有别处用的那条留下', () => {
	const quote = '用[^a]\n\n> 引[^a]\n>\n> [^a]: 注\n>\n>     注二\n';
	const plan = moveBlocksToPage(quote, '', { id: named(quote, '引', 'quote') }, {});
	assert.equal(plan.source.body, '用[^a]\n\n[^a]: 注\n\n    注二\n');
	assert.equal(plan.target.body, '> 引[^a]\n>\n> [^a]: 注\n>\n>     注二\n');
	const page = '用[^a]\n\n## 末节\n\n末[^b]\n\n[^a]: 甲注\n\n[^b]: 乙注\n\n[^c]: 没人用\n';
	const last = moved(page, '收\n', { section: '末节' }, {});
	assert.equal(last.source.body, '用[^a]\n\n[^a]: 甲注\n');
	assert.equal(last.target.body, '收\n\n## 末节\n\n末[^b]\n\n[^b]: 乙注\n\n[^c]: 没人用\n');
	// A definition itself: goes, and stays where it is used.
	const alone = moveBlocksToPage(page, '缺[^a]\n', { id: named(page, '甲注', 'footnote_def') }, {});
	assert.equal(alone.source.body, page);
	assert.equal(alone.target.body, '缺[^a]\n\n[^a]: 甲注\n');
	assert.deepEqual(alone.target.activated, [named(alone.target.body, '缺')]);
});

test('目标页有重名的：内容相同共用一条；不同就改名，各种写法的引用都跟着改；再搬一次用上改过名的那条', () => {
	const source = '甲[^a]，[文][R]、[R][]、[R]、![图][R]、[![图][i]][R]、`[^a]`。\n\n[^a]: 源注\n\n[R]: https://source.example\n\n[i]: https://same.example/i.png\n';
	const target = '收[^A]和[R]和![][i]，还写着[^a-2]。\n\n[^A]: 目标注\n\n[r]: https://target.example\n\n[I]: https://same.example/i.png\n';
	const plan = moveBlocksToPage(source, target, { id: named(source, '甲[^a]') }, {});
	assert.deepEqual(plan.renamed, [{ from: '[^a]', to: '[^a-3]' }, { from: '[R]', to: '[R-2]' }]);
	assert.equal(plan.target.body, `${target}\n甲[^a-3]，[文][R-2]、[R][R-2]、[R][R-2]、![图][R-2]、[![图][i]][R-2]、\`[^a]\`。\n\n[^a-3]: 源注\n\n[R-2]: https://source.example\n`);
	assert.equal(plan.source.body, '\n');
	const more = '再[^a]\n\n[^a]: 源注\n';
	const again = moveBlocksToPage(more, plan.target.body, { id: named(more, '再') }, {});
	assert.equal(again.target.body, `${plan.target.body}\n再[^a-3]\n`);
	// The same words, but what they link to is not the same.
	const one = '一[^n]\n\n[^n]: 见[书]\n\n[书]: https://one.example\n';
	const other = '二[^n]\n\n[^n]: 见[书]\n\n[书]: https://two.example\n';
	assert.match(moveBlocksToPage(one, other, { id: named(one, '一') }, {}).target.body, /一\[\^n-2\]\n\n\[\^n-2\]: 见\[书\]\[书-2\]\n\n\[书-2\]: https:\/\/one\.example\n$/u);
	// Only the definition, there already.
	const only = moveBlocksToPage(more, again.target.body, { id: named(more, '源注', 'footnote_def') }, {});
	assert.equal(only.target.body, again.target.body);
	assert.deepEqual(only.target.ids, [named(again.target.body, '源注', 'footnote_def')]);
});

test('目标页写着没有定义的 [1]：带来的定义改名，不让它变成链接；搬来的 [^b] 被目标页的定义认上，写进结果', () => {
	const source = '见[1]\n\n[1]: https://one.example\n';
	const plan = moveBlocksToPage(source, '数组[1]\n', { id: named(source, '见') }, {});
	assert.equal(plan.target.body, '数组[1]\n\n见[1][1-2]\n\n[1-2]: https://one.example\n');
	assert.deepEqual(plan.target.activated, []);
	const loose = '缺[^b]\n\n另\n';
	const target = '用[^b]\n\n[^b]: 有\n';
	const woke = moveBlocksToPage(loose, target, { id: named(loose, '缺'), through: named(loose, '另') }, {});
	assert.equal(woke.target.body, `${target}\n缺[^b]\n\n另\n`);
	assert.deepEqual(woke.target.activated, [named(woke.target.body, '缺')]);
});

test('列表里、提示块标题里的脚注；嵌套列表项搬进引用里的列表', () => {
	const source = '- 甲\n  - 子[^a]\n\n    续[^a]\n- 乙\n\n> [!TIP] 题[^a]\n> 文\n\n[^a]: 源注\n';
	const target = '> * 一[^a]\n>\n> [^a]: 目标注\n';
	const plan = moveBlocksToPage(source, target, { id: named(source, '子', 'list_item', 1) }, { after: named(target, '一', 'list_item') });
	assert.equal(plan.target.body, '> * 一[^a]\n> * 子[^a-2]\n>\n>   续[^a-2]\n>\n> [^a]: 目标注\n\n[^a-2]: 源注\n');
	assert.equal(plan.source.body, source.replace('  - 子[^a]\n\n    续[^a]\n', ''));
	const callout = moveBlocksToPage(source, target, { id: named(source, '文', 'callout') }, { at: 'start' });
	assert.equal(callout.target.body, `> [!TIP] 题[^a-2]\n> 文\n\n${target}\n[^a-2]: 源注\n`);
});

test('列出搬走的子页块和引用的本页文件；文件在另一页换了名字，内容里跟着改', () => {
	const source = `---\n\n[子页](/blog/child/)\n\n> [另一页][o]\n\n图 ![x](./img/a.png) 和 [文][f]，[网](https://e.example/img/no.png)，见 [子](/blog/inline/)。\n\n${F}md\n![x](./img/no.png)\n${F}\n\n[f]: ./assets/b.pdf\n\n[o]: /blog/other/\n\n---\n\n![留](./img/stay.png)\n`;
	const what = { id: named(source, '子页'), through: named(source, 'img/no.png', 'code') };
	const plan = moveBlocksToPage(source, '收\n\n[f]: ./assets/b.pdf\n', what, {});
	assert.deepEqual(plan.pages, ['child', 'other']);
	assert.deepEqual(plan.files, ['img/a.png', 'assets/b.pdf']);
	assert.doesNotMatch(plan.target.body, /f-2/u);
	const named2 = moveBlocksToPage(source, '收\n\n[f]: ./assets/b.pdf\n', what, {}, { files: { 'img/a.png': 'img/a-2.png', 'assets/b.pdf': 'assets/b-2.pdf' } });
	assert.match(named2.target.body, /!\[x\]\(\.\/img\/a-2\.png\) 和 \[文\]\[f-2\][\s\S]*!\[x\]\(\.\/img\/no\.png\)[\s\S]*\[f-2\]: \.\/assets\/b-2\.pdf/u);
	assert.equal(named2.source.body, plan.source.body);
	assert.equal(plan.source.body, '---\n\n---\n\n![留](./img/stay.png)\n');
});

test('会牵动别的块就不移：没合上的代码块；目标页末尾的代码块没合上，定义放在它前面', () => {
	const open = `甲[^a]\n\n[^a]: 注\n\n${F}js\nlet a\n`;
	assert.throws(() => moveBlocksToPage(open, '收\n\n完\n', { id: named(open, 'let a') }, { after: named('收\n\n完\n', '收') }), refused('STRUCTURE_CHANGED'));
	const target = `收\n\n${F}js\nlet b\n`;
	assert.equal(moveBlocksToPage(open, target, { id: named(open, '甲') }, { after: named(target, '收') }).target.body, `收\n\n甲[^a]\n\n[^a]: 注\n\n${F}js\nlet b\n`);
	assert.throws(() => moveBlocksToPage(open, target, { id: named(open, '甲') }, {}), refused('STRUCTURE_CHANGED'));
});

test('拆出一节带走定义，并回来不重复；并入时重名的脚注改名', () => {
	const page = '开头[^1]。\n\n## 甲\n\n一[^1][^2]，![图][i]\n\n[子页](/blog/child/)\n\n## 乙\n\n三\n\n[^1]: 注一\n\n[^2]: 注二\n\n[i]: ./img/a.png\n';
	const section = sectionTakenOut(page, '甲')!;
	assert.equal(section.text, '一[^1][^2]，![图][i]\n\n[子页](/blog/child/)\n\n[^1]: 注一\n\n[^2]: 注二\n\n[i]: ./img/a.png');
	assert.deepEqual([section.pages, section.files], [['child'], ['img/a.png']]);
	const link = '[甲](/blog/new/)';
	const without = section.without(link);
	assert.equal(without, `开头[^1]。\n\n${link}\n\n## 乙\n\n三\n\n[^1]: 注一\n`);
	assert.equal(sectionTakenOut(crlf(page), '甲')!.text, crlf(section.text));
	assert.equal(sectionTakenOut(crlf(page), '甲')!.without(link), crlf(without));
	assert.notEqual(sectionTakenOut(page.replace('注二', '改了'), '甲')!.whole, section.whole);

	const text = `## 甲\n\n${section.text}`;
	const same = withDefinitionsFor(without, text);
	assert.deepEqual(same.renamed, []);
	assert.equal(withPageInstead(without, 'new', same.markdown), `开头[^1]。\n\n${text.replace('[^1]: 注一\n\n', '')}\n\n## 乙\n\n三\n\n[^1]: 注一\n`);
	const changed = without.replace('注一', '改了');
	const fitted = withDefinitionsFor(changed, crlf(text));
	assert.deepEqual(fitted, { markdown: crlf(text.replaceAll('[^1]', '[^1-2]')), renamed: [{ from: '[^1]', to: '[^1-2]' }] });
	const plain = `说明 \`[^1]\`\n\n\n${F}\n[^1]: 不是\n${F}\n\n`;
	assert.deepEqual(withDefinitionsFor(changed, plain), { markdown: plain, renamed: [] });
});
