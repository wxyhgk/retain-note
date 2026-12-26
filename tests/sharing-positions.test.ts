import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema } from '@milkdown/prose/model';
import { positions } from '../src/retainnote/sharing/native-positions.ts';

const schema = new Schema({
	nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
	marks: { strong: {} },
});
const { nodes } = schema;
const p = (...parts: string[]) => nodes.paragraph!.create(null, parts.map((part, i) => schema.text(part, i % 2 ? [schema.mark('strong')] : [])));

test('selection boundaries skip heading markers, checkbox syntax, and both halves of emphasis', () => {
	const doc = nodes.doc!.create(null, [p('北岸'), p('带上', '相机📷', '和笔记本'), p('相机📷')]);
	const md = '## 北岸\n\n- [ ] 带上**相机📷**和笔记本\n\n相机📷\n';
	const map = positions(doc, md);
	doc.descendants((node, pos) => {
		if (!node.text) return;
		const start = map.md(pos), end = map.md(pos + node.text.length, true);
		assert.equal(md.slice(start, end), node.text);
		assert.equal(map.pm(start), pos);
		assert.equal(map.pm(end, true), pos + node.text.length);
	});
	assert.equal(map.md(1), 3);
	assert.equal(map.md(doc.content.size - 1, true), md.length - 1);
});

test('escaped punctuation and the trailing blank paragraph keep valid caret offsets', () => {
	const doc = nodes.doc!.create(null, [p('星*号'), p()]);
	const md = '星\\*号\n';
	const map = positions(doc, md);
	assert.equal(map.md(2), 2);
	assert.equal(map.md(4, true), 4);
	assert.equal(map.md(doc.content.size - 1), md.length);
	assert.equal(map.pm(md.length), doc.content.size - 1);
});
