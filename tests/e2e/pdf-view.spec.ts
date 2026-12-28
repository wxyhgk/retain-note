import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import { appendToFixture, blockSheet, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, saveStatus, slug, workIn, writeArticle, writeFixtureFile } from './retainnote.ts';
import { makePdf } from './fixtures/make-pdf.mjs';

// A PDF shown in the article (editor/pdf-view.ts): its line stays a link, its title says it is shown and how large. The
// tests' browser (chrome-headless-shell) has no PDF reader: what is round it, its frame and what it asks for are
// tried here, not the reader's own pages. (With E2E_CHROME_CHANNEL=chrome the reader opens too.)

test.beforeEach(async ({ page }) => {
	resetFixture();
	await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => true }));
});

const PLAIN = '[论文全文](./assets/paper.pdf)';
const card = (page: Page): Locator => editor(page).locator('p.pm-file-card[data-file-kind="pdf"]').last();
const tool = (page: Page, name: string): Locator => card(page).getByRole('button', { name, exact: true });
const frame = (page: Page): Locator => card(page).locator('.file-pdf-frame iframe');

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n');
}

async function drag(page: Page, handle: Locator, dx: number, dy: number): Promise<void> {
	await handle.scrollIntoViewIfNeeded();
	const box = (await handle.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 });
	await page.mouse.up();
}

test('a PDF is its name till it is shown: by its button or its menu, one step to undo; the file keeps a link', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	appendToFixture(`\n${PLAIN}\n\n后面一段。\n`);
	await openRetainNote(page);
	await card(page).scrollIntoViewIfNeeded();
	await expect(frame(page)).toHaveCount(0);
	await tool(page, '直接看 PDF').click();
	await expect(frame(page)).toHaveAttribute('src', `/api/retainnote/articles/${slug}/files/assets/paper.pdf#view=FitH&navpanes=0`);
	await expect(card(page)).toContainText('论文全文');
	expect(await save(page)).toContain('[论文全文](./assets/paper.pdf "view=inline")');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(frame(page)).toHaveCount(0);
	expect(await save(page)).toContain(`${PLAIN}\n`);

	// From the block's menu, and back.
	await card(page).click({ button: 'right', position: { x: 8, y: 8 } });
	await page.locator('.milkdown-block-menu').getByText('直接看 PDF', { exact: true }).click();
	await expect(frame(page)).toHaveCount(1);
	await tool(page, '只显示文件名').click();
	await expect(frame(page)).toHaveCount(0);
	expect(await save(page)).toContain(`${PLAIN}\n`);
	// Its name opens it as before.
	await card(page).getByText('论文全文').click();
	await expect(blockSheet(page).locator('iframe.file-preview-frame')).toBeVisible();
});

test('the wheel scrolls the article over it till it is let in; dragged to its size, its frame not loaded again', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	appendToFixture(`\n[论文全文](./assets/paper.pdf "view=inline")\n\n${'后面一段。\n\n'.repeat(40)}`);
	await openRetainNote(page);
	await card(page).scrollIntoViewIfNeeded();
	await expect(frame(page)).toHaveCount(1);
	const box = card(page).locator('.file-pdf-box');
	const middle = (await frame(page).boundingBox())!;
	await page.mouse.move(middle.x + 60, middle.y + 60);
	await page.mouse.wheel(0, 200);
	await expect.poll(async () => (await frame(page).boundingBox())!.y).toBeLessThan(middle.y - 100);

	// A click at rest selects it (Tab then goes to its button); what is pressed in it opens nothing.
	await card(page).locator('.block-stage-shield').click({ position: { x: 30, y: 120 } });
	await expect(blockSheet(page)).toHaveCount(0);
	await page.keyboard.press('Tab');
	await expect(box.getByRole('button', { name: '点击操作' })).toBeFocused();
	await workIn(box);
	await expect(card(page).locator('.block-stage')).toHaveClass(/is-entered/u);
	await editor(page).locator('p', { hasText: '后面一段' }).first().click();
	await expect(card(page).locator('.block-stage')).not.toHaveClass(/is-entered/u);

	await frame(page).evaluate((element) => Object.assign(element, { kept: true }));
	const same = () => frame(page).evaluate((element) => (element as unknown as { kept?: boolean }).kept === true);
	await drag(page, card(page).locator('.block-stage-handle.is-bottom'), 0, -200);
	const height = Math.round((await card(page).locator('.file-pdf-frame').boundingBox())!.height);
	expect(Math.abs(height - 440)).toBeLessThan(3);
	expect(await save(page)).toContain(`(./assets/paper.pdf "view=inline height=${height}")`);
	await drag(page, card(page).locator('.block-stage-handle.is-right'), -80, 0);
	expect(await save(page)).toMatch(/"view=inline height=\d+ width=\d+%"/u);
	expect(await same()).toBe(true);
	await page.keyboard.press('ControlOrMeta+z');
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => Math.round((await card(page).locator('.file-pdf-frame').boundingBox())!.height)).toBe(640);
	expect(await same()).toBe(true);
	expect(await save(page)).toContain('(./assets/paper.pdf "view=inline")');
});

