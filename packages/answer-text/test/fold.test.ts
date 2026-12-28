import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { blocks, claimAt, cjkTopicSpan, cutAnswer, firstSentence, fold, FOLDED_MARK, isApparatus, render, ruleLadder, ruleRung, sentencesOf, words, worthFolding } from '../fold.ts';

/**
 * An answer folded by its own sentences (@blog/answer-text/fold.ts). The first part is TextFold's plugins/textfold/tests/fold.test.ts
 * (Apache-2.0, THIRD_PARTY_NOTICES.md), its levels moved to ours (its Brief, two sentences a paragraph, is our 关键句; its
 * Points, one, our 简述; its Gist our 一句话; Pi's drawings left out: the panel draws no such rows); then the Chinese rules
 * of TextFold's textfold/ladder.py as its tests/test_cjk.py holds them; then our answers: Chinese, formulas, the plugins'
 * fences, callouts, an AI's pleasantries.
 */

const kinds = (md: string) => blocks(md).map((b) => b.kind);

const REPLY = `The bug was in the cache key, and it is fixed. Two requests for the same paper shared one key.

## What changed
The key now includes the language. That makes each translation its own entry. Old entries stay valid.

- Updated \`store.key()\` to take a language. It falls back to English.
- Added a test for two languages.

\`\`\`python
def key(pid, lang="en"):
    return f"{pid}:{lang}"
\`\`\`

## What to check
Run the tests once. They take about a minute, e.g. on a laptop.`;

describe('sentences (TextFold’s)', () => {
	test('a first sentence ends at a stop and a space, never inside code or after an abbreviation', () => {
		assert.equal(firstSentence('It works. Then more.').head, 'It works.');
		assert.equal(firstSentence('Use e.g. this one. Next.').head, 'Use e.g. this one.');
		assert.equal(firstSentence('Call `a.b()` first. Then go.').head, 'Call `a.b()` first.');
		assert.equal(firstSentence('Version 3.5 is out. Upgrade.').head, 'Version 3.5 is out.');
		assert.equal(firstSentence('**It is fixed.** The rest.').head, '**It is fixed.**');
		assert.equal(firstSentence('One sentence only').more, false);
	});

	test('a Chinese stop ends a sentence without a space', () => {
		assert.equal(firstSentence('缓存键有问题，已经修好。同一篇论文的两次请求共用了一个键。').head, '缓存键有问题，已经修好。');
	});
});

describe('folding (TextFold’s)', () => {
	test('the blocks of a reply', () => {
		assert.deepEqual(kinds(REPLY), ['para', 'heading', 'para', 'list', 'code', 'heading', 'para']);
	});

	test('全文 is the reply as written', () => {
		assert.equal(fold(REPLY, 1).text, REPLY);
	});

	test('关键句 keeps two sentences a paragraph and short code', () => {
		const t = fold(REPLY, 2).text;
		assert.ok(t.includes('The key now includes the language. That makes each translation its own entry. …'));
		assert.ok(!t.includes('Old entries stay valid.'));
		assert.ok(t.includes('def key(pid, lang="en"):'));
	});

	test('简述 keeps one sentence a paragraph and item, and code', () => {
		const t = fold(REPLY, 3).text;
		assert.ok(t.includes('The bug was in the cache key, and it is fixed. …'));
		assert.ok(t.includes('- Updated `store.key()` to take a language. …'));
		assert.ok(t.includes('def key(pid, lang="en"):'));
	});

	test('要点 keeps the headings, each unit’s head within 14 words, and code as a line', () => {
		const t = fold(REPLY, 4).text;
		assert.ok(t.includes('## What changed'));
		assert.ok(t.includes('`⋯ 代码 2 行`'));
		assert.ok(!t.includes('def key'));
		assert.ok(t.includes('Run the tests once. …'));
	});

	test('一句话 is the reply’s first sentence, and its headings', () => {
		assert.equal(fold(REPLY, 5).text, 'The bug was in the cache key, and it is fixed. …\n\n主题：What changed · What to check');
	});

	test('a table straight after a paragraph is its own block', () => {
		const md = 'The options compare like this.\n| Option | Cost |\n| --- | --- |\n| A | free |\n| B | 5/mo |';
		assert.deepEqual(kinds(md), ['para', 'table']);
	});

	test('a table without leading pipes is a table, not a paragraph joined into one line', () => {
		const md = 'Option | Cost\n:-- | --:\nA | free\nB | 5/mo';
		assert.deepEqual(kinds(md), ['table']);
		assert.equal(blocks(md)[0]!.source, md);
		// A setext heading, as our Markdown reads it (TextFold's own reader saw a paragraph).
		assert.deepEqual(kinds('A heading\n---'), ['heading']);
	});

	test('each level shows fewer words', () => {
		const counts = [1, 2, 3, 4, 5].map((n) => fold(REPLY, n).shown);
		// (要点 is 简述 again where each point is short already: one sentence of 14 words or fewer.)
		for (let i = 1; i < counts.length; i++) assert.ok(i === 3 ? counts[i]! <= counts[i - 1]! : counts[i]! < counts[i - 1]!, `${counts}`);
		assert.equal(words('缓存键 cache key'), 5);
	});

	test('a reply without headings: 一句话 is its first sentence, and its paragraphs’ topics', () => {
		const unheaded = [
			'The first paragraph states its point. It adds a detail or two.',
			'The second paragraph has a point of its own. It also explains it.',
			'The third paragraph closes the reply. Nothing else follows it.',
		].join('\n\n');
		assert.ok(fold(unheaded, 3).text.includes('The second paragraph has a point of its own. …'));
		assert.equal(fold(unheaded, 5).text, 'The first paragraph states its point. …\n\n主题：The first paragraph · The second paragraph · The third paragraph');
	});
});

