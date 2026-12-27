import { withFenceOption } from '@blog/markdown/widgets/fence-size.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import * as widget from '../build.mjs';
import { publicArticlePath, scopeWidgetCss, scopeWidgetSelector, staticWidgetShadow, unpinnedScripts, widgetDocument, widgetFile, widgetIsStatic, widgetLinkAction, widgetOptions, widgetReads } from '@blog/markdown/widgets/widgets.mjs';

const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(widget) });
const render = async (markdown: string, path?: string) => {
	// The pipeline's plugin lists are typed for Astro's options, which unified does not know.
	const file = await unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process(new VFile({ value: markdown, path }));
	return { html: String(file), messages: file.messages };
};

const WIDGET = '```widget title="Morse 势能" height=300\n<b id="x">hi</b>\n<script>document.querySelector("#x").textContent = "ok"</script>\n```\n';

test('a widget fence becomes a sandboxed frame showing its page, with its title under it', async () => {
	const { html } = await render(WIDGET);
	assert.match(html, /^<figure class="note-widget"><iframe class="note-widget-frame" sandbox="allow-scripts allow-forms" loading="lazy" title="Morse 势能" style="height:300px" srcdoc="/u);
	assert.match(html, /<\/iframe><figcaption>Morse 势能<\/figcaption><\/figure>$/u);
	assert.ok(!html.includes('data-widget'));
	// The page is all in srcdoc (quoted, so its tags are text there): the script runs in the frame, not in the article.
	const srcdoc = /srcdoc="([^"]*)"/u.exec(html)?.[1] ?? '';
	assert.match(srcdoc, /<script>document\.querySelector\(&#x22;#x&#x22;\)/u);
	assert.ok(!html.replace(srcdoc, '').includes('<script'));
});

test('a widget dragged to its size is drawn that size on the blog, and does not grow', async () => {
	const { html } = await render(WIDGET.replace('height=300', 'fixed-height=480 width=60%'));
	assert.match(html, /^<figure class="note-widget" style="width: 60%"><iframe [^>]*style="height:480px" data-fills="" data-fixed="480"/u);
});

test('with other HTML in the article, the widget keeps its page and a hand-written frame gets none', async () => {
	const { html } = await render(`Hi <sup>x</sup>\n\n${WIDGET}\n<iframe srcdoc="<script>alert(1)</script>"></iframe>\n`);
	assert.equal(html.match(/srcdoc=/gu)?.length, 1);
	assert.match(html, /<sup>x<\/sup>/u);
	assert.match(html, /<iframe><\/iframe>/u);
});

test('the frame’s page holds the tokens, the bridge and the source; a whole page keeps its own shape', () => {
	const page = widgetDocument('<p>hi</p>', { ink: '#37352f', muted: 'rgb(120, 119, 116)' });
	assert.match(page, /^<!doctype html><html><head><meta charset="utf-8">/u);
	assert.match(page, /:root \{ --ink: #37352f; --muted: rgb\(120, 119, 116\); \}/u);
	assert.match(page, /window\.note = note/u);
	assert.match(page, /<body><p>hi<\/p><\/body><\/html>$/u);
	const whole = widgetDocument('<html lang="zh"><head><title>t</title></head><body>b</body></html>');
	assert.match(whole, /^<html lang="zh"><head><meta charset="utf-8">.*<title>t<\/title>/su);
	assert.equal(whole.match(/<head/gu)?.length, 1);
});

test('what the frame is given: whether there is an AI to ask, what it told before; none on the blog', () => {
	assert.doesNotMatch(widgetDocument('<p>hi</p>'), /__noteGiven = /u);
	const given = widgetDocument('<p>hi</p>', {}, { canAsk: true, state: { a: 7, note: '</script><b>' } });
	assert.match(given, /window\.__noteGiven = \{"canAsk":true,"state":\{"a":7,"note":"\\u003c\/script>\\u003cb>"\}\};<\/script><script>/u);
	// Given before the bridge reads it.
	assert.ok(given.indexOf('__noteGiven =') < given.indexOf('window.note = note'));
});

test('a link in a widget never takes its frame anywhere: a place in it, a page opened outside, or nothing', () => {
	// The page around (a srcdoc reads relative addresses against it).
	const around = { base: 'http://localhost:4321/retainnote' };
	assert.deepEqual(widgetLinkAction('#', around), { type: 'fragment', id: '' });
	assert.deepEqual(widgetLinkAction('', around), { type: 'fragment', id: '' });
	assert.deepEqual(widgetLinkAction(null, around), { type: 'fragment', id: '' });
	assert.deepEqual(widgetLinkAction(' #results ', around), { type: 'fragment', id: 'results' });
	assert.deepEqual(widgetLinkAction('#%E7%BB%93%E6%9E%9C', around), { type: 'fragment', id: '结果' });
	assert.deepEqual(widgetLinkAction('#100%', around), { type: 'fragment', id: '100%' });
	// The page around's addresses: nothing.
	for (const href of ['?x=1', 'sub.html', './sub.html', '../x', '/retainnote', '/', 'about:blank', 'file:///etc/hosts', 'ftp://example.com/', 'data:text/html,<p>x', 'blob:http://localhost/1']) {
		assert.deepEqual(widgetLinkAction(href, around), { type: 'stay' }, href);
	}
	// Elsewhere: opened by the page around.
	assert.deepEqual(widgetLinkAction('https://example.com/a?b=1#c', around), { type: 'open', url: 'https://example.com/a?b=1#c' });
	assert.deepEqual(widgetLinkAction('HTTP://Example.com', around), { type: 'open', url: 'http://example.com/' });
	assert.deepEqual(widgetLinkAction('mailto:a@example.com', around), { type: 'open', url: 'mailto:a@example.com' });
	assert.deepEqual(widgetLinkAction('//example.com/x', around), { type: 'open', url: 'http://example.com/x' });
	assert.deepEqual(widgetLinkAction('\thttps://exa\nmple.com', around), { type: 'open', url: 'https://example.com/' });
	assert.deepEqual(widgetLinkAction('http://', around), { type: 'stay' });
	// Under the widget's own <base href>, a relative one is there.
	assert.deepEqual(widgetLinkAction('docs/a.html', { base: 'https://example.com/lib/', own: true }), { type: 'open', url: 'https://example.com/lib/docs/a.html' });
	assert.deepEqual(widgetLinkAction('#top', { base: 'https://example.com/lib/', own: true }), { type: 'fragment', id: 'top' });
	// Left to the browser: a script, a file made in the widget to download.
	assert.deepEqual(widgetLinkAction('javascript:void 0', around), { type: 'pass' });
	assert.deepEqual(widgetLinkAction(' JavaScript:go()', around), { type: 'pass' });
	assert.deepEqual(widgetLinkAction('blob:null/1234', { ...around, download: true }), { type: 'pass' });
	assert.deepEqual(widgetLinkAction('data:text/csv,a,b', { ...around, download: true }), { type: 'pass' });
	assert.deepEqual(widgetLinkAction('data.csv', { ...around, download: true }), { type: 'stay' });
	// The page around checks what it is asked to open the same way: a whole address of a page or a mail, nothing else.
	assert.equal(widgetLinkAction('https://example.com').type, 'open');
	assert.equal(widgetLinkAction('/retainnote').type, 'stay');
	assert.equal(widgetLinkAction('javascript:alert(1)').type, 'pass');
});

test('the bridge in the frame classifies links as widgetLinkAction does: the same function, put in as it is', () => {
	const page = widgetDocument('<a href="#">x</a>');
	assert.ok(page.includes(`const linkAction = ${widgetLinkAction};`));
	// The page's line numbers still count the widget's own (the head grew).
	const errorLine = /const LINES = (\d+);/u.exec(page)?.[1];
	assert.equal(Number(errorLine), page.slice(0, page.indexOf('<body>')).split('\n').length - 1);
});

test('a widget with nothing that runs is drawn in the page; one with a script, a handler, a javascript: address, in a frame', () => {
	for (const source of [
		'<table><tr><td>1</td></tr></table>',
		'<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style></head><body><p>hi</p></body></html>',
		'<details><summary>more</summary><p>JavaScript: a language; onclick= in words</p></details>',
		'<a href="https://example.com">x</a> <a href="#top">top</a> <form><input name="n"></form>',
		'<svg viewBox="0 0 10 10"><circle r="4" fill="var(--ink)"/></svg> <img src="img/plot.png" alt="">',
		'<p data-onion="1" class="online">on…= only as an attribute of its own</p>',
	]) assert.equal(widgetIsStatic(source), true, source);
	for (const source of [
		'<p>x</p><script>1</script>',
		'<SCRIPT src="x.js"></SCRIPT>',
		'<img src="x" onerror="alert(1)">',
		'<button ONCLICK = "go()">go</button>',
		'<svg><circle onload="x()"/></svg>',
		'<div/onmouseover="x()">',
		'<a href="javascript:void 0">x</a>',
		'<a href=" JavaScript:go()">x</a>',
		'<a href="j&#97;vascript&colon;go()">x</a>',
		'<a href="java&#x0A;script:go()">x</a>',
		'<svg><a xlink:href="javascript:go()">x</a></svg>',
		'<iframe src="https://example.com"></iframe>',
		'<object data="x.swf"></object>',
		'<embed src="x">',
		'<base href="https://example.com/">',
		'<meta http-equiv="refresh" content="0;url=/">',
	]) assert.equal(widgetIsStatic(source), false, source);
});

test('a static widget’s selectors read in its shadow root: html and :root its host, body what stands for it', () => {
	assert.equal(scopeWidgetSelector('html'), ':host');
	assert.equal(scopeWidgetSelector(':root'), ':host');
	assert.equal(scopeWidgetSelector('body'), '.note-widget-body');
	assert.equal(scopeWidgetSelector('html, body'), ':host, .note-widget-body');
	assert.equal(scopeWidgetSelector('html > body > .x'), ':host > .note-widget-body > .x');
	assert.equal(scopeWidgetSelector('html body p:first-child'), ':host .note-widget-body p:first-child');
	assert.equal(scopeWidgetSelector('html[data-theme="dark"] .card'), ':host([data-theme="dark"]) .card');
	assert.equal(scopeWidgetSelector(':root.dark:hover'), ':host(.dark:hover)');
	assert.equal(scopeWidgetSelector('html::before'), ':host::before');
	assert.equal(scopeWidgetSelector('body.wide::after'), '.note-widget-body.wide::after');
	assert.equal(scopeWidgetSelector('div:not(body) > p'), 'div:not(.note-widget-body) > p');
	// Not the words html, body elsewhere: a class, an id, an attribute's value, a longer name.
	assert.equal(scopeWidgetSelector('.body, #html, [title="body html"], bodyx, html-card, x-body'), '.body, #html, [title="body html"], bodyx, html-card, x-body');
	assert.equal(scopeWidgetSelector('table td'), 'table td');
});

test('a static widget’s stylesheet: its rules’ selectors read anew, in @media too; declarations and other at-rules as they are', () => {
	const css = [
		'/* body { here } */',
		':root { --accent: red; }',
		'html, body { margin: 0; background: #fff; }',
		'@media (prefers-color-scheme: dark) { body { background: #111; } html .x { color: white; } }',
		'@supports (display: grid) { @media (min-width: 1px) { body > div { display: grid; } } }',
		'@keyframes body { from { opacity: 0; } to { opacity: 1; } }',
		'@font-face { font-family: body; src: url("body.woff2"); }',
		'@import url("html.css");',
		'.card::after { content: "body { }"; }',
		'p { background: url(body.png); }',
	].join('\n');
	assert.equal(
		scopeWidgetCss(css),
		[
			'/* body { here } */',
			':host { --accent: red; }',
			':host, .note-widget-body { margin: 0; background: #fff; }',
			'@media (prefers-color-scheme: dark) { .note-widget-body { background: #111; } :host .x { color: white; } }',
			'@supports (display: grid) { @media (min-width: 1px) { .note-widget-body > div { display: grid; } } }',
			'@keyframes body { from { opacity: 0; } to { opacity: 1; } }',
			'@font-face { font-family: body; src: url("body.woff2"); }',
			'@import url("html.css");',
			'.card::after { content: "body { }"; }',
			'p { background: url(body.png); }',
		].join('\n'),
	);
});

test('a static widget’s shadow root: its own style, a whole page’s head styles and body, its body’s class and style kept', () => {
	const shadow = staticWidgetShadow(
		'<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>表</title><style>body { color: red }</style><link rel="stylesheet" href="https://cdn.example.com/a@1.0.0/a.css"><link rel="icon" href="x.png"></head>' +
			'<body class="wide" style="padding: 4px"><style>html .x { color: blue }</style><p class="x">hi</p></body></html>',
	);
	assert.match(shadow, /^<style>\n:host \{/u);
	assert.match(shadow, /<\/style><style>\.note-widget-body \{ color: red \}<\/style><link rel="stylesheet" href="https:\/\/cdn\.example\.com\/a@1\.0\.0\/a\.css"><div class="note-widget-body wide" style="padding: 4px"><style>:host \.x \{ color: blue \}<\/style><p class="x">hi<\/p><\/div>$/u);
	assert.doesNotMatch(shadow, /<title>|<meta|rel="icon"|<!doctype|<html|<head|<body/u);
	// A fragment: as it is, in what stands for <body>.
	assert.match(staticWidgetShadow('<table><tr><td>1</td></tr></table>'), /<div class="note-widget-body"><table><tr><td>1<\/td><\/tr><\/table><\/div>$/u);
});

test('the blog draws a static widget in the page, its shadow root declared; one with a script, in its frame', async () => {
	const { html } = await render('```widget title="表"\n<style>body { color: red }</style><table><tr><td>1</td></tr></table>\n```\n');
	assert.match(html, /^<figure class="note-widget"><div class="note-widget-static" role="group" aria-label="表"><template shadowrootmode="open"><style>/u);
	assert.match(html, /<div class="note-widget-body"><style>\.note-widget-body \{ color: red \}<\/style><table><tbody><tr><td>1<\/td><\/tr><\/tbody><\/table><\/div><\/template><\/div><figcaption>表<\/figcaption><\/figure>$/u);
	assert.ok(!html.includes('<iframe'));
	assert.ok(!html.includes('data-widget'));
	assert.match((await render(WIDGET)).html, /<iframe class="note-widget-frame"/u);
});

test('a frame is given the page’s light or dark from the start (its color-scheme as its frame’s)', () => {
	assert.match(widgetDocument('<p>hi</p>', {}, { theme: 'dark' }), /window\.__noteGiven = \{"canAsk":false,"state":null,"theme":"dark"\}/u);
	assert.doesNotMatch(widgetDocument('<p>hi</p>', {}, { theme: 'purple' as never }), /__noteGiven = /u);
	assert.match(widgetDocument('<p>hi</p>', { font: "'Inter Variable', sans-serif" }), /--font: 'Inter Variable', sans-serif;/u);
});

test('fence options', () => {
	assert.deepEqual(widgetOptions('title="势能 面" height=420'), { title: '势能 面', height: 420, fixedHeight: 0, width: 0 });
	assert.deepEqual(widgetOptions(''), { title: '', height: 240, fixedHeight: 0, width: 0 });
	assert.deepEqual(widgetOptions('fixed-height=480 width=60%'), { title: '', height: 240, fixedHeight: 480, width: 60 });
	assert.equal(withFenceOption('title="势能 面" width=60%', 'fixed-height', '480'), 'title="势能 面" width=60% fixed-height=480');
	assert.equal(withFenceOption('title="势能  面" width=60% height=300', 'width', '40%'), 'title="势能  面" width=40% height=300');
	assert.equal(withFenceOption('width=60% title="a"', 'width', ''), 'title="a"');
	assert.equal(withFenceOption('title="a"', 'width', ''), 'title="a"');
	assert.equal(widgetOptions('height=99999').height, 2000);
	assert.equal(widgetOptions('height=abc').height, 240);
});

test('scripts from elsewhere without a version are reported before publishing', async () => {
	assert.deepEqual(
		unpinnedScripts(
			[
				'<script src="https://cdn.jsdelivr.net/npm/plotly.js@2.35.2/dist/plotly.min.js"></script>',
				'<script src="https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js"></script>',
				'<script src="https://unpkg.com/three"></script>',
				"<script src='//cdn.example.com/lib.js'></script>",
				'<script src="./local.js"></script>',
			].join('\n'),
		),
		['https://unpkg.com/three', '//cdn.example.com/lib.js'],
	);
	const { messages } = await render('```widget\n<script src="https://unpkg.com/three"></script>\n```\n');
	assert.deepEqual(messages.map((message) => message.ruleId), ['widget-script']);
	assert.equal(messages[0].line, 1);
});

/** An article folder with these files, removed after the test. */
function articleWith(t: { after: (fn: () => void) => void }, files: Record<string, string>): string {
	const folder = mkdtempSync(join(tmpdir(), 'widget-article-'));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(folder, path, '..'), { recursive: true });
		writeFileSync(join(folder, path), text);
	}
	return join(folder, 'index.md');
}

test('a widget that is a file of the article is read in at build time', async (t) => {
	const index = articleWith(t, { 'assets/plot.html': '<p>来自文件</p><script>note.file("assets/opt.log")</script>', 'assets/opt.log': 'SCF Done' });
	const { html, messages } = await render('```widget title="图"\n@file ./assets/plot.html\n```\n', index);
	const srcdoc = /srcdoc="([^"]*)"/u.exec(html)?.[1] ?? '';
	assert.match(srcdoc, /<body><p>来自文件<\/p><script>note\.file/u);
	assert.deepEqual(messages, []);
});

