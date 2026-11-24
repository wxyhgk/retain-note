import assert from 'node:assert/strict';
import test from 'node:test';

import { articleGlance, headingAnchors } from '../articles/heading-anchors.mjs';

const source = [
	'---',
	'title: 标题链接',
	'---',
	'',
	'开头这一段讲 $E = mc^2$ 和 **粗体**。',
	'',
	'## 公式与化学方程',
	'',
	'这一节的字。',
	'',
	'```python',
	'## 代码里的不算',
	'```',
	'',
	'### 从 SMILES 生成',
	'',
	'- 第一项',
	'- 第二项',
	'',
	'## 方法',
	'',
	'> ## 引用里的方法',
	'',
	'## 方法',
	'',
	'最后一节。',
].join('\n');

test('headings with the ids the blog gives them, in order, frontmatter and code left out', () => {
	assert.deepEqual(headingAnchors(source), [
		{ level: 2, text: '公式与化学方程', id: '公式与化学方程', top: true },
		{ level: 3, text: '从 SMILES 生成', id: '从-smiles-生成', top: true },
		{ level: 2, text: '方法', id: '方法', top: true },
		{ level: 2, text: '引用里的方法', id: '引用里的方法', top: false },
		{ level: 2, text: '方法', id: '方法-1', top: true },
	]);
});

test('a glance: the first words, or a heading’s section up to the next heading as high', () => {
	assert.deepEqual(articleGlance(source), { heading: null, words: ['开头这一段讲 ', { math: 'E = mc^2' }, ' 和 粗体。 这一节的字。 第一项 第二项 引用里的方法 最后一节。'] });
	const section = articleGlance(source, '公式与化学方程');
	assert.equal(section.heading?.text, '公式与化学方程');
	// Its own words and its sub-heading's, not the next 「方法」's.
	assert.deepEqual(section.words, ['这一节的字。 第一项 第二项']);
	assert.deepEqual(articleGlance(source, '方法-1').words, ['最后一节。']);
	// No such heading: the first words.
	assert.equal(articleGlance(source, 'nope').heading, null);
	// Cut to the length, with …
	const short = articleGlance(source, '', 4).words;
	assert.deepEqual(short, ['开头这一…']);
});