describe('tables and code (TextFold’s)', () => {
	const table = ['| Option | Cost |', '| --- | --- |', ...Array.from({ length: 10 }, (_, i) => `| ${i} | ${i}/mo |`)].join('\n');
	const md = `The options compare like this. The cheapest is not the best.\n\n${table}\n\nPick the second one. It is the best value.`;

	test('a table is whole at 关键句 and 简述, a line at 要点, gone at 一句话', () => {
		assert.ok(fold(md, 2).text.includes(table));
		assert.ok(fold(md, 3).text.includes(table));
		assert.ok(fold(md, 4).text.includes('`⋯ 表格 10 行`'));
		assert.ok(!fold(md, 5).text.includes('| Option'));
	});

	test('code is whole at 关键句 and 简述, a line from 要点', () => {
		const code = ['```sh', ...Array.from({ length: 10 }, (_, i) => `echo ${i}`), '```'].join('\n');
		const long = `Run this to see it. It prints ten lines.\n\n${code}`;
		assert.ok(fold(long, 3).text.includes('echo 9'));
		assert.ok(fold(long, 4).text.includes('`⋯ 代码 10 行`'));
	});
});

describe('the gate (TextFold’s)', () => {
	const long = Array.from({ length: 12 }, (_, i) => `Sentence ${i} has a few words in it.`).join(' ');

	test('a reply under 80 words is never folded', () => {
		assert.equal(worthFolding(REPLY, fold(REPLY, 5).text), false);
	});

	test('a long reply is folded when the fold hides a quarter of it or more', () => {
		assert.equal(worthFolding(long, fold(long, 3).text), true);
		assert.equal(worthFolding(long, long.slice(0, Math.round(long.length * 0.8))), false);
	});

	test('Chinese counts by reading effort, not by character', () => {
		assert.equal(worthFolding('缓'.repeat(140), '缓'), true);
		assert.equal(worthFolding('缓'.repeat(120), '缓'), false);
	});
});

