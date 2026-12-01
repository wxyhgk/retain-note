import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, webkit } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, writeArticle, writeFixtureFile } from './retainnote.ts';

// The RetainNote's own kind on the clipboard in WebKit (the Mac app's): written by a copy there, and read from the HTML
// alone when the clipboard keeps only the standard types (as a pasteboard may). block-clipboard.spec.ts has the rest.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

const OTHER = 'clip-other-webkit';
test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle(OTHER));

test('blocks copied in WebKit carry the RetainNote’s own kind; from the HTML alone, pasted in another page, their files come along', async ({ page }) => {
	writeFixtureFile('assets/water.xyz', '3\nwater\nO 0 0 0\nH 0 0.757 0.586\nH 0 -0.757 0.586\n');
	appendToFixture('\n前一段。\n\n```xyz\n@file ./assets/water.xyz\n```\n\n后一段。\n');
	writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	await openRetainNote(page);
	await editor(page).getByText('前一段。', { exact: true }).click();
	await page.keyboard.press('End');
	for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
	await page.evaluate(() => {
		window.addEventListener('copy', (event) => {
			const data = event.clipboardData!;
			(window as { taken?: Record<string, string> }).taken = Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
		}, { once: true });
	});
	await page.keyboard.press('Meta+c');
	await expect.poll(() => page.evaluate(() => Boolean((window as { taken?: unknown }).taken))).toBe(true);
	const data = await page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
	expect(data['application/x-retainnote-blocks+json']).toContain('"from":"retainnote-fixture"');
	expect(data['text/html']).toContain('data-retainnote-blocks=');

	await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
	await expect(page.locator('#breadcrumb-title')).toHaveText('另一页');
	await editor(page).getByText('另一页的正文。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		clipboard.setData('text/html', data['text/html']!);
		clipboard.setData('text/plain', data['text/plain']!);
		document.querySelector('#crepe-editor .milkdown .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	await expect(editor(page).locator('.science-block')).toHaveCount(1);
	await page.keyboard.press('Meta+s');
	const other = () => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'index.md'), 'utf8');
	await expect.poll(other).toContain('```xyz\n@file ./assets/water.xyz\n```');
	expect(existsSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'water.xyz'))).toBe(true);
});
