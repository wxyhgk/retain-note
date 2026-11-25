import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '../packages/agent-protocol/conversation.ts';
import { chatMatches, foldForFind, occurrencesOf, shownWords } from '../src/studio/ai/panel/chat-find.ts';
import { anchoredScroll, clampZoom, MAX_ZOOM, stepIn, wheelZoom } from '../src/studio/ai/panel/picture-gallery.ts';
import { pasteLabel } from '../src/studio/ai/panel/paste-label.ts';
import { extractTerminalLinks, pathAndPlace, placeOf, resolvedPath, terminalLines, terminalPaste, wrappedLine, type LineLike } from '../src/studio/panels/terminal-links.ts';

// After t3code (MIT, THIRD_PARTY_NOTICES.md): ⌘F in a conversation, terminal links, the picture viewer's zoom.

test('find: case not minded, a typed apostrophe finds a curly one, places kept as the text has them', () => {
	assert.deepEqual(occurrencesOf('Basis set: def2-TZVP, then DEF2-svp', 'def2'), [11, 27]);
	assert.deepEqual(occurrencesOf('it’s here; it\'s there', "it's"), [0, 11]);
	// İ lowered takes two characters: the places stay those of the text.
	assert.equal(foldForFind('İstanbul').length, 'İstanbul'.length);
	assert.deepEqual(occurrencesOf('İstanbul İ', 'stan'), [1]);
	assert.deepEqual(occurrencesOf('aaaa', 'aa'), [0, 2]);
	assert.deepEqual(occurrencesOf('', 'a'), []);
	assert.deepEqual(occurrencesOf('abc', ''), []);
});

test('find: the words Markdown shows, not its marks, links’ addresses or formulas’ TeX', () => {
	assert.equal(shownWords('**能量** 是 `E` 的 [文献](https://doi.org/x)').trim(), '能量 是 E 的 文献');
	assert.equal(shownWords('质能 $E = mc^2$ 说明').replace(/\s+/gu, ' '), '质能 说明');
	assert.equal(shownWords('$$\n\\frac{a}{b}\n$$\n\n下一段').trim(), '下一段');
	assert.equal(shownWords('## 结论\n\n1. 第一\n- 第二\n> 引用').split('\n').filter(Boolean).join('|'), '结论|第一|第二|引用');
	assert.equal(shownWords('| a | b |\n| --- | --- |\n| 1 | 2 |').replace(/\s+/gu, ' ').trim(), 'a b 1 2');
	// A price is not a formula.
	assert.match(shownWords('要 $5 和 $6'), /\$5 和 \$6/u);
});

test('find: every place in what was said, answered and thought, in order; quiet answers and steps not', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '算一下 ΔG' },
		{ kind: 'thought', id: 't1', text: '先算 ΔG，再算 ΔH' },
		{ kind: 'tool', id: 'x1', title: 'ΔG.py', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: null, output: 'ΔG', exitCode: 0 },
		{ kind: 'message', id: 'm1', text: '**ΔG** = -3.2，$\\Delta G$ 很小' },
		{ kind: 'message', id: 'm2', text: '[quiet] ΔG', quiet: 1 },
	] as ConversationItem[];
	assert.deepEqual(chatMatches(items, 'δg'), [
		{ id: 'u1', kind: 'user', occurrence: 0 },
		{ id: 't1', kind: 'thought', occurrence: 0 },
		{ id: 'm1', kind: 'message', occurrence: 0 },
	]);
	assert.deepEqual(chatMatches(items, '  '), []);
});

test('terminal links: paths with their lines, web addresses; prose, host:port, URLs’ and remotes’ tails not', () => {
	const links = (line: string) => extractTerminalLinks(line).map(({ kind, text }) => `${kind}:${text}`);
	assert.deepEqual(links('Error in blog/water/opt.gjf:12:3: bad keyword'), ['path:blog/water/opt.gjf:12:3']);
	assert.deepEqual(links('see https://example.org/a/b. and ./out/run.log'), ['url:https://example.org/a/b', 'path:./out/run.log']);
	assert.deepEqual(links('saved to /tmp/x/water.xyz。'), ['path:/tmp/x/water.xyz']);
	assert.deepEqual(links('main.py:3:1 error'), ['path:main.py:3:1']);
	assert.deepEqual(links('listening on localhost:8080 at version 1.2'), []);
	assert.deepEqual(links('remote: git@github.com:acme/widgets.git'), []);
	assert.deepEqual(links('redis://host/0'), []);
	assert.deepEqual(links('open "my files/a b.txt" now'), ['path:my files/a b.txt']);
	assert.deepEqual(links('(see src/a.ts)'), ['path:src/a.ts']);
});

