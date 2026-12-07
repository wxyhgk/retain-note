import { readFileSync } from 'node:fs';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture } from './retainnote.ts';

// A widget with nothing that runs (a table, cards: no script, no on…=, no javascript:) is drawn in the page, in a
// shadow root, not in a frame: its words the article's (selectable, in its font), its look its own, light or dark as
// the page. Its links and form never take the page anywhere. One with a script stays in its frame, in the page's font.

const STATIC = readFileSync(new URL('./fixtures/widget-static.html', import.meta.url), 'utf8').trim();

test.beforeEach(() => resetFixture());

async function drawnInThePage(page: Page, figure: Locator): Promise<void> {
	await page.context().route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>outside</title>outside' }));
	const view = figure.locator('.note-widget-static');
	const words = view.locator('#words');
	await expect(words).toHaveText('静态的表格 Static table');
	await expect(figure.locator('iframe')).toHaveCount(0);

	// Its words in the font of the text around it.
	const font = await figure.evaluate((element) => getComputedStyle(element.parentElement!).fontFamily);
	expect(await words.evaluate((element) => getComputedStyle(element).fontFamily)).toBe(font);
	// Its own look: :root's variable (on its host), its own background, the notes' tokens.
	await expect(view.locator('.accent')).toHaveCSS('color', 'rgb(10, 120, 60)');
	await expect(view.locator('.own-bg')).toHaveCSS('background-color', 'rgb(255, 250, 200)');
	await expect(view.locator('.card')).toHaveCSS('border-top-color', 'rgb(0, 0, 0)');
	const ink = () => page.evaluate(() => `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--gray-dark').trim().split(/[\s,]+/u).join(', ')})`);
	await expect(view.locator('.card')).toHaveCSS('color', await ink());

	// Selectable, as the article's words.
	await words.selectText();
	expect(await page.evaluate(() => String(getSelection()))).toContain('静态的表格');

	// Links: `#`, the page's addresses, nothing (the page's address and hash as they were); a place in it, scrolled to.
	const where = page.url();
	await figure.evaluate((element) => element.scrollIntoView({ block: 'start' }));
	for (const id of ['hash', 'sub', 'query']) await view.locator(`#${id}`).click();
	await page.waitForTimeout(300);
	expect(page.url()).toBe(where);
	expect(await page.evaluate(() => location.hash)).toBe('');
	await expect(view.locator('#far-section')).not.toBeInViewport();
	await view.locator('#far').click();
	await expect(view.locator('#far-section')).toBeInViewport();
	expect(page.url()).toBe(where);
	// A web page: opened outside.
	const popup = page.waitForEvent('popup');
	await view.locator('#web').click();
	await (await popup).waitForURL('https://example.com/static-link');
	// The form: sent nowhere.
	await view.locator('input[name="n"]').fill('5');
	await view.locator('#send').click();
	await page.waitForTimeout(300);
	expect(page.url()).toBe(where);
	await expect(view.locator('input[name="n"]')).toHaveValue('5');

	// Dark: its own dark rule (html[data-theme] → its host), the notes' tokens with the page's.
	await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	await expect(view.locator('.card')).toHaveCSS('border-top-color', 'rgb(200, 200, 200)');
	await expect(view.locator('.card')).toHaveCSS('color', await ink());
	await expect(view.locator('.own-bg')).toHaveCSS('background-color', 'rgb(255, 250, 200)');
}

test('in an article: a widget with nothing that runs is drawn in the page, as its words', async ({ page }) => {
	appendToFixture(`\n\n\`\`\`widget title="静态"\n${STATIC}\n\`\`\`\n`);
	await openRetainNote(page);
	const figure = editor(page).locator('figure.note-widget').last();
	await figure.scrollIntoViewIfNeeded();
	await drawnInThePage(page, figure);
});

test('in an answer: a widget with nothing that runs is drawn in the page, as its words', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await expect(pane.locator('.ai-effort')).toBeVisible();
	await pane.locator('.ai-input .ProseMirror').fill('静态模块');
	await pane.locator('.ai-input .ProseMirror').press('Enter');
	const figure = pane.locator('figure.note-widget').first();
	await expect(figure.locator('.note-widget-static')).toBeVisible();
	await drawnInThePage(page, figure);
	// Shown large: in the page too, filling its room.
	await figure.hover();
	await figure.locator('.note-widget-expand').click();
	const dialog = page.locator('dialog.note-widget-dialog[open]');
	await expect(dialog.locator('.note-widget-static #words')).toHaveText('静态的表格 Static table');
	await expect(dialog.locator('iframe')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(figure.locator('.note-widget-static #words')).toHaveText('静态的表格 Static table');
});

test('a widget with a script stays in its frame, in the page’s font, light or dark as the page', async ({ page }) => {
	appendToFixture('\n\n```widget title="有脚本"\n<p id="out">…</p><script>document.querySelector("#out").textContent = "Script ran 跑了";</script>\n```\n');
	await openRetainNote(page);
	const frame = editor(page).locator('iframe.note-widget-frame').last();
	await frame.scrollIntoViewIfNeeded();
	const widget = page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1');
	await expect(widget.locator('#out')).toHaveText('Script ran 跑了');
	const font = await frame.evaluate((element) => getComputedStyle(element).fontFamily);
	expect(font).toContain('Inter');
	await expect(widget.locator('body')).toHaveCSS('font-family', font);
	// The page's own font file, sent it (the frame has no origin to fetch it with).
	await expect.poll(() => widget.locator('body').evaluate(async () => {
		await document.fonts.ready;
		return [...document.fonts].some((face) => face.family.replace(/"/gu, '') === 'Inter Variable' && face.status === 'loaded');
	})).toBe(true);
	// No scrollbar of its own, and as the page, light or dark (else the frame is drawn opaque).
	await expect(widget.locator('html')).toHaveCSS('overflow-y', 'hidden');
	await expect(widget.locator('html')).toHaveCSS('color-scheme', 'light');
	await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	await expect(frame).toHaveCSS('color-scheme', 'dark');
	await expect(widget.locator('html')).toHaveCSS('color-scheme', 'dark');
});
