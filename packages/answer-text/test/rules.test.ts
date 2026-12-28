import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { applyRules, isClosingPleasantry, isOpeningPleasantry, RULES, RULES_SIGNATURE, RULES_VERSION, type Rule } from '../rules.ts';
import { blockClass, displayBlocks, withOriginals } from '../display-blocks.ts';
import { chipTitle, indexOf, isLongCell, linkKind, pageAt, pageOfCode, pictureSource, pictureUrl, pictureWords, refWords, TITLE_MARKS, widthAfter } from '../references.ts';
import { looksLikePath, parseFileRef } from '../paths.ts';
import { cutAnswer, render, ruleLadder } from '../fold.ts';

/** The rules applied to an answer's blocks (rules.ts), its blocks as the panel draws them, what in it points somewhere. */

const rule = (id: string) => RULES.find((each) => each.id === id)!;

describe('the table of rules', () => {
	test('each has an id, a version, what it does, where it is applied; ids are not repeated', () => {
		assert.deepEqual(
			RULES.map((each) => each.id),
			['line-endings', 'pleasantry-opening', 'pleasantry-closing', 'ordered-item-number', 'link-definitions'],
		);
		for (const each of RULES) {
			assert.ok(each.version >= 1 && Number.isInteger(each.version));
			assert.ok(each.description.length > 10);
			assert.ok(each.scopes.length > 0);
		}
	});

	for (const each of RULES) {
		test(`${each.id}: its example`, () => {
			const { kind, before, after, context = {} } = each.example;
			assert.equal(each.apply({ kind, text: before }, context).text, after);
		});
	}

	test('RULES_VERSION: from the ids and versions, in order; changes with any of them', () => {
		assert.equal(RULES_SIGNATURE, 'line-endings@1,pleasantry-opening@1,pleasantry-closing@1,ordered-item-number@1,link-definitions@1');
		assert.match(RULES_VERSION, /^rules-[0-9a-f]+-\d+$/u);
		const bumped: Rule[] = RULES.map((each) => (each.id === 'line-endings' ? { ...each, version: 2 } : each));
		assert.notEqual(bumped.map((each) => `${each.id}@${each.version}`).join(','), RULES_SIGNATURE);
	});

	test('applyRules: only the rules of the scope, in order', () => {
		const block = { kind: 'list-item', text: '1. 好的！\r\n' };
		assert.equal(applyRules(block, { ordinal: 3, opening: true }, 'stream').text, '1. 好的！\n');
		assert.equal(applyRules(block, { ordinal: 3, opening: true }, 'display').text, '3. 好的！\r\n');
		assert.equal(applyRules(block, { ordinal: 3, opening: true }, 'fold').text, '');
		// A rule given that changes nothing: the block as it was (the same object).
		const plain = { kind: 'paragraph', text: '没有要改的。\n' };
		assert.equal(applyRules(plain, {}, 'stream'), plain);
	});
});

