import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { buildBlocks } from '@blog/kernel/testing.mjs';

import * as mermaid from '../../../plugins/mermaid/build.mjs';
import { codeCaption, takesCaption, withCodeCaption } from '../code-files/captions.mjs';
import { markdownPlugins } from '../pipeline.mjs';

const render = async (markdown: string) => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(mermaid) });
	return String(await unified().use(remarkParse).use(remarkPlugins as never).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins as never).use(rehypeStringify).process(markdown));
};

test('a caption is written on the fence’s line beside what is there, and taken out again', () => {
	assert.equal(withCodeCaption('', '收敛曲线'), 'caption="收敛曲线"');
	assert.equal(withCodeCaption('title="a b.py" wrap', ' 两  步 '), 'title="a b.py" wrap caption="两 步"');
	assert.equal(withCodeCaption('caption="旧" view=both', '新'), 'caption="新" view=both');
	assert.equal(withCodeCaption('caption="旧" view=both', ''), 'view=both');
	assert.equal(codeCaption('title="a" caption="能量 = 3"'), '能量 = 3');
	assert.equal(codeCaption('title="a"'), '');
});

test('any words come back as they were typed, through the file too; only both kinds of quotes at once change', () => {
	for (const words of ['说 "x"', "it's", 'a ` b', 'C:\\dir\\n $& $1', '&amp; <b>', 'a=b']) {
		const meta = withCodeCaption('wrap', words);
		assert.equal(codeCaption(meta), words);
		const file = unified().use(remarkStringify).stringify({ type: 'root', children: [{ type: 'code', lang: 'py', meta, value: 'x' }] });
		assert.equal(codeCaption((unified().use(remarkParse).parse(file).children[0] as { meta: string }).meta), words);
	}
	assert.equal(codeCaption(withCodeCaption('', `"a" isn't`)), '”a” isn\'t');
});

test('code and diagrams take one, the other plugins’ blocks do not', () => {
	assert.ok(takesCaption('python', ['mermaid', 'smiles']));
	assert.ok(takesCaption('', ['mermaid']));
	assert.ok(takesCaption('mermaid', ['mermaid']));
	for (const language of ['smiles', 'database', 'math']) assert.ok(!takesCaption(language, ['smiles']));
});

test('the blog puts it under the block, a code file’s frame and a diagram’s code as they were; one without is left alone', async () => {
	const code = await render('```python caption="A < B"\nx = 1\n```');
	assert.match(code, /^<figure class="captioned-code"><pre>.*<\/pre><figcaption class="code-caption">A &#x3C; B<\/figcaption><\/figure>$/su);
	assert.match(await render('```orca title="w.inp" caption="输入"\n! B3LYP\n```'), /^<figure class="captioned-code"><figure class="code-file.*<\/figure><figcaption class="code-caption">输入<\/figcaption><\/figure>$/su);
	assert.match(await render('```mermaid caption="流程"\nflowchart LR\n```'), /^<figure class="captioned-code"><pre><code[^>]*data-mermaid="picture".*<figcaption class="code-caption">流程/su);
	assert.doesNotMatch(await render('```python\nx = 1\n```'), /figure/u);
});