describe('Chinese, as TextFold’s ladder.py folds it (its tests/test_cjk.py)', () => {
	test('apparatus: a contents line and a footnote with a citation fold to nothing; an argument, an ellipsis in prose do not', () => {
		assert.equal(isApparatus('第一章 绪论 ………… 1'), true);
		assert.equal(isApparatus('①魏敬淼.金融法学[M].北京：中国政法大学出版社，2013：45.'), true);
		assert.equal(isApparatus('金融机构应当履行反洗钱义务，客户身份资料应当保存五年。'), false);
		assert.equal(isApparatus('该理论认为，市场调节并非万能……但需要法律介入。'), false);
	});

	test('a topic is not cut mid-word', () => {
		const text = '第三方支付的法律监管';
		const span = cjkTopicSpan(text, 8)!;
		const topic = text.slice(span[0], span[1]);
		assert.ok(!topic.endsWith('第三'), topic);
		assert.ok(topic.startsWith('第三方'), topic);
	});

	test('a topic skips a list marker, an ordinal and a leading filler, and ends on no function word or punctuation', () => {
		const topicOf = (text: string) => {
			const span = cjkTopicSpan(text, 8);
			return span ? text.slice(span[0], span[1]) : null;
		};
		assert.equal(topicOf('1. 随着计算量增加，基组收敛变慢。'), '计算量增加');
		assert.equal(topicOf('第一，自洽场迭代需要初猜。'), '自洽场迭代需要初猜');
		assert.equal(topicOf('因此，交换项来自反对称性。'), '交换项来自反对称性');
	});

	test('the claim sentence: one that says what holds, not the lead-in or the condition before it', () => {
		const sentences = ['以 Hartree 和 Fock 为代表的早期工作奠定了基础。', '如果忽略电子相关，能量总是偏高。', '因此必须用后 HF 方法补上相关能。'];
		assert.equal(claimAt(sentences), 2);
		assert.equal(claimAt(['金融机构应当履行反洗钱义务。', '客户身份资料保存五年。']), 0);
	});

	test('without a model, a Chinese unit’s ladder: its claim sentence, its takeaway at a clause edge, its topic', () => {
		const cut = cutAnswer('以 Hartree 和 Fock 为代表的早期工作奠定了基础。如果忽略电子相关，能量总是偏高。因此必须用后 HF 方法补上相关能，常见的有 MP2、CCSD(T) 和组态相互作用，它们的计算量随体系增大而迅速增长。');
		const rung = ruleRung(cut.units[0]!)!;
		assert.equal(rung.brief, '因此必须用后 HF 方法补上相关能，常见的有 MP2、CCSD(T) 和组态相互作用，它们的计算量随体系增大而迅速增长。');
		assert.equal(rung.key, rung.brief);
		assert.equal(rung.takeaway, '因此必须用后 HF 方法补上相关能，常见的有 MP2、CCSD(T) 和组态相互作用');
		assert.equal(rung.topic, '必须用后 HF 方法补上相关能');
		assert.deepEqual(rung.cut, { key: true, brief: true, takeaway: true });
	});

	test('a takeaway that would stop on half a condition runs on to the stop', () => {
		const cut = cutAnswer('如果自洽场迭代在一百步之内仍然不收敛，而且能量在两个值之间来回振荡，那么可以试试加阻尼或者换一个更好的初猜，通常就能解决。');
		assert.equal(ruleRung(cut.units[0]!)!.takeaway, '如果自洽场迭代在一百步之内仍然不收敛，而且能量在两个值之间来回振荡，那么可以试试加阻尼或者换一个更好的初猜，通常就能解决。');
	});

	test('an English unit: its first sentence, its first 14 words, its first three', () => {
		const cut = cutAnswer('The self-consistent field loop builds the Fock matrix from the previous orbitals and diagonalizes it again and again. It stops when the energy settles.');
		const rung = ruleRung(cut.units[0]!)!;
		assert.equal(rung.brief, 'The self-consistent field loop builds the Fock matrix from the previous orbitals and diagonalizes it again and again.');
		assert.equal(rung.takeaway, 'The self-consistent field loop builds the Fock matrix from the previous orbitals and diagonalizes');
		assert.equal(rung.topic, 'The self-consistent field');
	});
});