describe('pleasantries', () => {
	const opening = rule('pleasantry-opening');
	const closing = rule('pleasantry-closing');

	test('whole sentences of it, at the start of the first blocks, the end of the last', () => {
		assert.equal(opening.apply({ kind: 'paragraph', text: '好的！下面是三种做法：\n' }, { opening: true }).text, '');
		assert.equal(opening.apply({ kind: 'paragraph', text: 'Sure! The cache key was wrong.\n' }, { opening: true }).text, 'The cache key was wrong.\n');
		assert.equal(closing.apply({ kind: 'paragraph', text: '改好了。如果还有问题，随时告诉我！\n' }, { closing: true }).text, '改好了。\n');
		assert.equal(closing.apply({ kind: 'paragraph', text: 'Fixed. Hope this helps!' }, { closing: true }).text, 'Fixed.');
	});

	test('only where it is told to: not the middle of an answer', () => {
		assert.equal(opening.apply({ kind: 'paragraph', text: '好的！\n' }, {}).text, '好的！\n');
		assert.equal(closing.apply({ kind: 'paragraph', text: '希望对你有帮助！\n' }, { opening: true }).text, '希望对你有帮助！\n');
	});

	test('not a sentence that only begins like one', () => {
		assert.equal(opening.apply({ kind: 'paragraph', text: '好的做法是先写测试。\n' }, { opening: true }).text, '好的做法是先写测试。\n');
		assert.equal(closing.apply({ kind: 'paragraph', text: '希望值是 3。\n' }, { closing: true }).text, '希望值是 3。\n');
		assert.ok(!isOpeningPleasantry('下面是三种做法：先装依赖。'));
		assert.ok(isOpeningPleasantry('**好的！**'));
		assert.ok(isClosingPleasantry('希望对你有帮助！'));
	});

	test("never code, a formula, a heading; a quote's and an item's marks kept", () => {
		assert.equal(opening.apply({ kind: 'code', text: '好的！\n' }, { opening: true }).text, '好的！\n');
		assert.equal(opening.apply({ kind: 'paragraph', text: '好的！\n', inCode: true }, { opening: true }).text, '好的！\n');
		assert.equal(opening.apply({ kind: 'heading', text: '## 好的\n' }, { opening: true }).text, '## 好的\n');
		assert.equal(opening.apply({ kind: 'quote', text: '> 当然可以。要点在这里。\n' }, { opening: true }).text, '> 要点在这里。\n');
		assert.equal(closing.apply({ kind: 'list-item', text: '- 第三步。希望对你有帮助！\n' }, { closing: true }).text, '- 第三步。\n');
	});

	test("bold over a cut: closed before it, opened again after it (as fold.ts cuts sentences)", () => {
		assert.equal(opening.apply({ kind: 'paragraph', text: '**好的！要点在这里。**\n' }, { opening: true }).text, '**要点在这里。**\n');
		assert.equal(closing.apply({ kind: 'paragraph', text: '**改好了。希望对你有帮助！**' }, { closing: true }).text, '**改好了。**');
	});

	test('the fold takes off the same: its 简述 of an answer with them', () => {
		const answer = '好的！\n\n缓存的键少了语言，两种语言的翻译共用了一个条目。现在键里带上了语言，每种翻译各占一个条目。\n\n希望对你有帮助！\n';
		const cut = cutAnswer(answer);
		const brief = render(cut, ruleLadder(cut), 3).text;
		assert.doesNotMatch(brief, /好的|希望/u);
		assert.match(brief, /缓存的键少了语言/u);
	});
});

describe("an answer's blocks as the panel draws them", () => {
	test('each top block; with items, each item numbered as itself; link definitions after each', () => {
		const answer = '## 步骤\n\n1. 装依赖\n1. 跑[测试][t]\n\n---\n\n见[文档][d]。\n\n[t]: https://example.com/t\n[d]: https://example.com/d\n';
		const blocks = displayBlocks(answer, true);
		const defs = '[t]: https://example.com/t\n[d]: https://example.com/d';
		assert.deepEqual(
			blocks.map((block) => [block.kind, block.source, block.content, blockClass(block)]),
			[
				['heading', '## 步骤', `## 步骤\n\n${defs}`, 'ai-block is-heading'],
				['list-item', '1. 装依赖', `1. 装依赖\n\n${defs}`, 'ai-block is-item'],
				['list-item', '1. 跑[测试][t]', `2. 跑[测试][t]\n\n${defs}`, 'ai-block is-item is-last-item'],
				['rule', '---', `---\n\n${defs}`, 'ai-block is-rule'],
				['paragraph', '见[文档][d]。', `见[文档][d]。\n\n${defs}`, 'ai-block'],
			],
		);
		assert.deepEqual(
			displayBlocks('3. 三\n4. 四\n', false).map((block) => [block.kind, block.content, blockClass(block)]),
			[['list', '3. 三\n4. 四', 'ai-block']],
		);
	});

	test("a fold's blocks given what they stand for and their keys (data-fold-key)", () => {
		const blocks = withOriginals(displayBlocks('甲。\n\n乙。\n', true), [
			{ folded: '甲。', original: '甲。', key: 'u0' },
			{ folded: '乙。', original: '乙。很长的原文。', key: 'u1' },
		]);
		assert.deepEqual(
			blocks.map((block) => [block.source, block.key, block.folded]),
			[
				['甲。', 'u0', undefined],
				['乙。很长的原文。', 'u1', true],
			],
		);
	});
});

