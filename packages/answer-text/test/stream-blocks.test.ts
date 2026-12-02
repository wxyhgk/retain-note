import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { splitStream, streamSplitter, type SplitOptions, type StreamBlock } from '../stream-blocks.ts';

/**
 * An answer's words cut as they stream in (stream-blocks.ts): what may be let out, what is still being written. Above
 * all, stable: the words with more after them cut into the same blocks first.
 */

const brief = (blocks: StreamBlock[]) => blocks.map((block) => [block.kind, block.text]);
const cut = (text: string, options?: SplitOptions) => {
	const split = splitStream(text, options);
	// Nothing lost, nothing added: the blocks and what is pending are the words given.
	assert.equal(split.complete.map((block) => block.text).join('') + split.pending, text);
	let at = 0;
	for (const block of split.complete) {
		assert.equal(block.start, at);
		assert.equal(block.end, at + block.text.length);
		at = block.end;
	}
	return split;
};

const ANSWERS = [
	'好的！下面是三种做法：\n\n1. 先装依赖。\n2. 再跑测试，**全部通过**。\n   接着看日志。\n\n希望对你有帮助！\n',
	'## 结果\n\n| 方法 | 能量 / kcal·mol⁻¹ |\n|---|---|\n| B3LYP | -12.3 |\n| ωB97X-D | -11.8 |\n\n能量差 $\\Delta E$ 很小。\n',
	'代码：\n\n```python\nimport numpy as np\nx = np.zeros(3)\nprint(x)\n```\n\n公式：\n\n$$\nE = mc^2\n$$\n\n行内的 $$x$$ 不算。\n',
	'````markdown\n写法：\n```js\nconst a = 1;\n```\n~~~\n不是结尾\n~~~\n$$\n也不是公式\n````\n然后\n',
	'> [!TIP] 提示\n> 引用里的代码：\n> ```sh\n> npm test\n> ```\n\n\\[\n\\int_0^1 x\\,dx = \\tfrac12\n\\]\n结束。',
	'Windows 的换行\r\n第二行\r\n\r\n```\r\ncode\r\n```\r\n尾巴',
	'```js\n1\n2\n3\n4\n5\n6\n7\n8\n```\n后面\n',
	'从没关上的代码：\n```ts\nconst a = 1;\nconst b = 2;\n',
	'标题\n===\n正文\n---\n\n---\n* * *\n- 一\n- 二\n',
];

describe('what may be let out', () => {
	test('a line once it ends; the line not ended is pending', () => {
		const split = cut('第一段说完了。\n第二段还没');
		assert.deepEqual(brief(split.complete), [['paragraph', '第一段说完了。\n']]);
		assert.equal(split.pending, '第二段还没');
		assert.equal(split.open, undefined);
	});

	test('Chinese without spaces or stops is one line till its newline', () => {
		assert.deepEqual(brief(cut('这是一个很长的中文段落没有任何标点也没有空格').complete), []);
		assert.deepEqual(brief(cut('这是一个很长的中文段落。\n\n').complete), [
			['paragraph', '这是一个很长的中文段落。\n'],
			['blank', '\n'],
		]);
	});

	test("a list's items, each line; an item's lines after its first", () => {
		const split = cut('- 一\n- 二\n  接着二\n1. 甲\n2) 乙\n\n    缩进的接着\n不缩进也接着\n\n段落\n');
		assert.deepEqual(
			split.complete.map((block) => block.kind),
			['list-item', 'list-item', 'list-item', 'list-item', 'list-item', 'blank', 'list-item', 'list-item', 'blank', 'paragraph'],
		);
	});

	test("a table's rows whole, each once it ends", () => {
		const split = cut('| a | b |\n|---|:-:|\n| 1 | 2 |\n| 3 | 4');
		assert.deepEqual(brief(split.complete), [
			['table-row', '| a | b |\n'],
			['table-row', '|---|:-:|\n'],
			['table-row', '| 1 | 2 |\n'],
		]);
		assert.equal(split.pending, '| 3 | 4');
		// Without the pipes at its ends: its rows after the line under its head.
		assert.deepEqual(
			cut('a | b\n--- | ---\n1 | 2\n').complete.map((block) => block.kind),
			['paragraph', 'table-row', 'table-row'],
		);
	});

	test('headings, rules, the line under a heading, quotes', () => {
		assert.deepEqual(
			cut('# 一\n标题\n===\n正文\n---\n\n---\n* * *\n> 引\n接着引\n\n#不是标题\n').complete.map((block) => block.kind),
			['heading', 'paragraph', 'heading', 'paragraph', 'heading', 'blank', 'rule', 'rule', 'quote', 'quote', 'blank', 'paragraph'],
		);
	});
});

