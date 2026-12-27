import assert from 'node:assert/strict';
import test from 'node:test';

import { hasPageLink, pageLinkLine, sectionTakenOut, withBlockAtEnd, withLinkAt, withoutPageLink, withPageInstead } from '../page-links.ts';

const F = '```';
const link = '[子页](/blog/child/)';
const crlf = (text: string) => text.replaceAll('\n', '\r\n');

test('代码块里的示例不是链接：放进去、去掉、换成正文都不碰它', () => {
	const example = `说明。\n\n${F}md\n第一行\n\n${link}\n\n${F}\n\n后面。\n`;
	assert.equal(hasPageLink(example, 'child'), false);
	assert.equal(withoutPageLink(example, 'child'), example);
	assert.equal(withLinkAt(example, link, '第一行'), example.replace('\n\n后面', `\n\n${link}\n\n后面`));
	const both = `${example}\n${link}\n`;
	assert.equal(withoutPageLink(both, 'child'), example);
	assert.equal(withPageInstead(both, 'child', '## 子页\n\n正文'), `${example}\n## 子页\n\n正文\n`);
	assert.equal(withPageInstead(example, 'child', '## 子页\n\n正文'), `${example}\n## 子页\n\n正文\n`);
});

test('代码块没合上：放在它前面，不写进代码里', () => {
	const open = `一\n\n${F}js\nlet a\n`;
	assert.equal(withBlockAtEnd(open, link), `一\n\n${link}\n\n${F}js\nlet a\n`);
	assert.equal(withPageInstead(open, 'child', '## 子页'), `一\n\n## 子页\n\n${F}js\nlet a\n`);
});

test('Windows 换行的页面：写进去的也是 Windows 换行，只去掉自己那一行', () => {
	const page = crlf('一\n\n二\n');
	assert.equal(withLinkAt(page, link, '一'), crlf(`一\n\n${link}\n\n二\n`));
	assert.equal(withoutPageLink(withLinkAt(page, link, '一'), 'child'), page);
	assert.equal(withPageInstead(withLinkAt(page, link, '一'), 'child', '## 子页\n\n正文'), crlf('一\n\n## 子页\n\n正文\n\n二\n'));
	assert.equal(withBlockAtEnd('一', link), `一\n\n${link}\n`);
});

test('标题里有括号；挨着写的几行链接；写全的网址', () => {
	const line = pageLinkLine('child', 'a [b] \\ c');
	assert.equal(line, '[a \\[b\\] \\\\ c](/blog/child/)');
	assert.ok(hasPageLink(`前\n\n${line}\n`, 'child'));
	const lines = `[甲](/blog/a/)\n[子页](https://example.com/blog/child/)\n[乙](/blog/b/)\n`;
	assert.equal(withoutPageLink(lines, 'child'), '[甲](/blog/a/)\n[乙](/blog/b/)\n');
	assert.equal(withPageInstead(lines, 'child', '## 子页'), '[甲](/blog/a/)\n\n## 子页\n\n[乙](/blog/b/)\n');
	assert.equal(withoutPageLink(`见 ${link}。\n`, 'child'), `见 ${link}。\n`);
});

test('拆出一节：只换那一节；别处还在用的脚注留下；代码里的 # 和折叠块里的标题不算', () => {
	const body = `开头[^1]。\n\n## 甲\n\n一\n\n${F}\n## 乙\n${F}\n\n### 甲下\n\n二\n\n## 乙\n\n三[^1]\n\n[^1]: 注\n`;
	const first = sectionTakenOut(body, '甲')!;
	assert.equal(first.text, `一\n\n${F}\n## 乙\n${F}\n\n### 甲下\n\n二`);
	assert.equal(first.without(link), `开头[^1]。\n\n${link}\n\n## 乙\n\n三[^1]\n\n[^1]: 注\n`);
	assert.equal(sectionTakenOut(crlf(body), '甲')!.without(link), crlf(first.without(link)));
	assert.equal(sectionTakenOut(body, '乙')!.without(link), body.replace('## 乙\n\n三[^1]\n\n', `${link}\n\n`));
	assert.equal(sectionTakenOut('<details>\n<summary>x</summary>\n\n## 甲\n\n一\n\n</details>\n', '甲'), null);
});
