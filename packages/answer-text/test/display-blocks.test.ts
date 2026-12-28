import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { articleParser } from '@blog/markdown/syntax.mjs';
import { displayBlockReader, displayBlocks } from '../display-blocks.ts';

/** An answer read as its words come in (displayBlockReader): at every character, the blocks displayBlocks makes of them. */

const PIECES = [
	'# 标题\n\n', '标题\n===\n\n', '正文一行。\n', '一段话，`a | b` 和 $x_1$。\n\n', '\n', '---\n', '- 一\n- 二\n', '- 松的\n\n- 列表\n\n  第二段\n\n', '1. 甲\n1. 乙\n   - 里面\n', '3) 三\n\n',
	'> 引用\n接着\n\n', '> ```js\n> x\n\n', '```js\nconst a = b[1]: c;\n\n\nx\n```\n', '- ```py\n\n', '~~~\n```\n~~~\n\n', '````md\n```\n\n文\n````\n\n', '```\n没关上\n\n',
	'| a | $x|y$ |\n|---|---|\n| 1 | \\(p|q\\) |\n\n', 'a | b\n--|--\n1 | 2\n', '$$\nE = mc^2\n\n$$\n\n', '\\[\nx\n\\]\n', '[d]: https://example.com\n\n', '见 [文档][d] 和 [^1]。\n\n', '[^1]: 脚注\n\n    接着\n\n',
	'**粗的开头** 说\n\n', '`码` 开头\n\n', '$x$ 开头\n\n', '（括号）\n\n', '**没关\n\n', '~~~js\n\n1\n~~~\n\n',
	'<div>\n\n内\n\n</div>\n\n', '<!-- 注\n\n释 -->\n\n', '    缩进的代码\n\n', '  两格\n\n', '\t制表\n\n', '尾巴\r\n\r\n下一段\r\n\r\n', '2. 不从一开始\n\n', '* * *\n\n', '**粗\n\n', '![图](a.png)\n\n', '<!-- toggle -->\n## 折叠\n\n', '甲\u00a0\n \n乙\n\n',
];

/** The same numbers each run. */
function random(seed: number) {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

describe('displayBlockReader', () => {
	test('the blocks of any answer, cut anywhere as it comes', () => {
		const next = random(Number(process.env.SEED ?? 7));
		for (let round = 0; round < Number(process.env.ROUNDS ?? 260); round += 1) {
			const answer = Array.from({ length: 3 + Math.floor(next() * 9) }, () => PIECES[Math.floor(next() * PIECES.length)]).join('');
			const items = round % 4 !== 0;
			const read = displayBlockReader(items);
			for (let end = 0; end <= answer.length; end += 1 + Math.floor(next() * 9)) {
				const words = answer.slice(0, end);
				// Closed at its end, as Streamdown gives it: words the next ones do not go on from.
				const given = next() < 0.2 ? `${words}**` : words;
				assert.deepEqual(read(given), displayBlocks(given, items), JSON.stringify(given));
			}
			assert.deepEqual(read(answer), displayBlocks(answer, items), JSON.stringify(answer));
		}
	});

	test('another text given: read anew; a definition coming last reaches the first block', () => {
		const read = displayBlockReader(true);
		const first = '见 [文档][d]。\n\n二\n\n三\n\n四\n\n';
		read(first);
		assert.equal(read(`${first}[d]: https://example.com\n`)[0]!.content, '见 [文档][d]。\n\n[d]: https://example.com');
		assert.deepEqual(read('别的\n\n字\n'), displayBlocks('别的\n\n字\n', true));
	});

	test('a long answer: its end alone read at each word, the blocks before it the same objects', (t) => {
		const part = '## 一节\n\n能量 $E$ 是 **负的**。\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\nprint(1)\n```\n\n';
		const parse = t.mock.method(articleParser, 'parse', articleParser.parse.bind(articleParser));
		const read = displayBlockReader(true);
		const long = part.repeat(200);
		read(long);
		const before = read(`${long}又`);
		parse.mock.resetCalls();
		const after = read(`${long}又一个字`);
		assert.equal(parse.mock.callCount(), 1);
		assert.ok(String(parse.mock.calls[0]!.arguments[0]).length < 2 * part.length);
		assert.ok(after.slice(0, -4).every((block, at) => block === before[at]));
	});
});
