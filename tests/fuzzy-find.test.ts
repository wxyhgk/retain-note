// Cases after ArcMD's internal/pinyin/pinyin_test.go and internal/fuzzy/fuzzy_test.go (MIT, Copyright (c) 2026 ArcMD
// contributors; see THIRD_PARTY_NOTICES.md).
import assert from 'node:assert/strict';
import test from 'node:test';

import { fuzzyFilter, fuzzyMarks, fuzzyScore, fuzzyScoreWithHint } from '../src/retainnote/common/fuzzy-find.ts';

const matches = (query: string, text: string) => fuzzyScore(query, text) !== null;

test('pinyin: whole, by initials, cut short at the end, mixed; not from the middle of a syllable', () => {
	for (const [query, text] of [
		['zhoubao', '周报'],
		['zb', '周报'],
		['zhoub', '周报'],
		['zho', '周报'],
		['zbao', '周报'],
		['zhb', '周报'],
		['zhoubaobi', '周报笔记'],
		['hf tui', 'HF 推导'],
		['lvxing', '旅行日记'],
		['luxing', '旅行日记'],
		['lx', '旅行日记'],
		['nv', '女'],
		['nu', '女'],
		['lve', '策略'],
		['lue', '策略'],
		['v2fb', 'v2 发布'],
		['arcmd', 'ArcMD'],
		['gozb', 'Go 周报'],
		['arc设置', 'ArcMD 设置'],
		['日记', '我的日记本'],
		['gongzuo zb', '工作周报'],
		['zb', '本周周报'],
	]) assert.ok(matches(query, text), `${query} → ${text}`);
	for (const [query, text] of [
		['ou', '周'],
		['ao', '报'],
		['xyz', '周报'],
		['zhoubaox', '周报'],
		['zhoubaobi', '周报'],
		['daily missing', 'Daily notes'],
	]) assert.ok(!matches(query, text), `${query} ↛ ${text}`);
	assert.equal(fuzzyScore('  ', 'anything'), 0);
});

test('polyphones: the reading a character has in its word, and its others', () => {
	for (const [query, text] of [
		['chongfu', '重复'],
		['zhongyao', '重要'],
		['yinyue', '音乐'],
		['kuaile', '快乐'],
		['hangye', '行业'],
		['xingdong', '行动'],
		['yinhang', '银行'],
		['tiaoshi', '调试'],
		['diaodu', '调度'],
		['xizang', '西藏'],
		['zhongfu', '重复'],
	]) assert.ok(matches(query, text), `${query} → ${text}`);
	// The reading it has here beats another of its readings.
	assert.ok(fuzzyScore('chongfu', '重复')! > fuzzyScore('zhongfu', '重复')!);
});

test('ranking: the short title, the characters together, word starts, the letters as typed over pinyin', () => {
	assert.ok(fuzzyScore('zhoubao', '周报')! > fuzzyScore('zhoubao', '本周的工作周报总结')!);
	assert.ok(fuzzyScore('zb', '周报')! > fuzzyScore('zb', '自动备份')!);
	assert.ok(fuzzyScore('go', 'Go 笔记')! > (fuzzyScore('go', '狗笔记') ?? -Infinity));
	assert.ok(fuzzyScore('dn', 'Daily notes')! > fuzzyScore('dn', 'Random thoughts and')!);
	assert.ok(fuzzyScore('new', 'New note')! > fuzzyScore('new', 'Renew subscription')!);
	// In the order typed, before the same words the other way round.
	assert.ok(fuzzyScore('hf tui', 'HF 推导')! > fuzzyScore('hf tui', '推导 HF')!);
	assert.ok(matches('notes daily', 'Daily notes'));
});

test('a word in the pages above: matched, after the titles that hold every word', () => {
	assert.ok(fuzzyScoreWithHint('ke zb', '周报', '课题') !== null);
	assert.ok(fuzzyScoreWithHint('gz zb', '周报', '工作 / 项目') !== null);
	assert.equal(fuzzyScoreWithHint('ke zb', '周报', '杂项'), null);
	const titleOnly = fuzzyScoreWithHint('zb', '周报', '杂项')!;
	const hintOnly = fuzzyScoreWithHint('zb', '计划', '周报')!;
	assert.ok(titleOnly > hintOnly);
	let asked = 0;
	fuzzyScoreWithHint('zb', '周报', () => `${asked++}`);
	assert.equal(asked, 0, 'the hint is not worked out when the title matches');
});

test('fuzzyFilter: best first, nothing typed keeps all in order, found by another name after the titles', () => {
	const pages = [
		{ title: '本周的工作周报总结', slug: 'long' },
		{ title: '自动备份', slug: 'backup' },
		{ title: '周报', slug: 'weekly', parent: '课题' },
		{ title: '无关', slug: 'zb-notes' },
	];
	const titles = (query: string) => fuzzyFilter(pages, query, { title: (page) => page.title, hint: (page) => page.parent ?? '', also: (page) => page.slug }).map((page) => page.slug);
	assert.deepEqual(titles('zb'), ['weekly', 'backup', 'long', 'zb-notes']);
	assert.deepEqual(titles('ke zb'), ['weekly']);
	assert.deepEqual(titles(''), ['long', 'backup', 'weekly', 'zb-notes']);
	assert.deepEqual(titles('没有'), []);
});

test('marks: the word where it is, else the characters its pinyin matched', () => {
	assert.deepEqual(fuzzyMarks('zb', '本周周报'), [[2, 4]]);
	assert.deepEqual(fuzzyMarks('hf tui', 'HF 推导'), [[0, 2], [3, 4]]);
	assert.deepEqual(fuzzyMarks('周报', '本周周报'), [[2, 4]]);
	assert.deepEqual(fuzzyMarks('xyz', '周报'), []);
});

test('thousands of titles are matched quickly', () => {
	const titles = Array.from({ length: 3000 }, (_, at) => `第 ${at} 篇：密度泛函理论的计算化学笔记 ${at % 7 ? '周报' : 'HF 推导'}`);
	fuzzyFilter(titles, 'zb', { title: (each) => each });
	const started = performance.now();
	for (const query of ['zhoubao', 'mdfh', 'hf tui', 'jisuan huaxue']) fuzzyFilter(titles, query, { title: (each) => each });
	const each = (performance.now() - started) / 4;
	// About 10 ms on a laptop at rest; this only catches it gone many times slower.
	assert.ok(each < 1500, `${each.toFixed(1)} ms a query`);
});