describe('our answers: Chinese, formulas, the plugins’ blocks, callouts, pleasantries', () => {
	test('Chinese sentences: each stop ends one, the quote closing it goes with it, two run on without a space', () => {
		assert.equal(firstSentence('他说：“好了。”然后走了。').head, '他说：“好了。”');
		assert.equal(firstSentence('真的吗？是的！').head, '真的吗？');
		assert.equal(firstSentence('**先做 A。再做 B。**后面').head, '**先做 A。**');
		assert.equal(firstSentence('**先做 A。再做 B。**后面').rest, '**再做 B。**后面');
		const md = '第一句说了点什么。第二句接着说下去。第三句说完。';
		assert.equal(fold(md, 2).text, '第一句说了点什么。第二句接着说下去。…');
		assert.equal(fold(md, 3).text, '第一句说了点什么。…');
	});

	test('bold that opens the next sentence right after a Chinese stop is the next sentence’s, not closed into `。****`', () => {
		// As an answer said it (2026-12-03): 关键句 showed 「仍在跑。**** 571.9 nm …」, the number not bold.
		const said = '甲基版各自重新优化的作业 **1477、1478** 仍在跑。**571.9 nm 是固定几何的单点值**，甲基版弛豫后能否维持这个波长，还要看这两项结果。';
		assert.deepEqual(sentencesOf(said), ['甲基版各自重新优化的作业 **1477、1478** 仍在跑。', '**571.9 nm 是固定几何的单点值**，甲基版弛豫后能否维持这个波长，还要看这两项结果。']);
		const key = fold(`${said}后面又说了一句。\n\n${'后面还有一段，说得很长很长。'.repeat(12)}`, 2).text;
		assert.ok(!key.includes('****'), key);
		assert.ok(key.startsWith(`${said}…`), key);
		// Bold closed right after the stop still goes with its sentence; so does strike (and marks that open nothing: rules.test.ts, a closing pleasantry in bold).
		assert.equal(firstSentence('**仍在跑。**后面。').head, '**仍在跑。**');
		assert.equal(firstSentence('~~删掉了。~~后面。').head, '~~删掉了。~~');
		assert.equal(firstSentence('跑完了。~~旧的~~新的。').head, '跑完了。');
		// A run of marks in code before it is not an open one.
		assert.equal(firstSentence('用 `**` 加粗。**这句**也是。').head, '用 `**` 加粗。');
	});

	test('Chinese mixed with English: an English stop before a space ends a sentence, one in a version or a file name does not', () => {
		assert.equal(firstSentence('用 Python 3.12 跑 main.py 就行. Then check it.').head, '用 Python 3.12 跑 main.py 就行.');
		assert.equal(firstSentence('先装 numpy（见 e.g. 官网）。再跑。').head, '先装 numpy（见 e.g. 官网）。');
	});

	test('a formula in a line is never cut, whatever stops are in it', () => {
		assert.equal(firstSentence('能量是 $E = mc^2. x$ 这样算的。然后。').head, '能量是 $E = mc^2. x$ 这样算的。');
		assert.equal(firstSentence('取 $a。b$ 再说。后面。').head, '取 $a。b$ 再说。');
		assert.equal(firstSentence('取 \\(a. b\\) 再说。后面。').head, '取 \\(a. b\\) 再说。');
		assert.equal(firstSentence('看 [这里。那里](https://example.com/a. b) 就行。后面。').head, '看 [这里。那里](https://example.com/a. b) 就行。');
		assert.equal(firstSentence('价格 \\$5. 便宜。').head, '价格 \\$5.');
		// Nor cut by a takeaway's budget: a formula is one word.
		const cut = cutAnswer(`收敛判据是 $\\Delta E < 10^{-8}\\,E_h$ 而且 $\\lVert [F, PS] \\rVert < 10^{-6}$，${'满足之后才算收敛'.repeat(6)}。`);
		const takeaway = ruleRung(cut.units[0]!)!.takeaway;
		assert.equal((takeaway.match(/\$/gu) ?? []).length % 2, 0, takeaway);
	});

	test('a formula’s block and a plugin’s fence are kept whole at 关键句 and 简述, as a table is; a line at 要点', () => {
		const md = [
			'HF 能量是这样算的。下面是公式。',
			'$$\nE = \\langle \\Psi | H | \\Psi \\rangle.\nE_0 \\le E.\n$$',
			'```smiles\nCCO\n```',
			'```energy\nR 0\nTS 20\nP -5\n```',
			'最后说一句话。再补一句。',
		].join('\n\n');
		const picture = (language: string) => ['smiles', 'energy'].includes(language);
		assert.deepEqual(blocks(md, { picture }).map((b) => b.kind), ['para', 'picture', 'picture', 'picture', 'para']);
		const brief = fold(md, 3, { picture }).text;
		assert.ok(brief.includes('$$\nE = \\langle \\Psi | H | \\Psi \\rangle.\nE_0 \\le E.\n$$'));
		assert.ok(brief.includes('```smiles\nCCO\n```'));
		assert.ok(brief.includes('```energy\nR 0\nTS 20\nP -5\n```'));
		assert.ok(brief.startsWith('HF 能量是这样算的。…'));
		const points = fold(md, 4, { picture }).text;
		assert.ok(points.includes('`⋯ 公式`') && points.includes('`⋯ smiles 块`') && points.includes('`⋯ energy 块`'), points);
		assert.equal(fold(md, 5, { picture }).text, 'HF 能量是这样算的。…');
		// Not told it draws: a fence is code.
		assert.deepEqual(blocks(md).map((b) => b.kind), ['para', 'picture', 'code', 'code', 'para']);
	});

	test('a callout keeps its [!TIP] line and the point under it', () => {
		const md = '> [!TIP] 小提示\n> 先跑一个小基组的测试。再提交。\n> 最后推送。';
		assert.equal(fold(md, 3).text, '> [!TIP] 小提示\n> 先跑一个小基组的测试。…');
		// The comment of its own icon and colour goes with the line, not among the words.
		assert.equal(fold(md.replace('小提示\n', '小提示\n> <!-- callout: icon 🧪 -->\n'), 3).text, '> [!TIP] 小提示\n> <!-- callout: icon 🧪 -->\n> 先跑一个小基组的测试。…');
		assert.equal(fold('> 这是一句引用的话。后面的话。', 3).text, '> 这是一句引用的话。…');
	});

	test('a list: each item’s point; 关键句 its nested items too, 简述 only the top ones', () => {
		const md = '1. 第一项说的是这件事。说明。\n   - 子项甲说的是细节。细节。\n2. 第二项\n3. 第三项说的是另一件事。\n\n   它的第二段。';
		assert.equal(fold(md, 2).text, '1. 第一项说的是这件事。说明。\n   - 子项甲说的是细节。细节。\n2. 第二项\n3. 第三项说的是另一件事。…');
		assert.equal(fold(md, 3).text, '1. 第一项说的是这件事。…\n2. 第二项\n3. 第三项说的是另一件事。…');
		assert.equal(fold('- [x] 已经做完了这一步。好。\n- [ ] 还没做', 3).text, '- [x] 已经做完了这一步。…\n- [ ] 还没做');
	});

	test('a link’s definition goes with what is kept', () => {
		const md = '看[文档][doc]就知道怎么用。别的。\n\n[doc]: https://example.com';
		assert.equal(fold(md, 3).text, '看[文档][doc]就知道怎么用。…\n\n[doc]: https://example.com');
	});

	test('an AI’s pleasantries fold away below 全文: 好的！下面是……： at its start, 希望对你有帮助 at its end', () => {
		const md = [
			'好的！下面是 HF 方法的简要说明：',
			'HF 方法把多电子波函数近似成一个行列式。每个电子只感受其他电子的平均场。',
			'自洽场迭代一直做到能量不再变化。通常要几十步。',
			'希望对你有帮助！如果还需要，我可以继续讲 post-HF 方法。',
		].join('\n\n');
		assert.equal(fold(md, 1).text, md);
		for (const level of [2, 3, 4, 5]) {
			const text = fold(md, level).text;
			assert.ok(!text.includes('好的') && !text.includes('下面是') && !text.includes('希望') && !text.includes('我可以'), `${level}: ${text}`);
		}
		assert.ok(fold(md, 5).text.startsWith('HF 方法把多电子波函数近似成一个行列式。…'));
		const english = 'Sure! Here is how it works:\n\nThe loop builds the Fock matrix again and again. It stops when the energy settles.\n\nHope this helps! Let me know if you want more.';
		assert.equal(fold(english, 3).text, 'The loop builds the Fock matrix again and again. …');
		// Only at its start or its end: 好的 said in the middle of an answer stays.
		assert.ok(fold('第一段先说要点。补充。\n\n好的，这一步做完了。接着做下一步。\n\n第三段再说别的。补充。', 3).text.includes('好的，这一步做完了。'));
	});

	test('总结一下： before a takeaway is not part of it', () => {
		const cut = cutAnswer('总结一下：HF 是平均场近似，相关能要靠后 HF 方法补上。其余的都是细节。');
		assert.equal(ruleRung(cut.units[0]!)!.takeaway, 'HF 是平均场近似，相关能要靠后 HF 方法补上。');
	});

	test('a long Chinese answer is worth folding; a short one is not', () => {
		const long = Array.from({ length: 8 }, (_, i) => `第 ${i} 段先说要点。然后解释为什么要这样做，再补充一些细节和例外情况。`).join('\n\n');
		assert.equal(worthFolding(long, fold(long, 3).text), true);
		const short = '好的。改完了。';
		assert.equal(worthFolding(short, fold(short, 5).text), false);
	});
});