describe('code blocks', () => {
	test('held till closed, then let out whole, with its language', () => {
		const open = cut('看：\n```Python\nprint(1)\n');
		assert.deepEqual(brief(open.complete), [['paragraph', '看：\n']]);
		assert.equal(open.pending, '```Python\nprint(1)\n');
		assert.equal(open.open, 'code');
		const closing = cut('看：\n```Python\nprint(1)\n```');
		assert.equal(closing.pending, '```Python\nprint(1)\n```', 'its closing fence not ended yet: it may go on (```` ```x ````)');
		const closed = cut('看：\n```Python\nprint(1)\n```\n');
		assert.deepEqual(closed.complete.at(-1), { kind: 'code', text: '```Python\nprint(1)\n```\n', start: 3, end: 3 + 23, language: 'python' });
		assert.equal(closed.open, undefined);
	});

	test('a longer fence holds shorter ones, and ~~~ within ``` (and the other way) is code', () => {
		const split = cut('````md\n```js\nx\n```\n~~~\n````\n~~~\n```\n~~~\nafter\n');
		assert.deepEqual(brief(split.complete), [
			['code', '````md\n```js\nx\n```\n~~~\n````\n'],
			['code', '~~~\n```\n~~~\n'],
			['paragraph', 'after\n'],
		]);
		// A closing fence must be as long as the opening one, of the same mark, nothing after it.
		assert.equal(cut('````\n```\n````x\n``` \n').open, 'code');
	});

	test('`$$` in code is code; code in a formula is the formula', () => {
		assert.deepEqual(brief(cut('```tex\n$$\nx\n$$\n```\n').complete), [['code', '```tex\n$$\nx\n$$\n```\n']]);
		assert.deepEqual(brief(cut('$$\n```\n$$\n').complete), [['math', '$$\n```\n$$\n']]);
	});

	test('``` in a line (code in it) opens nothing', () => {
		assert.deepEqual(brief(cut('```a``` 和 b\n').complete), [['paragraph', '```a``` 和 b\n']]);
	});

	test('in a quote, in a list item', () => {
		assert.deepEqual(brief(cut('> ```sh\n> npm test\n> ```\n').complete), [['code', '> ```sh\n> npm test\n> ```\n']]);
		assert.deepEqual(brief(cut('- 跑：\n  ```sh\n  npm test\n  ```\n').complete), [
			['list-item', '- 跑：\n'],
			['code', '  ```sh\n  npm test\n  ```\n'],
		]);
	});

	test('a long one let out a line at a time once it is long', () => {
		const text = '```js\n1\n2\n3\n4\n5\n```\n';
		const short = cut('```js\n1\n2\n', { codeLines: 2 });
		assert.deepEqual(short.complete, [], 'not long yet');
		const split = cut(text, { codeLines: 2 });
		assert.deepEqual(
			split.complete.map((block) => [block.text, block.part, block.inCode]),
			[
				['```js\n1\n2\n', 'open', true],
				['3\n', 'line', true],
				['4\n', 'line', true],
				['5\n', 'line', true],
				['```\n', 'close', true],
			],
		);
		assert.ok(split.complete.every((block) => block.kind === 'code' && block.language === 'js'));
		// As long as allowed: whole.
		assert.deepEqual(brief(cut('```js\n1\n2\n```\n', { codeLines: 2 }).complete), [['code', '```js\n1\n2\n```\n']]);
	});

	test('one never closed: pending while the answer goes on; let out as `unclosed` once it is over', () => {
		const text = '从没关上：\n```ts\nconst a = 1;\nconst b';
		const going = cut(text);
		assert.equal(going.pending, '```ts\nconst a = 1;\nconst b');
		assert.equal(going.open, 'code');
		const over = cut(text, { final: true });
		assert.deepEqual(over.complete.at(-1), { kind: 'code', language: 'ts', text: '```ts\nconst a = 1;\nconst b', start: 6, end: text.length, unclosed: true });
		assert.equal(over.pending, '');
		assert.equal(over.open, undefined);
		// Long, a line at a time: the rest of it.
		const long = cut('```\n1\n2\n3', { codeLines: 1, final: true });
		assert.deepEqual(
			long.complete.map((block) => [block.text, block.part, block.unclosed]),
			[
				['```\n1\n', 'open', undefined],
				['2\n', 'line', undefined],
				['3', undefined, true],
			],
		);
	});

	test('its closing fence at the very end, the answer over: closed', () => {
		assert.deepEqual(brief(cut('```\nx\n```', { final: true }).complete), [['code', '```\nx\n```']]);
	});
});