test('a widget file that is not there, or a read of what is not published, is reported', async (t) => {
	const index = articleWith(t, { 'assets/reads.html': '<script>note.file("assets/gone.log"); note.file("ai/notes.md")</script>' });
	const missing = await render('```widget\n@file ./assets/nowhere.html\n```\n', index);
	// Said in the page (nothing in it runs: no frame).
	assert.match(missing.html, /<template shadowrootmode="open">.*找不到交互模块文件 \.\/assets\/nowhere\.html/su);
	assert.deepEqual(missing.messages.map((message) => message.ruleId), ['missing-file']);

	const reads = await render('```widget\n@file ./assets/reads.html\n```\n', index);
	assert.deepEqual(
		reads.messages.map((message) => [message.ruleId, message.reason]),
		[
			['widget-file', '交互模块读的 ./assets/gone.log 不存在'],
			['widget-file', '交互模块读的 ai/notes.md 不在页面的 img/ 或 assets/ 里，发布后读不到'],
		],
	);
});

test('which paths a widget may be and read', () => {
	assert.equal(widgetFile('@file ./assets/plot.html'), 'assets/plot.html');
	assert.equal(widgetFile('  @file assets/plot.html  \n'), 'assets/plot.html');
	assert.equal(widgetFile('<p>@file ./assets/plot.html</p>'), null);
	assert.equal(publicArticlePath('./assets/a/b.log'), 'assets/a/b.log');
	assert.equal(publicArticlePath('img/plot.png'), 'img/plot.png');
	assert.equal(publicArticlePath('ai/notes.md'), null);
	assert.equal(publicArticlePath('assets/../index.md'), null);
	assert.equal(publicArticlePath('../other/assets/x.log'), null);
	assert.equal(publicArticlePath('https://example.com/assets/x.log'), null);
	assert.deepEqual(widgetReads(`note.file('assets/a.log'); note.file("img/b.png"); note.file(\`assets/c.txt\`); note.file(name)`), ['assets/a.log', 'img/b.png', 'assets/c.txt']);
});