describe('what a fold’s blocks stand for (their handles drag and copy it)', () => {
	test('each block of a fold by its first line, in order, with the block as written: never the fold’s …', () => {
		const md = '第一段先说要点。再解释一句。\n\n- **甲**：第一项的要点。细节。\n  - 子项。\n- **乙**：第二项。\n\n```python\nprint(1)\n```';
		const brief = fold(md, 3);
		assert.deepEqual(brief.originals, [
			{ folded: '第一段先说要点。…', original: '第一段先说要点。再解释一句。', key: 'u0' },
			{ folded: '- **甲**：第一项的要点。…', original: '- **甲**：第一项的要点。细节。\n  - 子项。', key: 'u1' },
			{ folded: '- **乙**：第二项。', original: '- **乙**：第二项。', key: 'u3' },
			{ folded: '```python\nprint(1)\n```', original: '```python\nprint(1)\n```', key: 'b2' },
		]);
		assert.equal(fold(md, 4).originals!.at(-1)!.folded, '`⋯ 代码 1 行`');
		assert.equal(fold(md, 4).originals!.at(-1)!.original, '```python\nprint(1)\n```');
		// 一句话: the line stands for the whole answer.
		assert.equal(fold(md, 5).originals![0]!.original, md);
	});

	test('a marker given (the panel’s FOLDED_MARK): put where a part was cut short instead of …, there only; the gist’s too', () => {
		const md = '第一段先说要点。再解释一句。\n\n- **甲**：第一项的要点。细节。\n- **乙**：第二项。\n\n第三段说完了。还有一句。';
		const cut = cutAnswer(md);
		const brief = render(cut, ruleLadder(cut), 3, new Set(), { marker: FOLDED_MARK });
		assert.equal(brief.text, `第一段先说要点。${FOLDED_MARK}\n\n- **甲**：第一项的要点。${FOLDED_MARK}\n- **乙**：第二项。\n\n第三段说完了。${FOLDED_MARK}`);
		assert.ok(!brief.text.includes('…'));
		// Its words counted as before: the marker is none of them.
		assert.equal(brief.shown, fold(md, 3).shown);
		assert.equal(render(cut, ruleLadder(cut), 5, new Set(), { marker: FOLDED_MARK }).text.split('\n\n')[0], `第一段先说要点。${FOLDED_MARK}`);
	});
});

