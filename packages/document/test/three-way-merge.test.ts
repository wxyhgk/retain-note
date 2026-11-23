// Cases after ArcMD's internal/merge/merge_test.go (MIT, Copyright (c) 2026 ArcMD contributors), and the article's own.
import assert from 'node:assert/strict';
import test from 'node:test';

import { markdownUnits, mergeChunks, mergeMarkdown, mergeSources } from '@blog/document/three-way-merge.ts';
import { diffLines, graphemes, inlineDiff, markedSides, splitGraphemes } from '@blog/document/text-diff.ts';

const body = (...blocks: string[]) => `${blocks.join('\n\n')}\n`;
const kinds = (base: string, mine: string, theirs: string) => mergeMarkdown(base, mine, theirs).chunks.map((chunk) => chunk.kind);

test('lines: each side changed a different place → both taken; the unchanged in one stretch', () => {
	const id = (line: string) => line;
	const chunks = mergeChunks(['a', 'b', 'c', 'd', 'e'], ['a', 'B', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'E'], id);
	assert.deepEqual(
		chunks.map((chunk) => [chunk.kind, chunk.mine.join(''), chunk.theirs.join('')]),
		[
			['unchanged', 'a', 'a'],
			['mine', 'B', 'b'],
			['unchanged', 'cd', 'cd'],
			['theirs', 'e', 'E'],
		],
	);
});

test('both edit different paragraphs: merged, no conflict, one place came in', () => {
	const base = body('# 标题', '开头段落。', '中间段落。', '结尾段落。');
	const mine = body('# 标题', '开头段落，我改的。', '中间段落。', '结尾段落。');
	const theirs = body('# 标题', '开头段落。', '中间段落。', '结尾段落，AI 改的。');
	const merge = mergeMarkdown(base, mine, theirs);
	assert.equal(merge.conflicts.length, 0);
	assert.equal(merge.incoming, 1);
	assert.equal(merge.result(), body('# 标题', '开头段落，我改的。', '中间段落。', '结尾段落，AI 改的。'));
	// What came in, left out again: the author's own.
	assert.equal(merge.withoutIncoming(), mine);
});

test('both edit the same paragraph differently: a conflict with both sides; the author’s kept until chosen', () => {
	const base = body('开头段落。', '结尾段落。');
	const mine = body('开头段落，我改的。', '结尾段落。');
	const theirs = body('开头段落，AI 改的。', '结尾段落。');
	const merge = mergeMarkdown(base, mine, theirs);
	assert.deepEqual(merge.conflicts, [{ base: '开头段落。', mine: '开头段落，我改的。', theirs: '开头段落，AI 改的。' }]);
	assert.equal(merge.result(), mine);
	assert.equal(merge.result(['theirs']), theirs);
	assert.equal(merge.result(['both']), body('开头段落，我改的。', '开头段落，AI 改的。', '结尾段落。'));
});

test('both made the same change: taken once, nothing to choose, nothing came in', () => {
	const base = body('一', '二', '三');
	const both = body('一', '二，改了', '三');
	assert.deepEqual(kinds(base, both, both), ['unchanged', 'both-same', 'unchanged']);
	const merge = mergeMarkdown(base, both, both);
	assert.equal(merge.result(), both);
	assert.equal(merge.incoming, 0);
});

test('insertions and deletions at the ends', () => {
	const base = body('一', '二', '三');
	// The disk adds at the start and at the end, the author deletes in the middle.
	const merge = mergeMarkdown(base, body('一', '三'), body('零', '一', '二', '三', '四'));
	assert.equal(merge.conflicts.length, 0);
	assert.equal(merge.result(), body('零', '一', '三', '四'));
	// Both add different things at the end: where, the same place; which, to choose; both, the author's first.
	const ends = mergeMarkdown(base, body('一', '二', '三', '我的结尾'), body('一', '二', '三', 'AI 的结尾'));
	assert.equal(ends.conflicts.length, 1);
	assert.equal(ends.result(['both']), body('一', '二', '三', '我的结尾', 'AI 的结尾'));
	// The disk deletes the last block, the author edits the first.
	assert.equal(mergeMarkdown(base, body('一！', '二', '三'), body('一', '二')).result(), body('一！', '二'));
	// One deletes a block the other edited: a conflict, not a silent loss.
	assert.equal(mergeMarkdown(base, body('一', '二！', '三'), body('一', '三')).conflicts.length, 1);
});

