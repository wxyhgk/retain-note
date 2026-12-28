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

import { pdfView, webPdf, withPdfView } from '../files/pdf-view.mjs';
import { markdownPlugins } from '../pipeline.mjs';

const { remarkPlugins, rehypePlugins } = markdownPlugins();

test('how a PDF is shown, in its link’s title: read, written, and the title’s own words kept', () => {
	assert.equal(pdfView(null), null);
	assert.equal(pdfView('补充材料 height=400'), null);
	assert.deepEqual(pdfView('view=inline'), { height: null, width: null });
	assert.deepEqual(pdfView('view=inline height=480 width=60%'), { height: 480, width: 60 });
	assert.deepEqual(pdfView('view=inline height=9 width=300%'), { height: null, width: null });
	assert.equal(withPdfView(null, { height: null, width: null }), 'view=inline');
	assert.equal(withPdfView('view=inline height=480 width=60%', { height: 500, width: null }), 'view=inline height=500');
	assert.equal(withPdfView('view=inline height=480', null), null);
	assert.equal(withPdfView('补充材料', { height: 480, width: 60 }), '补充材料 view=inline height=480 width=60%');
	assert.equal(withPdfView('补充材料 view=inline height=480 width=60%', null), '补充材料');
});

test('another site’s PDF: http(s), by its name or arXiv’s', () => {
	for (const url of ['https://a.org/x.pdf', 'http://a.org/X.PDF?v=1#p2', 'https://arxiv.org/pdf/1706.03762']) assert.ok(webPdf(url), url);
	for (const url of ['./assets/x.pdf', 'file:///x.pdf', 'javascript:x.pdf', 'https://u:p@a.org/x.pdf', 'https://a.org/x', 'https://a.org/?f=x.pdf', 'https://arxiv.org/abs/1']) assert.ok(!webPdf(url), url);
});

/** An article in a folder with these files, rendered as the blog renders it. */
async function render(t: { after: (fn: () => void) => void }, markdown: string, files: Record<string, string>) {
	const root = mkdtempSync(join(tmpdir(), 'office-cards-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const folder = join(root, 'group-meeting');
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(folder, path, '..'), { recursive: true });
		writeFileSync(join(folder, path), text);
	}
	mkdirSync(folder, { recursive: true });
	// The pipeline's plugin lists are typed for Astro's options, which unified does not know.
	const file = await unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process(new VFile({ value: markdown, path: join(folder, 'index.md') }));
	return { html: String(file), messages: file.messages.map((message) => [message.ruleId, message.reason]) };
}

test('on the blog: shown under its card when its link says so; otherwise, missing or of another site, the card alone', async (t) => {
	const { html, messages } = await render(
		t,
		[
			'[论文](./assets/paper.pdf "view=inline height=480 width=60%")',
			'[名字](./assets/paper.pdf)',
			'[没有了](./assets/gone.pdf "view=inline")',
			'[外面的](https://a.org/x.pdf "view=inline")',
			'[网页](https://a.org/x "view=inline")',
			'见 [句子里的](./assets/paper.pdf "view=inline")。',
			'[脚本](./assets/opt.py "view=inline")',
		].join('\n\n'),
		{ 'assets/paper.pdf': '%PDF-1.4', 'assets/opt.py': '1' },
	);
	const address = '/article-assets/group-meeting/assets/paper.pdf';
	assert.ok(html.includes(`<div class="file-card is-shown" data-file-kind="pdf"><div class="file-card-info"><a class="file-card-name" href="${address}" download="paper.pdf">论文</a><span class="file-card-meta">PDF · 8 B</span></div><div class="file-pdf" style="--pdf-height: 480px; --pdf-width: 60%"><div class="file-pdf-box"><div class="file-pdf-frame"><iframe src="${address}#view=FitH&#x26;navpanes=0" title="论文" loading="lazy"></iframe></div></div></div></div>`), html);
	assert.equal(html.match(/<iframe/gu)?.length, 1);
	assert.ok(html.includes('<a class="file-card-name" href="https://a.org/x.pdf">外面的</a><span class="file-card-meta">PDF · a.org</span>'), html);
	assert.ok(html.includes('<a href="https://a.org/x" title="view=inline">网页</a>'), html);
	assert.ok(html.includes(`<a href="${address}" class="file-link" data-file-kind="pdf">句子里的</a>`), html);
	assert.deepEqual(messages.filter(([rule]) => rule === 'missing-file'), [['missing-file', '找不到文件 ./assets/gone.pdf']]);
});