describe('parts opened in place (as TextFold’s reader opens a paragraph clicked)', () => {
	const md = '## 一节\n\n第一段先说要点。再解释一句。\n\n- **甲**：第一项的要点。细节。\n  - 子项。\n- **乙**：第二项。\n\n```python\nprint(1)\n```\n\n## 二节\n\n第二节说了另一件事。还有细节。';
	test('a unit opened: as written, the rest folded; marked open', () => {
		const brief = fold(md, 3, {}, new Set(['u0']));
		assert.ok(brief.text.includes('第一段先说要点。再解释一句。'));
		assert.ok(brief.text.includes('- **甲**：第一项的要点。…'));
		assert.deepEqual(brief.originals!.find((each) => each.key === 'u0'), { folded: '第一段先说要点。再解释一句。', original: '第一段先说要点。再解释一句。', key: 'u0', open: true });
	});

	test('an item opened: with what is nested in it; a code block’s line opened: the code', () => {
		const points = fold(md, 4, {}, new Set(['u1', 'b3']));
		assert.ok(points.text.includes('- **甲**：第一项的要点。细节。\n  - 子项。\n- **乙**：第二项。'), points.text);
		assert.ok(points.text.includes('```python\nprint(1)\n```'));
		assert.equal(points.originals!.find((each) => each.key === 'b3')!.open, true);
	});

	test('a heading opened: its section as written, till the next heading as high', () => {
		const points = fold(md, 4, {}, new Set(['h0']));
		assert.ok(points.text.includes('第一段先说要点。再解释一句。'));
		assert.ok(points.text.includes('```python'));
		assert.ok(points.text.includes('第二节说了另一件事。…'), points.text);
		assert.equal(points.originals!.find((each) => each.key === 'h0')!.open, true);
	});

	test('全文: its parts known by their keys, as written', () => {
		assert.deepEqual(fold(md, 1, {}, new Set()).originals!.map((each) => each.key), ['h0', 'u0', 'u1', 'u3', 'b3', 'h4', 'u4']);
	});
});