test('the keys beside it and in its name: ⌫ after it selects it first, its name is typed in with its frame kept', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	appendToFixture('\n前面一段。\n\n[论文全文](./assets/paper.pdf "view=inline")\n\n后面一段。\n');
	await openRetainNote(page);
	await card(page).scrollIntoViewIfNeeded();
	await expect(frame(page)).toHaveCount(1);
	await frame(page).evaluate((element) => Object.assign(element, { kept: true }));
	await editor(page).getByText('前面一段。', { exact: true }).click();
	await page.keyboard.press('End');
	for (let at = 0; at < 3; at += 1) await page.keyboard.press('ArrowRight');
	await page.keyboard.type('新');
	await expect(card(page).locator('a')).toHaveText('论文新全文');
	expect(await frame(page).evaluate((element) => (element as unknown as { kept?: boolean }).kept)).toBe(true);
	await editor(page).getByText('后面一段。', { exact: true }).click();
	await page.keyboard.press('Home');
	await page.keyboard.press('Backspace');
	await expect(card(page)).toHaveCount(1);
	await page.keyboard.press('Backspace');
	await expect(editor(page).locator('p.pm-file-card')).toHaveCount(0);
	expect(await save(page)).toMatch(/前面一段。\n\n后面一段。\n/u);
});

test('dropped in it is its name; in a page beside, read only, its own file is shown and nothing changes it', async ({ page }) => {
	const other = 'pdf-view-other';
	try {
		writeArticle(other, `---\ntitle: '旁边的论文'\ndescription: ''\npubDate: '2026-12-28'\ntags: []\ndraft: true\n---\n\n[只在旁边](./assets/only-here.pdf "view=inline height=300")\n`);
		mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, other, 'assets'), { recursive: true });
		writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, other, 'assets', 'only-here.pdf'), makePdf());
		await openRetainNote(page);
		const text = editor(page).getByText('结尾段落。', { exact: true });
		await text.scrollIntoViewIfNeeded();
		const box = (await text.boundingBox())!;
		await page.evaluate(({ x, y, body }) => {
			const transfer = new DataTransfer();
			transfer.items.add(new File([body], 'dropped.pdf', { type: 'application/pdf' }));
			document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
		}, { x: box.x + box.width - 2, y: box.y + box.height / 2, body: makePdf() });
		await expect(card(page)).toContainText('dropped.pdf');
		await expect(tool(page, '直接看 PDF')).toHaveCount(1);
		await expect(frame(page)).toHaveCount(0);

		await page.locator('.page-item', { has: page.locator('.page-title', { hasText: '旁边的论文' }) }).locator('.page-row').click({ button: 'right' });
		await page.getByRole('menuitem', { name: '在旁边打开' }).click();
		const beside = page.locator('.side-article-editor p.pm-file-card');
		await expect(beside.locator('iframe')).toHaveAttribute('src', new RegExp(`/${other}/files/assets/only-here\\.pdf#`, 'u'));
		await expect(beside.getByRole('button', { name: '只显示文件名' })).toBeHidden();
		await expect(beside.locator('.block-stage-handle.is-bottom')).toBeHidden();
	} finally {
		removeArticle(other);
	}
});

test('read only near the screen', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	appendToFixture(`\n${'前面一段。\n\n'.repeat(120)}[论文全文](./assets/paper.pdf "view=inline")\n`);
	const asked: string[] = [];
	page.on('request', (request) => request.url().includes('/files/assets/paper.pdf') && asked.push(request.url()));
	await openRetainNote(page);
	await page.waitForTimeout(500);
	expect(asked).toEqual([]);
	await card(page).scrollIntoViewIfNeeded();
	await expect(frame(page)).toHaveCount(1);
	expect(asked.length).toBeGreaterThan(0);
});