test('without a base, what both have in common stands for it: only the differing blocks conflict', () => {
	const merge = mergeMarkdown('', body('一', '我的二', '三', '四'), body('一', 'AI 的二', '三', '四'));
	assert.deepEqual(merge.chunks.map((chunk) => chunk.kind), ['unchanged', 'conflict', 'unchanged']);
	assert.deepEqual(merge.conflicts.map((conflict) => [conflict.mine, conflict.theirs]), [['我的二', 'AI 的二']]);
	// Lines alone, too (ArcMD's case: two first versions of one file).
	const lines = mergeChunks([], ['a', 'x', 'c'], ['a', 'y', 'c'], (line) => line);
	assert.deepEqual(lines.map((chunk) => chunk.kind), ['unchanged', 'conflict', 'unchanged']);
});

test('CJK text: blocks compared whole; a change of one character in one, another in another, both kept', () => {
	const base = body('计算化学手记：密度泛函理论。', '基组的选择很重要。', '🧪 实验对照。');
	const mine = body('计算化学手记：密度泛函理论（DFT）。', '基组的选择很重要。', '🧪 实验对照。');
	const theirs = body('计算化学手记：密度泛函理论。', '基组的选择非常重要。', '🧪 实验对照。');
	const merge = mergeMarkdown(base, mine, theirs);
	assert.equal(merge.result(), body('计算化学手记：密度泛函理论（DFT）。', '基组的选择非常重要。', '🧪 实验对照。'));
});

test('a fenced code block and a display formula are each one unit: changed on both sides, one conflict, never interleaved', () => {
	const code = (lines: string[]) => ['```python', ...lines, '```'].join('\n');
	const math = (inside: string) => ['$$', inside, '$$'].join('\n');
	const base = body('前言', code(['a = 1', 'b = 2', 'c = 3']), math('E = mc^2'), '后记');
	const mine = body('前言', code(['a = 10', 'b = 2', 'c = 3']), math('E = mc^2'), '后记');
	const theirs = body('前言', code(['a = 1', 'b = 2', 'c = 30']), math('E = m c^{2}'), '后记');
	const merge = mergeMarkdown(base, mine, theirs);
	// Different lines of one code block: not merged line by line, one conflict of the whole block.
	assert.equal(merge.conflicts.length, 1);
	assert.equal(merge.conflicts[0]!.mine, code(['a = 10', 'b = 2', 'c = 3']));
	assert.equal(merge.conflicts[0]!.theirs, code(['a = 1', 'b = 2', 'c = 30']));
	// The formula only the disk changed: taken whole.
	assert.equal(merge.result(['theirs']), theirs);
	assert.equal(merge.result(), body('前言', code(['a = 10', 'b = 2', 'c = 3']), math('E = m c^{2}'), '后记'));
	// A fence the disk adds round a paragraph does not swallow what follows.
	const fenced = mergeMarkdown(body('一', '二', '三'), body('一', '二', '三！'), body('一', '```\n二\n```', '三'));
	assert.equal(fenced.result(), body('一', '```\n二\n```', '三！'));
});

test('a table is one unit; a list is merged item by item, still a list', () => {
	const table = (cell: string) => `| 方法 | 能量 |\n| --- | --- |\n| HF | ${cell} |`;
	assert.equal(mergeMarkdown(body(table('1'), '尾'), body(table('2'), '尾'), body(table('3'), '尾')).conflicts.length, 1);
	const list = (...items: string[]) => items.map((item) => `- ${item}`).join('\n');
	const merge = mergeMarkdown(body('前', list('一', '二', '三'), '后'), body('前', list('一！', '二', '三'), '后'), body('前', list('一', '二', '三', '四'), '后'));
	assert.equal(merge.conflicts.length, 0);
	assert.equal(merge.result(), body('前', list('一！', '二', '三', '四'), '后'));
	assert.deepEqual(
		markdownUnits(body('前', list('一', '二'))).map((unit) => unit.key),
		['前', '- 一', '- 二'],
	);
});

test('the units joined are the body as written, blank lines and all', () => {
	const text = '\n# 标题\n\n\n段落一\n第二行\n\n- 甲\n- 乙\n\n  乙的续行\n\n```js\nx\n\ny\n```\n';
	assert.equal(markdownUnits(text).map((unit) => unit.text).join(''), text);
	assert.equal(mergeMarkdown(text, text, text).result(), text);
});

test('whole articles: the side that changed the properties gives them; both, the disk’s', () => {
	const article = (title: string, words: string) => `---\ntitle: '${title}'\n---\n\n${words}\n`;
	const base = article('旧', '正文。');
	const merged = mergeSources(base, article('旧', '正文，我的。'), article('新', '正文。'));
	assert.equal(merged.properties, 'theirs');
	assert.equal(merged.source(), article('新', '正文，我的。'));
	const both = mergeSources(base, article('我的', '正文。'), article('AI 的', '正文。'));
	assert.equal(both.properties, 'theirs-over-mine');
	assert.equal(both.source(), article('AI 的', '正文。'));
	assert.equal(mergeSources(base, article('我的', '正文。'), base).source(), article('我的', '正文。'));
});

