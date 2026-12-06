import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import remarkLinkMentions from '@blog/markdown/plugins/remark-link-mentions.mjs';
import { MENTION_TITLE, mentionMarkdown } from '../link-mention.ts';

test('a mention is written as a plain link titled `mention`: the site’s name till the page’s title is read', () => {
	assert.equal(MENTION_TITLE, 'mention');
	assert.equal(mentionMarkdown('https://www.example.com/a?b=1'), '[example.com](https://www.example.com/a?b=1 "mention")');
	assert.equal(mentionMarkdown('https://example.com/a_(b)'), '[example.com](<https://example.com/a_(b)> "mention")');
});

test('other Markdown programs read it as the link it is; written back as it was', () => {
	const source = '见 [Example Domain](https://example.com/ "mention") 的说明。\n';
	const tree = unified().use(remarkParse).parse(source) as unknown as { children: Array<{ children: Array<{ type: string; url?: string; title?: string }> }> };
	const link = tree.children[0]!.children[1]!;
	assert.deepEqual({ type: link.type, url: link.url, title: link.title }, { type: 'link', url: 'https://example.com/', title: 'mention' });
	assert.equal(unified().use(remarkStringify).stringify(tree as never), source);
});

test('the blog draws it as a link classed link-mention, without the title that marks it', async () => {
	const html = String(await unified().use(remarkParse).use(remarkLinkMentions).use(remarkRehype).use(rehypeStringify).process('见 [Example](https://example.com/ "mention") 和 [别的](https://a.org/ "标题")。'));
	assert.equal(html, '<p>见 <a href="https://example.com/" class="link-mention">Example</a> 和 <a href="https://a.org/" title="标题">别的</a>。</p>');
});