describe('what points somewhere', () => {
	const pages = [
		{ slug: 'cache-notes', title: '缓存笔记' },
		{ slug: 'a-very-long-article', title: '一篇标题非常非常长的笔记文章' },
	];
	const index = indexOf(pages);

	test('articles: by address, folder, index.md, code naming one, 《title》', () => {
		assert.equal(pageAt('/blog/cache-notes/', index)?.slug, 'cache-notes');
		assert.equal(pageAt('../cache-notes', index)?.slug, 'cache-notes');
		assert.equal(pageAt('blog/cache-notes/index.md', index)?.slug, 'cache-notes');
		assert.equal(pageAt('https://example.com', index), null);
		assert.equal(pageOfCode('cache-notes/index.md', index)?.slug, 'cache-notes');
		assert.equal(pageOfCode('cache-notes', index), null, 'a bare word in code is not an article');
		assert.deepEqual([...'见《缓存笔记》和《别的》'.matchAll(TITLE_MARKS)].map((found) => found[1]), ['缓存笔记', '别的']);
	});

	test('pictures: on the web as they are, on this machine through the RetainNote, other schemes not shown', () => {
		assert.equal(pictureSource('https://example.com/a.png'), 'https://example.com/a.png');
		assert.equal(pictureSource('ai/work/plot%20a.png'), pictureUrl('ai/work/plot a.png'));
		assert.equal(pictureSource('/D:/work/plot%20a.png'), pictureUrl('D:/work/plot a.png'));
		assert.equal(pictureUrl('/tmp/plot.png'), '/api/retainnote/conversations/picture?path=%2Ftmp%2Fplot.png');
		assert.equal(pictureSource('file:///tmp/a.png', (path) => `got:${path}`), 'got:file:///tmp/a.png');
		assert.equal(pictureSource('javascript:alert(1)'), null);
		assert.equal(pictureSource('data:image/png;base64,AAAA'), null);
		assert.equal(pictureWords('图'), '[图]');
		assert.equal(pictureWords(''), '');
		assert.deepEqual(widthAfter('{width=60%} 后面'), { width: '60%', rest: ' 后面' });
		assert.deepEqual(widthAfter('{width=320}'), { width: '320px', rest: '' });
		assert.equal(widthAfter(' {width=60%}'), null);
		assert.deepEqual(widthAfter('{width=60% align=left alt="一条线"}后面'), { width: '60%', rest: '后面' });
		assert.deepEqual(widthAfter('{original="./img/a.png" crop=0,0,10,10}'), { width: '', rest: '' });
		assert.equal(widthAfter('{x}'), null);
	});

	test('links: the web, within the answer, else kept to be read (a file: its path)', () => {
		assert.deepEqual(linkKind('https://example.com'), { kind: 'web' });
		assert.deepEqual(linkKind('#上面'), { kind: 'anchor' });
		assert.deepEqual(linkKind('src/a%20b.ts'), { kind: 'target', filePath: 'src/a b.ts' });
		assert.deepEqual(linkKind('file:///tmp/a.md'), { kind: 'target', filePath: 'file:///tmp/a.md' });
		assert.deepEqual(linkKind('mailto:a@b.c'), { kind: 'target' });
		assert.deepEqual(linkKind(''), { kind: 'target' });
	});

	test('paths in code; citations as written; chips and long cells', () => {
		assert.ok(looksLikePath('src/a.ts:12'));
		assert.ok(!looksLikePath('console.log'));
		assert.deepEqual(parseFileRef('a.md#L10-L40'), { path: 'a.md', lines: { from: 10, to: 40 } });
		assert.equal(refWords({ path: 'cache-notes/index.md', from: 3, to: 3 } as never), '[cache-notes/index.md#L3]');
		assert.equal(refWords({ path: 'x.md', from: 3, to: 9 } as never), '[x.md#L3-L9]');
		assert.equal(chipTitle('缓存笔记'), '缓存笔记');
		assert.equal(chipTitle(pages[1]!.title), '一篇标题非常非常长的笔…');
		assert.ok(isLongCell('一二三四五六七八九十一二三四五六七八九十一二三四五'));
		assert.ok(!isLongCell('一二三四五六七八九十一二三四五六七八九十一二三四'));
	});
});