test('characters as seen: Chinese, emoji with skin tones and ZWJ, flags, Hangul jamo', () => {
	const text = '化学👩🏽‍🔬🇨🇳한글가é';
	const expected = ['化', '学', '👩🏽‍🔬', '🇨🇳', '한', '글', '가', 'é'];
	assert.deepEqual(graphemes(text), expected);
	// ArcMD's own splitting, where Intl.Segmenter is missing, agrees.
	assert.deepEqual(splitGraphemes(text), expected);
});

test('inline differences mark whole characters, not halves of an emoji', () => {
	const pair = inlineDiff('密度泛函👍理论', '密度泛函👎理论');
	assert.deepEqual(pair, {
		a: [{ text: '密度泛函', changed: false }, { text: '👍', changed: true }, { text: '理论', changed: false }],
		b: [{ text: '密度泛函', changed: false }, { text: '👎', changed: true }, { text: '理论', changed: false }],
	});
	assert.deepEqual(inlineDiff('基组的选择很重要。', '基组的选择非常重要。')!.b, [
		{ text: '基组的选择', changed: false },
		{ text: '非常', changed: true },
		{ text: '重要。', changed: false },
	]);
	// A character the same by chance between changes is marked with them, not left as a speck.
	assert.deepEqual(inlineDiff('结尾段落。我的改动', '结尾段落，终端改的👍。'), {
		a: [{ text: '结尾段落', changed: false }, { text: '。我的改动', changed: true }],
		b: [{ text: '结尾段落', changed: false }, { text: '，终端改的👍。', changed: true }],
	});
	// Too unlike to mark within: null, and markedSides marks them whole.
	assert.equal(inlineDiff('完全不同', 'nothing alike'), null);
	assert.deepEqual(markedSides('完全不同', 'nothing alike'), { a: [{ text: '完全不同', changed: true }], b: [{ text: 'nothing alike', changed: true }] });
});

test('lines differ: the same lines kept, a changed line paired and marked within', () => {
	const lines = diffLines(['一', '二', '三'], ['一', '二！', '三', '四']);
	assert.deepEqual(
		lines.map((line) => [line.op, line.text]),
		[
			['same', '一'],
			['removed', '二'],
			['added', '二！'],
			['same', '三'],
			['added', '四'],
		],
	);
	assert.deepEqual(lines[2]!.spans, [{ text: '二', changed: false }, { text: '！', changed: true }]);
	// Long blocks unlike as a whole: line by line, the lines they share left unmarked.
	const sides = markedSides('第一行相同\n这一行是我的写法，很长很长很长', '第一行相同\n完全换掉了的另外一句');
	assert.deepEqual(sides.a[0], { text: '第一行相同\n', changed: false });
});

test('whatever the edits: each side is its chunks in order; one side unchanged, the merge is the other', () => {
	let seed = 7;
	const random = (n: number) => {
		seed = (seed * 1103515245 + 12345) % 2 ** 31;
		return seed % n;
	};
	const words = ['甲', '乙', '丙', '丁', '戊', '- 项', '```\n代码\n```', '$$\nx\n$$', '| a |\n| - |\n| 1 |'];
	const edit = (blocks: string[]) => {
		const out = [...blocks];
		for (let k = random(3); k >= 0; k -= 1) {
			const at = random(out.length + 1);
			const what = random(3);
			if (what === 0) out.splice(at, 0, words[random(words.length)]!);
			else if (what === 1 && out.length) out.splice(Math.min(at, out.length - 1), 1);
			else if (out.length) out[Math.min(at, out.length - 1)] += '改';
		}
		return out;
	};
	for (let round = 0; round < 300; round += 1) {
		const base = Array.from({ length: 1 + random(6) }, () => words[random(words.length)]!);
		const [b, m, t] = [base, edit(base), edit(base)].map((blocks) => (blocks.length ? body(...blocks) : ''));
		const merge = mergeMarkdown(b!, m!, t!);
		const units = (side: 'mine' | 'theirs') => merge.chunks.flatMap((chunk) => chunk[side].map((unit) => unit.key));
		assert.deepEqual(units('mine'), markdownUnits(m!).map((unit) => unit.key));
		assert.deepEqual(units('theirs'), markdownUnits(t!).map((unit) => unit.key));
		const keys = (text: string) => markdownUnits(text).map((unit) => unit.key);
		assert.deepEqual(keys(mergeMarkdown(b!, b!, t!).result()), keys(t!));
		assert.deepEqual(keys(mergeMarkdown(b!, m!, b!).result()), keys(m!));
		// Nothing that came in, the author's choices everywhere: the author's own.
		assert.deepEqual(keys(merge.withoutIncoming()), keys(m!));
	}
});
