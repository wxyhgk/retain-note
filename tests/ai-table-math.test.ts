import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { displayBlocks } from '@blog/answer-text/display-blocks.ts';
import { maskTableMathPipes, restoreTableMathPipes } from '@blog/answer-text/table-math.ts';
import { renderAnswerHtml } from '../src/retainnote/server/ai/answer-html.mjs';
import { filterPrompts, markedParts, matchesWords, queryWords } from '../src/retainnote/ai/panel/answer-filter.ts';

const parser = unified().use(remarkParse).use(articleSyntax).use(restoreTableMathPipes).freeze();
const source = [
	'| 名称 | $P(A|B)$ | 说明 |',
	'|---|---|---|',
	'| A | $|x|$ | 绝对值 |',
	'| B | $P(A|B)$ | 条件概率 |',
	'| $3 | $5 | $3x$ |',
	'| C | $\\|x\\|$ | \\| |',
].join('\n');

test('streamed math stays in its cell, leaves original offsets and TeX and reaches server HTML', async () => {
	for (let end = 1; end <= source.length; end++) {
		const prefix = source.slice(0, end);
		if (!prefix.endsWith('|') || !prefix.includes('|---|---|---|')) continue;
		const [block] = displayBlocks(prefix, true);
		assert.equal(block!.source, prefix);
		assert.equal(block!.kind, 'table');
		const table = (parser.runSync(parser.parse(block!.content)) as any).children[0];
		assert.doesNotMatch(JSON.stringify(table), /\ufdd0/u);
		for (const row of table.children) assert.ok(row.children.length <= 3 || !prefix.endsWith(' |'));
	}
	const block = displayBlocks(source, true)[0]!;
	const rows = (parser.runSync(parser.parse(block.content)) as any).children[0].children;
	assert.deepEqual(rows.map((row: any) => row.children.length), [3, 3, 3, 3, 3]);
	assert.deepEqual(rows.map((row: any) => row.children[1].children[0].value), ['P(A|B)', '|x|', 'P(A|B)', '$5', '\\|x\\|']);
	const html = await renderAnswerHtml(source);
	assert.equal(html.match(/<td\b/gu)?.length, 12);
	assert.match(html, /data-tex="P\(A\|B\)"/u);
	assert.doesNotMatch(html, /\ufdd0/u);
});

test('table masking ignores fences and adjacent currency, preserves CRLF, handles quotes and double dollars', () => {
	const fence = '~~~md\n' + source + '\n~~~';
	assert.equal(maskTableMathPipes(fence), fence);
	const money = 'A|B\n--|--\n$3|$5\n$3|$x$\n$2 | 6$';
	assert.equal(maskTableMathPipes(money), money);
	const quote = '> A|B\r\n> --|--\r\n> $$a|b$$|\\(x|y\\)';
	assert.equal(maskTableMathPipes(quote), '> A|B\r\n> --|--\r\n> $$a\ufdd0b$$|\\(x\ufdd0y\\)');
});

test('all terms match one prompt (or one row), even after prepending earlier turns', () => {
	const words = queryWords(' 配体  核磁 ');
	const marks = [{ text: '配体', index: 11 }, { text: '核磁', index: 17 }, { text: '配体\n' + 'a'.repeat(200) + '核磁', index: 20 }];
	const found = filterPrompts(marks, words);
	assert.deepEqual(found.map(item => [item.index, item.mark.index]), [[2, 20]]);
	assert.match(found[0]!.snippet, /核磁/u);
	assert.deepEqual(filterPrompts([{ text: '上一轮', index: 4 }, ...marks], words).map(item => item.index), [3]);
	assert.equal(filterPrompts(marks, []).length, 3);
	assert.equal(matchesWords('甲 核磁', words), false);
	assert.equal(matchesWords('乙 核磁 x 配体', words), true);
	assert.deepEqual(markedParts('A核磁', queryWords('a 核磁')), [{ text: 'A核磁', hit: true }]);
});