test('one that cannot be shown says why, its link still there; tried again once it can', async ({ page }) => {
	writeFixtureFile('assets/empty.pdf', '');
	writeFixtureFile('assets/broken.pdf', '<p>没有登录</p>');
	appendToFixture(['gone', 'empty', 'broken'].map((name) => `\n[${name}](./assets/${name}.pdf "view=inline")\n`).join(''));
	await openRetainNote(page);
	const of = (name: string) => editor(page).locator('p.pm-file-card').filter({ has: page.locator('a', { hasText: name }) });
	for (const [name, words] of [['gone', '找不到文件 ./assets/gone.pdf'], ['empty', '文件是空的'], ['broken', '这个文件不是 PDF，或者已经损坏。']] as const) {
		await of(name).scrollIntoViewIfNeeded();
		await expect(of(name).locator('.pm-pdf-note')).toHaveText(words);
		await expect(of(name).locator('iframe')).toHaveCount(0);
		await expect(of(name).locator('a')).toHaveText(name);
	}
	writeFixtureFile('assets/gone.pdf', makePdf());
	await of('gone').getByRole('button', { name: '重试' }).click();
	await expect(of('gone').locator('iframe')).toHaveCount(1);
});

test('another site’s is read here and shown as a PDF, never framed at its address', async ({ page }) => {
	const cors = { 'access-control-allow-origin': '*' };
	await page.route('https://papers.example/**', (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === '/good.pdf') return route.fulfill({ headers: cors, contentType: 'application/pdf', body: makePdf() });
		if (pathname === '/page.pdf') return route.fulfill({ headers: cors, contentType: 'text/html', body: '<script>top.location = "/"</script>' });
		// As a site without CORS answers: the browser says no more than this.
		return route.abort();
	});
	appendToFixture(['good', 'page', 'closed'].map((name) => `\n[${name}](https://papers.example/${name}.pdf "view=inline")\n`).join(''));
	await openRetainNote(page);
	const of = (name: string) => editor(page).locator('p.pm-file-card').filter({ has: page.locator('a', { hasText: name }) });
	await of('good').scrollIntoViewIfNeeded();
	await expect(of('good').locator('iframe')).toHaveAttribute('src', /^blob:/u);
	await of('page').scrollIntoViewIfNeeded();
	await expect(of('page').locator('.pm-pdf-note')).toHaveText('这个文件不是 PDF，或者已经损坏。');
	await of('closed').scrollIntoViewIfNeeded();
	await expect(of('closed').locator('.pm-pdf-note')).toContainText('它不让别的页面读这个 PDF');
});

test('a phone has the link and says so', async ({ browser, baseURL }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	appendToFixture('\n[论文全文](./assets/paper.pdf "view=inline")\n');
	const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	await openRetainNote(page);
	await card(page).scrollIntoViewIfNeeded();
	await expect(card(page).locator('.pm-pdf-note')).toContainText('不能在页面里显示 PDF');
	await expect(frame(page)).toHaveCount(0);
	await context.close();
});

test('on the blog: shown under its card on a computer; the card alone on a phone and on paper', async ({ page, browser }) => {
	writeFixtureFile('assets/paper.pdf', makePdf());
	const { remarkPlugins, rehypePlugins } = markdownPlugins();
	const drawn = await unified().use(remarkParse).use(remarkPlugins as never).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins as never).use(rehypeStringify)
		.process(new VFile({ value: '[论文全文](./assets/paper.pdf "view=inline height=500 width=80%")', path: join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md') }));
	await openRetainNote(page);
	const css = await page.evaluate(() => [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).filter((text) => /file-(?:card|pdf)/u.test(text) && !/crepe-host/u.test(text)).join('\n'));
	const put = async (at: Page) => {
		const asked: string[] = [];
		await at.route('**/*', (route) => {
			asked.push(route.request().url());
			return route.request().url().endsWith('/post') ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><style>${css}</style><main style="width:800px;max-width:100%">${drawn}</main>` }) : route.fulfill({ body: '' });
		});
		await at.goto('https://blog.example/post');
		return asked;
	};
	const computer = await browser.newPage();
	const asked = await put(computer);
	const box = (await computer.locator('.file-pdf-frame').boundingBox())!;
	expect(Math.round(box.height)).toBe(500);
	expect(asked.some((url) => url.endsWith('/article-assets/retainnote-fixture/assets/paper.pdf'))).toBe(true);
	await computer.emulateMedia({ media: 'print' });
	await expect(computer.locator('.file-pdf')).toBeHidden();
	await expect(computer.getByRole('link', { name: '论文全文' })).toBeVisible();
	await computer.close();

	const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
	const phoneAsked = await put(phone);
	await expect(phone.locator('.file-pdf')).toBeHidden();
	await expect(phone.getByRole('link', { name: '论文全文' })).toBeVisible();
	expect(phoneAsked).toHaveLength(1);
	await phone.close();
});
