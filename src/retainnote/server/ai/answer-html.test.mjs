import assert from 'node:assert/strict';
import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import test from 'node:test';

import { renderAnswerHtml } from './answer-html.mjs';

function elements(node, output = []) {
	if (node.type === 'element') output.push(node);
	for (const child of node.children ?? []) elements(child, output);
	return output;
}

test('renders display blocks, fold keys, code copy data, safe plugin fallback and localized tables', () => {
	const html = renderAnswerHtml([
		'## Result',
		'',
		'1. First step',
		'1. Second step',
		'',
		'```widget height=800',
		'<button>untrusted</button>',
		'```',
		'',
		'```js title=sample',
		'return 42',
		'```',
		'',
		'| Column | Value |',
		'| --- | --- |',
		'| Long note | A sufficiently long value that should wrap within its cell |',
	].join('\n'), { htmlVersion: 'r1.rules-test.hash-test', macrosHash: 'macro-hash' });

	assert.match(html, /data-rn-answer=""/u);
	assert.match(html, /data-rn-html-version="r1\.rules-test\.hash-test"/u);
	assert.match(html, /data-fold-key="h0"/u);
	assert.match(html, /<ol start="2">/u);
	assert.match(html, /class="ai-preview" data-rn-block="plugin" data-rn-lang="widget"/u);
	assert.match(html, /min-height: 600px/u);
	assert.match(html, /data-rn-fallback=""/u);
	assert.match(html, /&#x3C;button>untrusted&#x3C;\/button>/u);
	assert.ok(elements(fromHtmlIsomorphic(html, { fragment: true })).filter((node) => node.tagName === 'button').every((node) => node.properties.className?.includes('ai-block-handle') || node.properties.className?.includes('ai-copy')));
	assert.match(html, /class="ai-copy" data-copy="return 42"/u);
	assert.match(html, /class="ai-table" data-rn-block="table"/u);
	assert.match(html, /class="is-long"/u);
});

test('drops raw HTML tags and unsafe URI schemes before emitting HTML', () => {
	const html = renderAnswerHtml('Unsafe link [unsafe](javascript:alert(1)) and safe link [safe](https://example.com)', { htmlVersion: 'v1' });
	const links = elements(fromHtmlIsomorphic(html, { fragment: true })).filter((node) => node.tagName === 'a');
	assert.equal(links.some((node) => String(node.properties.href ?? '').startsWith('javascript:')), false);
	assert.ok(links.some((node) => node.properties.href === 'https://example.com' && node.properties.target === '_blank'));
});

test('removes raw HTML constructs without changing the neighboring Markdown prose', () => {
	const html = renderAnswerHtml('Before <script>run()</script> after **bold**', { htmlVersion: 'v1' });
	assert.match(html, /Before run\(\) after <strong>bold<\/strong>/u);
	const nodes = elements(fromHtmlIsomorphic(html, { fragment: true }));
	assert.equal(nodes.some((node) => node.tagName === 'script'), false);
});

test('renders shared footnotes once with unique cross-block references', () => {
	const html = renderAnswerHtml('First[^note]\n\nSecond[^note]\n\n[^note]: One shared footnote', { answerId: 'chat-item-1', htmlVersion: 'v1' });

	assert.equal((html.match(/<section data-footnotes(?:\s|>)/gu) ?? []).length, 1);
	const prefix = html.match(/id="(user-content-[\da-f]+-\d+-)fnref-note"/u)?.[1];
	assert.ok(prefix);
	assert.equal((html.match(new RegExp(`id="${prefix}fnref-note(?:-2)?"`, 'gu')) ?? []).length, 2);
	assert.equal((html.match(new RegExp(`id="${prefix}fn-note"`, 'gu')) ?? []).length, 1);
	assert.ok(html.includes(`href="#${prefix}fn-note"`));
	assert.match(html, /One shared footnote/u);
});

test('uses the supplied page index for article links and citation chips', () => {
	const html = renderAnswerHtml('See [the note](/blog/cache-notes/) and `cache-notes/index.md`.\n\nCitation [cache-notes#L3-L5].', {
		htmlVersion: 'v1',
		pages: [{ slug: 'cache-notes', title: 'Cache notes', icon: '📄' }],
	});
	assert.equal((html.match(/class="ai-page-link"/gu) ?? []).length, 2);
	assert.match(html, /data-page="cache-notes" data-rn-page=""/u);
	assert.match(html, /class="ai-cite" data-cite="cache-notes" data-from="3" data-to="5"/u);
});

test('renders formulas with copied macro state, a bounded size and original TeX fallback', () => {
	const macros = { '\\Ha': '\\hat{H}' };
	const html = renderAnswerHtml('$\\Ha$ and $\\rule{100em}{1em}$', { htmlVersion: 'v1', macros, macrosHash: 'macros-v1' });
	macros['\\Ha'] = 'poison';
	assert.match(html, /data-rn-macros="macros-v1"/u);
	assert.ok(html.includes('data-tex="\\Ha"'));
	assert.match(html, /border-right-width:64em/u);
	assert.doesNotMatch(html, /border-right-width:100em/u);
});
