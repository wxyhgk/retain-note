import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import * as embedBuild from '../build.mjs';
import { embedHeight, embedProblem, embedsWell, embedTarget, parseEmbed, privateHost, writeEmbed } from '../embed.mjs';

test('an address is a frame of its page, a site’s player or embed, or the browser’s player for a file', () => {
	assert.deepEqual(embedTarget('https://example.com/map'), { kind: 'iframe', src: 'https://example.com/map', provider: 'page', ratio: false });
	assert.deepEqual(embedTarget(' https://cdn.example.com/talk.MP3?x=1 '), { kind: 'audio', src: 'https://cdn.example.com/talk.MP3?x=1', provider: 'file', ratio: false });
	assert.deepEqual(embedTarget('https://cdn.example.com/a/clip.webm'), { kind: 'video', src: 'https://cdn.example.com/a/clip.webm', provider: 'file', ratio: false });
	assert.equal(embedTarget('https://www.figma.com/design/AbC123/Home?node-id=1-2')?.src, `https://www.figma.com/embed?embed_host=retainnote&url=${encodeURIComponent('https://www.figma.com/design/AbC123/Home?node-id=1-2')}`);
	assert.equal(embedTarget('https://codepen.io/someone/pen/xyzAB')?.src, 'https://codepen.io/someone/embed/xyzAB?default-tab=result');
	assert.deepEqual(embedTarget('https://vimeo.com/76979871'), { kind: 'iframe', src: 'https://player.vimeo.com/video/76979871', provider: 'vimeo', ratio: true });
	assert.equal(embedTarget('https://www.loom.com/share/abc-123')?.src, 'https://www.loom.com/embed/abc-123');
	// B 站 and YouTube as the video block reads them.
	assert.equal(embedTarget('https://youtu.be/dQw4w9WgXcQ?t=90')?.src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90');
	assert.equal(embedTarget('https://www.bilibili.com/video/BV1xx411c7mD')?.provider, 'bilibili');
});

test('what is no web address, or one of this machine or its network, is never embedded', () => {
	for (const address of ['', 'ftp://example.com/a', 'javascript:alert(1)', 'data:text/html,hi', './assets/a.mp4', 'example.com']) assert.equal(embedTarget(address), null, address);
	for (const address of [
		'http://localhost:4321/retainnote',
		'http://127.0.0.1:4321/',
		'http://2130706433/',
		'http://[::1]:4321/',
		'http://192.168.1.20/',
		'http://10.0.0.5/',
		'http://172.20.1.1/',
		'http://169.254.169.254/latest',
		'https://mac.tail1234.ts.net:4343/retainnote',
		'http://100.100.1.2/',
		'http://printer.local/',
		'http://intranet/',
		'https://user:pass@example.com/',
	]) {
		assert.equal(embedTarget(address), null, address);
	}
	assert.equal(privateHost('example.com'), false);
	assert.equal(privateHost('[fd00::1]'), true);
	assert.match(embedProblem({ url: 'http://localhost:4321/', height: '', width: '', caption: '' }), /本机和内网/u);
	assert.match(embedProblem({ url: 'ftp://x', height: '', width: '', caption: '' }), /http\(s\)/u);
	assert.equal(embedProblem({ url: 'https://example.com', height: '', width: '', caption: '' }), '');
});

test('only files and sites’ embeds are offered first; any page after a bookmark', () => {
	assert.equal(embedsWell('https://example.com/a.mp3'), true);
	assert.equal(embedsWell('https://www.figma.com/file/AbC/x'), true);
	assert.equal(embedsWell('https://example.com/'), false);
	assert.equal(embedsWell('https://youtu.be/dQw4w9WgXcQ'), false);
});

test('the fence: its address, then its height and caption, read and written alike', () => {
	const text = 'https://example.com/map\nheight: 480\ncaption: 地图';
	assert.deepEqual(parseEmbed(text), { url: 'https://example.com/map', height: '480', width: '', caption: '地图' });
	assert.equal(writeEmbed(parseEmbed(text)), text);
	const narrow = 'https://example.com/map\nheight: 480\nwidth: 60%';
	assert.equal(parseEmbed(narrow).width, '60%');
	assert.equal(writeEmbed(parseEmbed(narrow)), narrow);
	assert.equal(writeEmbed({ url: ' https://example.com ', caption: '两\n行' }), 'https://example.com\ncaption: 两 行');
	assert.equal(embedHeight('480'), 480);
	assert.equal(embedHeight('480px'), 480);
	assert.equal(embedHeight('50'), 0);
	assert.equal(embedHeight('auto'), 0);
});

test('the blog draws a sandboxed frame, the player, or says what is wrong', async () => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(embedBuild) });
	const render = async (markdown: string) => {
		const file = await unified()
			.use(remarkParse)
			.use(remarkPlugins as never)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(rehypePlugins as never)
			.use(rehypeStringify)
			.process(new VFile({ value: markdown }));
		return { html: String(file), messages: file.messages.map((message) => `${message.ruleId}: ${message.reason}`) };
	};
	const page = await render('```embed\nhttps://example.com/map\nheight: 500\n```\n');
	assert.match(page.html, /<iframe src="https:\/\/example\.com\/map"/u);
	assert.match(page.html, /sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation"/u);
	assert.doesNotMatch(page.html, /allow-top-navigation/u);
	assert.match(page.html, /style="height: 500px"/u);
	assert.deepEqual(page.messages, []);
	assert.match((await render('```embed\nhttps://example.com/map\nwidth: 60%\n```\n')).html, /<figure class="note-embed is-iframe"[^>]* style="width: 60%"/u);
	const audio = await render('```embed\nhttps://example.com/a.mp3\ncaption: 录音\n```\n');
	assert.match(audio.html, /<audio src="https:\/\/example\.com\/a\.mp3" controls/u);
	assert.match(audio.html, /<figcaption>录音<\/figcaption>/u);
	const local = await render('```embed\nhttp://127.0.0.1:4321/retainnote\n```\n');
	assert.doesNotMatch(local.html, /<iframe/u);
	assert.equal(local.messages.length, 1);
	assert.match(local.messages[0]!, /^embed-url: /u);
});