test('terminal paths: line and column off, resolved from the shell’s folder, placed among pages and the drive', () => {
	assert.deepEqual(pathAndPlace('a/b.py:12:3'), { path: 'a/b.py', line: 12, column: 3 });
	assert.deepEqual(pathAndPlace('a/b.py'), { path: 'a/b.py' });
	assert.equal(resolvedPath('../water/img/a.png', '/notes/blog/hf'), '/notes/blog/water/img/a.png');
	assert.equal(resolvedPath('/abs/./x/../y.txt', '/ignored'), '/abs/y.txt');
	assert.equal(resolvedPath('~/x.txt', '/notes'), null);
	const roots = { blog: '/notes/blog', drive: '/Users/me/Drive' };
	assert.deepEqual(placeOf('/notes/blog/hf/index.md', roots), { slug: 'hf', path: 'index.md' });
	assert.deepEqual(placeOf('/notes/blog/hf', roots), { slug: 'hf', path: '' });
	assert.deepEqual(placeOf('/Users/me/Drive/papers/a.pdf', roots), { drive: 'papers/a.pdf' });
	assert.equal(placeOf('/notes/blog/.git/config', roots), null);
	assert.equal(placeOf('/etc/hosts', roots), null);
	assert.equal(placeOf('/notes/blogger/x', roots), null);
});

test('terminal lines: a wrapped line taken whole, a wide character two columns, the blank end left off', () => {
	const row = (text: string, wrapped = false): LineLike => {
		const cells: Array<{ chars: string; width: number }> = [];
		for (const character of text) {
			const wide = /[一-鿿]/u.test(character);
			cells.push({ chars: character, width: wide ? 2 : 1 });
			if (wide) cells.push({ chars: '', width: 0 });
		}
		while (cells.length < 10) cells.push({ chars: '', width: 1 });
		return { isWrapped: wrapped, length: cells.length, getCell: (x) => (cells[x] ? { getChars: () => cells[x]!.chars, getWidth: () => cells[x]!.width } : undefined) };
	};
	const buffer = [row('$ ls'), row('见a/b.txt'), row(':3', true), row('next')];
	const line = wrappedLine(2, (at) => buffer[at])!;
	assert.equal(line.text, '见a/b.txt:3');
	// 见 takes columns 0–1: a starts at column 2; the wrapped :3 at row 2, column 0.
	assert.deepEqual(line.places[1], { row: 1, column: 2 });
	assert.deepEqual(line.places[8], { row: 2, column: 0 });
	assert.equal(wrappedLine(9, (at) => buffer[at]), null);
});

test('terminal lines to the AI: a heading of which lines, the last 400 kept; read back for the chip', () => {
	const paste = terminalPaste('error A\nerror B\n\n', 120, 121);
	assert.equal(paste, '终端 · 第 120–121 行\nerror A\nerror B');
	assert.deepEqual(terminalLines(paste), { from: 120, to: 121 });
	assert.equal(pasteLabel(paste), '终端 · 第 120–121 行');
	assert.equal(pasteLabel(terminalPaste('one', 7, 7)), '终端 · 第 7 行');
	const long = terminalPaste(Array.from({ length: 500 }, (_, at) => `line ${at + 1}`).join('\n'), 1, 500);
	assert.equal(long.split('\n').length, 401);
	assert.match(long, /^终端 · 第 101–500 行\nline 101\n/u);
	assert.equal(terminalLines('别的\n粘贴'), null);
	assert.equal(pasteLabel('a\nb\nc\n'), '已粘贴 3 行');
});

test('pictures: ← → round the gallery; zoom kept from fitted to 8×, the point under the pointer kept', () => {
	const gallery = { pictures: [{ src: 'a', alt: '' }, { src: 'b', alt: '' }, { src: 'c', alt: '' }], index: 0 };
	assert.equal(stepIn(gallery, -1), 2);
	assert.equal(stepIn({ ...gallery, index: 2 }, 1), 0);
	assert.equal(clampZoom(0.5), 1);
	assert.equal(clampZoom(20), MAX_ZOOM);
	assert.ok(wheelZoom(1, -100, 0, 800) > 1);
	assert.equal(wheelZoom(1, 100, 0, 800), 1);
	// At 1× scrolled 0, a point 100px in; at 2× it is 200px in: scrolled 100 to keep it under the pointer.
	assert.equal(anchoredScroll(0, 100, 1, 2), 100);
	assert.equal(anchoredScroll(100, 100, 2, 1), 0);
});