describe('an answer in many short paragraphs and lists (as Qwen writes: each folded by its sentences, nothing went)', () => {
	const md = [
		'## 问题原因',
		'启动时报错是因为 databases.mjs 里用了 articleSummary，但没有导入它。',
		'这个函数在迁移旧数据库时才会被调用，所以平时不容易发现。',
		'## 修改内容',
		'- 在文件开头补上导入。\n- 给迁移函数加了一个单元测试。\n- 删掉了一个没有用到的变量。\n- 改了一处注释。\n- 更新了文档。',
		'## 验证结果',
		'单元测试全部通过，一共 989 个。',
		'重启服务器以后，日志里不再出现这条错误。',
		'如果还有别的地方报错，可以把日志发给我。',
	].join('\n\n');
	const cut = cutAnswer(md);

	test('worth folding now: 简述 keeps a run’s first paragraph, the rest folded into it, and three of a list’s items', () => {
		const brief = render(cut, ruleLadder(cut), 3, new Set(), { marker: FOLDED_MARK });
		assert.ok(worthFolding(md, brief.text), brief.text);
		assert.ok(brief.text.includes(`但没有导入它。${FOLDED_MARK}`), brief.text);
		assert.ok(!brief.text.includes('平时不容易发现'));
		assert.ok(brief.text.includes(`- 删掉了一个没有用到的变量。${FOLDED_MARK}`), brief.text);
		assert.ok(!brief.text.includes('更新了文档'));
		// What the last kept stands for: it and those folded into it, as written.
		assert.equal(brief.originals!.find((each) => each.folded.startsWith('单元测试'))!.original, '单元测试全部通过，一共 989 个。\n\n重启服务器以后，日志里不再出现这条错误。\n\n如果还有别的地方报错，可以把日志发给我。');
	});

	test('关键句 keeps two of a run; 要点 two of a list’s items', () => {
		const key = render(cut, ruleLadder(cut), 2).text;
		assert.ok(key.includes('重启服务器以后') && !key.includes('把日志发给我'), key);
		assert.ok(key.includes('更新了文档'), 'a list whole at 关键句');
		const points = render(cut, ruleLadder(cut), 4).text;
		assert.ok(points.includes('- 给迁移函数加了一个单元测试。…') && !points.includes('删掉了'), points);
	});

	test('the one standing for the rest opened: the run as it was', () => {
		const key = `u${cut.units.find((unit) => unit.sentences[0]?.startsWith('单元测试'))!.id}`;
		const opened = render(cut, ruleLadder(cut), 3, new Set([key])).text;
		assert.ok(opened.includes('单元测试全部通过，一共 989 个。\n\n重启服务器以后，日志里不再出现这条错误。\n\n如果还有别的地方报错，可以把日志发给我。'), opened);
	});

	test('a paragraph of several sentences begins a run, not joins one: long paragraphs fold as they did', () => {
		const long = '第一段先说要点。再解释一句。\n\n第二段也有两句。这是第二句。';
		const folded = fold(long, 3);
		assert.ok(folded.text.includes('第一段先说要点。…') && folded.text.includes('第二段也有两句。…'), folded.text);
	});
});
