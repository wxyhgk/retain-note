import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import remarkParse from 'remark-parse';
import { unified } from 'unified';

import { articleSyntax } from '@blog/markdown/syntax.mjs';
import { answerLinkSyntax, cutAddress, trimLink } from '../cjk-links.ts';

/** An answer's bare links ending where the Chinese around them begins (cjk-links.ts, cjk-autolink.ts). */

type Node = { type: string; value?: string; url?: string; children?: Node[] };
const parser = unified().use(remarkParse).use([...articleSyntax, ...answerLinkSyntax] as never).freeze();

/** The paragraph's inline nodes, each as `[link url|written]`, `**…**` or its words. */
function inline(markdown: string): string {
	const tree = parser.runSync(parser.parse(markdown)) as Node;
	const show = (node: Node): string => {
		if (node.type === 'text') return node.value ?? '';
		if (node.type === 'inlineCode') return `\`${node.value}\``;
		if (node.type === 'link') return `[${node.url}|${(node.children ?? []).map(show).join('')}]`;
		if (node.type === 'strong') return `**${(node.children ?? []).map(show).join('')}**`;
		if (node.type === 'delete') return `~~${(node.children ?? []).map(show).join('')}~~`;
		return (node.children ?? []).map(show).join('');
	};
	return show(tree);
}

describe('bare links in an answer', () => {
	test('end before Chinese punctuation', () => {
		assert.equal(inline('见https://a.com/x。然后…'), '见[https://a.com/x|https://a.com/x]。然后…');
		assert.equal(inline('链接（https://a.com/x）里'), '链接（[https://a.com/x|https://a.com/x]）里');
		assert.equal(inline('见 https://a.com/x，和 www.b.com。'), '见 [https://a.com/x|https://a.com/x]，和 [http://www.b.com|www.b.com]。');
		// A full stop before the Chinese one: the sentence's, not the address's.
		assert.equal(inline('见https://a.com/x.。'), '见[https://a.com/x|https://a.com/x].。');
	});

	test('two addresses glued by a Chinese letter are two links', () => {
		assert.equal(inline('https://a.com/x和https://b.com/y'), '[https://a.com/x|https://a.com/x]和[https://b.com/y|https://b.com/y]');
		assert.equal(inline('见https://a.com/和https://b.com/y，还有https://c.com/z。'), '见[https://a.com/|https://a.com/]和[https://b.com/y|https://b.com/y]，还有[https://c.com/z|https://c.com/z]。');
	});

	test('a Chinese letter in a path stays; a link written with words is left as it is', () => {
		assert.equal(inline('https://zh.wikipedia.org/wiki/首页'), '[https://zh.wikipedia.org/wiki/首页|https://zh.wikipedia.org/wiki/首页]');
		assert.equal(inline('[网页](https://a.com/x。y)'), '[https://a.com/x。y|网页]');
		assert.equal(inline('`https://a.com/x。y`'), '`https://a.com/x。y`');
	});

	test('`**` closing after a link before Chinese letters is the bold’s, not the address’s', () => {
		assert.equal(inline('**https://a.com**打开'), '**[https://a.com|https://a.com]**打开');
	});

	test('the articles’ rules stay: one tilde strikes nothing, bold next to Chinese punctuation', () => {
		assert.equal(inline('H~2~O 和 ~~删~~'), 'H~2~O 和 ~~删~~');
		assert.equal(inline('**公制（mm）**微观'), '**公制（mm）**微观');
	});

	test('cutAddress and trimLink', () => {
		assert.equal(cutAddress('https://a.com/x'), null);
		assert.deepEqual(cutAddress('https://a.com/x。'), [{ link: 'https://a.com/x', written: 'https://a.com/x' }, { text: '。' }]);
		assert.deepEqual(cutAddress('https://。'), [{ text: 'https://。' }]);
		assert.equal(trimLink('https://a.com/x).'), 'https://a.com/x');
		assert.equal(trimLink('https://a.com/(x)'), 'https://a.com/(x)');
	});
});
