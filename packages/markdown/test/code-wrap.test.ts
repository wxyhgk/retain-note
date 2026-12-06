import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { parseFenceMeta, withFenceFlag } from '../code-files/highlight.mjs';
import remarkCodeFiles from '../plugins/remark-code-files.mjs';
import { articleSyntax, parseArticle } from '../syntax.mjs';

// A code block's 换行 (the editor's toggle): a bare `wrap` after the language on the fence's line, as `open` and
// `fold` are. Other Markdown apps take the first word for the language and leave the rest, so the block reads as it
// did; read and written back, the fence stays as written.

type Code = { type: string; lang?: string | null; meta?: string | null };

test('`wrap` after the language is read as the block’s flag; inside a quoted value it is not', () => {
	assert.equal(parseFenceMeta('wrap').wrap, true);
	assert.equal(parseFenceMeta('title="opt.py" wrap').wrap, true);
	assert.equal(parseFenceMeta('title="wrap"').wrap, false);
	assert.equal(parseFenceMeta('').wrap, false);
	assert.equal(parseFenceMeta(null).wrap, false);
});

test('the flag put in and taken out, the rest of the meta as written', () => {
	assert.equal(withFenceFlag('', 'wrap', true), 'wrap');
	assert.equal(withFenceFlag('title="a b.py" lines=3-9', 'wrap', true), 'title="a b.py" lines=3-9 wrap');
	// Put in twice: once.
	assert.equal(withFenceFlag('wrap', 'wrap', true), 'wrap');
	assert.equal(withFenceFlag('wrap', 'wrap', false), '');
	assert.equal(withFenceFlag('title="x.py" wrap open', 'wrap', false), 'title="x.py" open');
	assert.equal(withFenceFlag('WRAP title="wrap"', 'wrap', false), 'title="wrap"');
	// A value that only looks like it is kept.
	assert.equal(withFenceFlag('title="wrap"', 'wrap', false), 'title="wrap"');
	assert.equal(withFenceFlag('wrapped', 'wrap', false), 'wrapped');
});

test('a fence with `wrap` read as the blog and the RetainNote read it: the language first, the flag its meta', () => {
	const tree = parseArticle('```python wrap\nprint(1)\n```\n\n```text title="a.log" wrap\nx\n```\n') as unknown as { children: Code[] };
	assert.deepEqual(tree.children.map(({ lang, meta }) => ({ lang, meta })), [
		{ lang: 'python', meta: 'wrap' },
		{ lang: 'text', meta: 'title="a.log" wrap' },
	]);
});

test('written back as it was read (the editor writes a fence through the same mdast)', () => {
	const writer = unified().use(remarkParse).use(articleSyntax).use(remarkStringify);
	for (const source of ['```python wrap\nprint("a long line")\n```\n', '```text wrap\nplain\n```\n', '```py title="opt.py" wrap\nx = 1\n```\n']) {
		assert.equal(String(writer.processSync(source)), source);
	}
	// Taken out in the editor: the fence as it was before.
	const code = { type: 'code', lang: 'python', meta: withFenceFlag('wrap', 'wrap', false) || null, value: 'x' };
	assert.equal(writer.stringify({ type: 'root', children: [code] } as never), '```python\nx\n```\n');
});

test('on the blog, a block with `wrap` has its lines wrapped; one without is left to Shiki as before', () => {
	const html = (source: string) =>
		String(unified().use(remarkParse).use(articleSyntax).use(remarkCodeFiles).use(remarkRehype).use(rehypeStringify).processSync(source));
	const wrapped = html('```python wrap\nprint(1)\n```\n');
	assert.match(wrapped, /<figure class="code-file is-bare is-wrapped" data-language="python"><pre><code class="language-python">print\(1\)/u);
	assert.equal(html('```python\nprint(1)\n```\n'), '<pre><code class="language-python">print(1)\n</code></pre>');
	// A code file's own frame (```output) says so too.
	assert.match(html('```output wrap\nSCF Done\n```\n'), /<figure class="code-file is-wrapped"/u);
});