describe('formulas', () => {
	test('`$$` … `$$` held till closed; `$$x$$` alone on a line; written against its `$$`', () => {
		assert.equal(cut('$$\nE = mc^2\n').open, 'math');
		assert.deepEqual(brief(cut('$$\nE = mc^2\n$$\n$$x$$\n$$\\begin{aligned}\na &= b\n\\end{aligned}$$\n').complete), [
			['math', '$$\nE = mc^2\n$$\n'],
			['math', '$$x$$\n'],
			['math', '$$\\begin{aligned}\na &= b\n\\end{aligned}$$\n'],
		]);
	});

	test('`\\[` … `\\]` on lines of their own', () => {
		assert.deepEqual(brief(cut('\\[\n\\int_0^1 x\\,dx\n\\]\n\\[ y \\]\n').complete), [
			['math', '\\[\n\\int_0^1 x\\,dx\n\\]\n'],
			['math', '\\[ y \\]\n'],
		]);
	});

	test('a long one, a line at a time (`inMath`)', () => {
		const split = cut('$$\na\nb\nc\n$$\n', { mathLines: 1 });
		assert.deepEqual(
			split.complete.map((block) => [block.text, block.part, block.inMath]),
			[
				['$$\na\n', 'open', true],
				['b\n', 'line', true],
				['c\n', 'line', true],
				['$$\n', 'close', true],
			],
		);
	});
});

describe('line endings', () => {
	test('\\r\\n ends a line, kept as written; a \\r alone at the end waits for its \\n', () => {
		const split = cut('第一行\r\n第二行\r');
		assert.deepEqual(brief(split.complete), [['paragraph', '第一行\r\n']]);
		assert.equal(split.pending, '第二行\r');
		assert.deepEqual(brief(cut('```\r\ncode\r\n```\r\n').complete), [['code', '```\r\ncode\r\n```\r\n']]);
		assert.deepEqual(cut('| a |\r\n|---|\r\n').complete.map((block) => block.kind), ['table-row', 'table-row']);
	});
});

describe('stable as the words come', () => {
	for (const [index, answer] of ANSWERS.entries()) {
		test(`answer ${index + 1}: every prefix cuts into the first blocks of the whole`, () => {
			for (const options of [{}, { codeLines: 2, mathLines: 1 }]) {
				const whole = cut(answer, { ...options, final: true }).complete;
				const going = cut(answer, options).complete;
				assert.deepEqual(whole.slice(0, going.length), going, 'the answer over: what was let out stays');
				for (let end = 0; end <= answer.length; end++) {
					const prefix = cut(answer.slice(0, end), options).complete;
					assert.deepEqual(going.slice(0, prefix.length), prefix, `cut at ${end}`);
				}
			}
		});
	}

	test('the same words, the same blocks', () => {
		for (const answer of ANSWERS) assert.deepEqual(splitStream(answer), splitStream(answer));
	});

	test('fed in pieces (streamSplitter): the blocks of the whole, each once', () => {
		for (const answer of ANSWERS) {
			const splitter = streamSplitter({ codeLines: 3 });
			const got: StreamBlock[] = [];
			const letters = Array.from(answer);
			for (let at = 0; at < letters.length; at += 3) got.push(...splitter.push(letters.slice(at, at + 3).join('')));
			got.push(...splitter.end());
			assert.deepEqual(got, splitStream(answer, { codeLines: 3, final: true }).complete);
			assert.equal(splitter.pending, '');
		}
	});
});
