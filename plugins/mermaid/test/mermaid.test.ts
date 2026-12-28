import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import { failure } from '@blog/ui/mermaid-render.ts';
import * as mermaid from '../build.mjs';
import { diagramTitle, diagramView, sourceLine, withDiagramView } from '../mermaid.mjs';

describe('how a diagram is shown, in its fence', () => {
	test('its picture unless the fence says otherwise; anything else written there is kept', () => {
		assert.deepEqual([null, '', 'title="a"', 'view=code', 'title="a" view=both', 'view=other'].map(diagramView), ['picture', 'picture', 'picture', 'code', 'both', 'picture']);
		assert.equal(withDiagramView('', 'code'), 'view=code');
		assert.equal(withDiagramView('title="a b" view=code', 'both'), 'title="a b" view=both');
		assert.equal(withDiagramView('title="a b" view=both', 'picture'), 'title="a b"');
		assert.equal(withDiagramView('title="a b"', 'picture'), 'title="a b"');
	});

	test('its name: accTitle, or title in its front matter', () => {
		assert.equal(diagramTitle('flowchart LR\n  accTitle: 投稿流程\n  A --> B'), '投稿流程');
		assert.equal(diagramTitle('---\ntitle: "合成路线"\n---\nflowchart LR'), '合成路线');
		assert.equal(diagramTitle('gantt\n  title 计划'), '');
	});
});

describe('where a mistake is', () => {
	// The lines as Mermaid 12.4.1 counted them.
	test('the author’s line, past what Mermaid takes out before it counts', () => {
		assert.deepEqual(sourceLine('flowchart LR\n  A --> B\n  B -> C\n C --> D', 3), { line: 3, text: 'B -> C' });
		assert.deepEqual(sourceLine('%% c\n\n%% d\n%%{init: {"theme":"dark"}}%%\nflowchart LR\n\n  %% hi\n  A --> B\n  B -> C\n C --> D', 3), { line: 9, text: 'B -> C' });
		assert.deepEqual(sourceLine('---\ntitle: x\n---\nflowchart LR\n  A --> B\n  B -> C\n C --> D', 3), { line: 6, text: 'B -> C' });
		assert.deepEqual(sourceLine('flowchart LR\r\n  A --> B\r\n  B -> C', 3), { line: 3, text: 'B -> C' });
	});

	test('not past the end: the last line that says something', () => {
		assert.deepEqual(sourceLine('flowchart LR\n  A --> B\n  subgraph x\n  C-->D\n\n', 5), { line: 4, text: 'C-->D' });
		assert.deepEqual(sourceLine('x', 7), { line: 1, text: 'x' });
	});

	test('read from Mermaid’s errors: where the token began, else the line it says', () => {
		const jison = Object.assign(new Error('Parse error on line 4:\n…'), { hash: { loc: { first_line: 2 } } });
		assert.equal(failure(jison).line, 2);
		assert.equal(failure(new Error("Parsing failed:  Parse error on line 3, column 6: Expecting token of type ':' but found `2`.")).line, 3);
		assert.deepEqual(failure(new Error('Invalid date:a1')), { error: 'Invalid date:a1' });
	});
});

test('the blog’s page keeps the code, and says how it is shown', async () => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(mermaid) });
	const html = async (markdown: string) => String(await unified().use(remarkParse).use(remarkPlugins as never).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins as never).use(rehypeStringify).process(markdown));
	assert.equal(await html('```mermaid\nflowchart LR\n  A --> B\n```'), '<pre><code class="language-mermaid" data-mermaid="picture">flowchart LR\n  A --> B\n</code></pre>');
	assert.match(await html('<b>x</b>\n\n```mermaid view=both\nA\n```'), /<code class="language-mermaid" data-mermaid="both">/u);
});
