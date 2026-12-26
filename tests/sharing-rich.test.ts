import assert from 'node:assert/strict';
import test from 'node:test';
import { project, richDoc } from '../src/retainnote/sharing/rich-document.ts';

test('shared Markdown round trips verbatim, including untrusted elements and unsupported blocks', () => {
	for (const body of [
		'', '纯文字\n\n', '## 标题\n\n- [x] 任务\n> 引文\n1. 步骤',
		'**强调**、_斜体_、[链接](https://example.org)\n😀夜晚',
		'\x60\x60\x60database\n# keep\n\x60\x60\x60\n\n<div data-v="x">unsafe</div>\n',
		'![](file:///private) <script>alert(1)</script>\n\n|列|值|\n|---|---|\n|1|2|\n',
		'#### 四级\n~~~~\n*not a mark*\n> literal\n~~~~\n',
		'***nested***  \n\n\\*not*\n\n\t\t> indented\n',
	]) {
		const doc = richDoc(body);
		assert.equal(project(doc).source, body);
		assert.ok(!JSON.stringify(doc.toJSON()).includes('"type":"image"'));
	}
});

test('shared selection offsets address the original text inside headings, strong text and tasks', () => {
	const original = '## 先行\n\n测试 **清晨🌤️**。\n\n- [ ] 明天';
	const doc = richDoc(original);
	const map = project(doc);
	assert.equal(doc.firstChild?.attrs.prefix, '## ');
	assert.equal(doc.lastChild?.attrs.prefix, '- [ ] ');
	for (const phrase of ['先行', '清晨🌤️', '明天']) {
		const start = original.indexOf(phrase);
		const a = map.pm(start), b = map.pm(start + phrase.length, true);
		assert.equal(doc.textBetween(a, b), phrase);
		assert.equal(map.md(a), start);
		assert.equal(map.md(b, true), start + phrase.length);
	}
});
