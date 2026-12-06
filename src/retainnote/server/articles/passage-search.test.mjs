// Cases after ArcMD's internal/spacefs search tests (MIT, Copyright (c) 2026 ArcMD contributors; see THIRD_PARTY_NOTICES.md).
import assert from 'node:assert/strict';
import test from 'node:test';

import { searchPassages, searchTokens } from './passage-search.mjs';

test('the words of a question: Latin words, Chinese runs whole and in pairs, question words and particles left out', () => {
	assert.deepEqual(searchTokens('怎么确认过渡态'), ['确认过渡态', '确认', '认过', '过渡', '渡态']);
	assert.deepEqual(searchTokens('B3LYP 的基组'), ['b3lyp', '基组']);
	assert.deepEqual(searchTokens('**HF** 推导'), ['hf', '推导']);
});

test('passages: the block that answers best, under its heading, with its lines; at most three of one page while others match', () => {
	const pages = [
		{ slug: 'ts', title: '过渡态', body: '\n\n## 验证\n\n确认过渡态：只有一个虚频。\n\n## 别的\n\n基组的选择。\n\n```sh\n# 过渡态的脚本\n```' },
		{ slug: 'misc', title: '杂记', body: '虚频是负的频率。\n\n过渡态另说。' },
		{ slug: 'many', title: '很多', body: Array.from({ length: 6 }, (_, at) => `第 ${at} 段：过渡态。`).join('\n\n') },
	];
	const found = searchPassages(pages, '怎么确认过渡态');
	assert.deepEqual({ ...found[0], score: undefined }, { slug: 'ts', title: '过渡态', heading: '验证', from: 5, to: 5, text: '确认过渡态：只有一个虚频。', score: undefined });
	assert.equal(found.filter((passage) => passage.slug === 'many').length, 3);
	// Both words in one block first; then those with one of them.
	const both = searchPassages(pages, '虚频 过渡态');
	assert.deepEqual([both[0].slug, both[0].text], ['ts', '确认过渡态：只有一个虚频。']);
	assert.ok(both.some((passage) => passage.slug === 'misc'));
	assert.equal(searchPassages(pages, '过渡态', { limit: 2 }).length, 2);
	assert.deepEqual(searchPassages(pages, '没有的东西'), []);
	// A fence of code is one block.
	assert.ok(searchPassages(pages, '脚本').some((passage) => passage.text === '```sh\n# 过渡态的脚本\n```'));
});

test('a short Chinese phrase discounts fragment matches and still finds its words in another order', () => {
	const sand = { slug: 'sand', title: '第四章', body: '一次性快速把一半细沙移开。' };
	const links = { slug: 'links', title: '反向链接', body: '如何一次性找全所有引用。' };
	assert.deepEqual(searchPassages([sand], '一次性找全'), []);
	assert.deepEqual(searchPassages([sand, links], '一次性找全').map(({ slug }) => slug), ['links']);

	const term = { slug: 'analysis', title: '统计', body: '分析这些频率的峰值。' };
	assert.equal(searchPassages([term], '频率分析')[0]?.slug, 'analysis');
});
