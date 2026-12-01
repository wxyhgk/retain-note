import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, fixtureHas, openRetainNote, removeArticle, resetFixture, writeArticle, writeFixtureFile } from './retainnote.ts';

// Blocks copied from one page and pasted in another: the files they show (a PDF's card, a picture, a
// structure's `@file`) come along into that page's folder, as SiYuan's do between notebooks.

const OTHER = 'paste-other';
const inBlog = (...path: string[]) => join(process.env.RETAINNOTE_BLOG_DIR!, ...path);
const other = () => readFileSync(inBlog(OTHER, 'index.md'), 'utf8');
function writeOther(path: string, content: string | Buffer): void {
	mkdirSync(dirname(inBlog(OTHER, path)), { recursive: true });
	writeFileSync(inBlog(OTHER, path), content);
}

test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle(OTHER));

/** What the editor put on the clipboard for ⌘C, every kind of it (the test's browser cannot paste from the system's). */
async function copied(page: Page): Promise<Record<string, string>> {
	await page.evaluate(() => {
		window.addEventListener('copy', (event) => {
			const data = event.clipboardData!;
			(window as unknown as { taken: Record<string, string> }).taken = Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
		}, { once: true });
	});
	await page.keyboard.press('ControlOrMeta+c');
	return page.evaluate(() => (window as unknown as { taken: Record<string, string> }).taken);
}

async function pasteAll(page: Page, data: Record<string, string>): Promise<void> {
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
		document.querySelector('#crepe-editor .milkdown .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
}

test('a PDF’s card, a picture and a file block copied to another page: their files go with them, beside what is there', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', `%PDF-1.4\n${'x'.repeat(3000)}`);
	writeFixtureFile('img/plot.png', readFileSync(new URL('./fixtures/plot.png', import.meta.url)));
	appendToFixture('\n前一段。\n\n[论文全文](./assets/paper.pdf)\n\n![图](./img/plot.png)\n\n后面一段。\n');
	writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	// Another file of the same name there already: kept, the one coming in named beside it.
	writeOther('assets/paper.pdf', '%PDF-1.4\nother');
	await openRetainNote(page);
	await editor(page).getByText('前一段。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Shift+ArrowDown');
	await page.keyboard.press('Shift+ArrowDown');
	await page.keyboard.press('Shift+ArrowDown');
	const data = await copied(page);
	expect(JSON.parse(data['application/x-retainnote-blocks+json']!).from).toBe('retainnote-fixture');

	await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
	await expect(page.locator('#breadcrumb-title')).toHaveText('另一页');
	await editor(page).getByText('另一页的正文。', { exact: true }).click();
	await page.keyboard.press('End');
	await pasteAll(page, data);
	await expect(editor(page).locator('p.pm-file-card[data-file-kind="pdf"]')).toContainText('论文全文');
	await expect(editor(page).locator('img[alt="图"]')).toBeVisible();
	await expect.poll(() => (editor(page).locator('img[alt="图"]').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))).toBeGreaterThan(0);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(other).toContain('[论文全文](./assets/paper-1.pdf)');
	expect(other()).toContain('![图](./img/plot.png)');
	expect(readFileSync(inBlog(OTHER, 'assets/paper.pdf'), 'utf8')).toBe('%PDF-1.4\nother');
	expect(readFileSync(inBlog(OTHER, 'assets/paper-1.pdf'), 'utf8')).toMatch(/^%PDF-1\.4\nx{3000}$/u);
	expect(existsSync(inBlog(OTHER, 'img/plot.png'))).toBe(true);
	// Pasted again: the same files, not another copy of each.
	await pasteAll(page, data);
	await expect(editor(page).locator('p.pm-file-card[data-file-kind="pdf"]')).toHaveCount(2);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => other().match(/\(\.\/assets\/paper-1\.pdf\)/gu)?.length).toBe(2);
	expect(existsSync(inBlog(OTHER, 'assets/paper-2.pdf'))).toBe(false);
});

test('a structure’s `@file` block copied to another page: its file goes along; pasted on its own page, nothing is copied', async ({ page }) => {
	writeFixtureFile('assets/water.xyz', '3\nwater\nO 0 0 0\nH 0 0.757 0.586\nH 0 -0.757 0.586\n');
	appendToFixture('\n前一段。\n\n```xyz\n@file ./assets/water.xyz\n```\n\n后面一段。\n');
	writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	await openRetainNote(page);
	await editor(page).getByText('前一段。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Shift+ArrowDown');
	await page.keyboard.press('Shift+ArrowDown');
	const data = await copied(page);
	expect(data['text/html']).toContain('@file ./assets/water.xyz');
	// Pasted on the page it is from: as any paste, its files where they are.
	await editor(page).getByText('后面一段。', { exact: true }).click();
	await pasteAll(page, data);
	await page.waitForTimeout(300);
	expect(fixtureHas('assets/water-1.xyz')).toBe(false);
	// A structure pasted alone on a line opens to be looked at.
	if (await page.locator('dialog.block-sheet[open]').isVisible()) await page.keyboard.press('Escape');
	await expect(page.locator('dialog.block-sheet[open]')).toHaveCount(0);
	await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
	await expect(page.locator('#breadcrumb-title')).toHaveText('另一页');
	await editor(page).getByText('另一页的正文。', { exact: true }).click();
	await page.keyboard.press('End');
	await pasteAll(page, data);
	await expect.poll(() => existsSync(inBlog(OTHER, 'assets/water.xyz'))).toBe(true);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(other).toContain('@file ./assets/water.xyz');
});
