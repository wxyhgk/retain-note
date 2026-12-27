import { readFileSync } from 'node:fs';

import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture } from './retainnote.ts';

// A widget's page is a srcdoc: `#`, `?x=1`, `sub.html` are read against the page around it, the RetainNote, which then
// loaded in the frame. Its links and forms never take the frame anywhere now: a place in it is scrolled to, a web page
// opened outside, a form handled by its own script; what gets past that (`location.href = …`) is shown again.

const LINKS = readFileSync(new URL('./fixtures/widget-links.html', import.meta.url), 'utf8').trim();

test.beforeEach(() => resetFixture());

/** Where the frame is: its own page (about:srcdoc), or somewhere it went. */
async function frameUrl(frame: Locator): Promise<string> {
	return (await (await frame.elementHandle())!.contentFrame())!.url();
}

async function staysOnItsPage(page: Page, frame: Locator, widget: FrameLocator): Promise<void> {
	await page.context().route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>outside</title>outside' }));
	await expect(widget.locator('#out')).toHaveText('链接');
	// Typed in: still there after each click, the widget was not loaded again.
	const typed = widget.locator('input[name="n"]');
	await typed.fill('5');
	const far = widget.locator('#far-section');
	// As tall as the widget; its top on screen (an answer is shown from its end), the place far below.
	await expect.poll(async () => (await frame.boundingBox())?.height ?? 0).toBeGreaterThan(1600);
	await expect(async () => {
		await frame.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		await expect(far).not.toBeInViewport({ timeout: 1000 });
	}).toPass();

	// Links to the page around: nothing (they loaded the RetainNote in the frame).
	for (const id of ['hash', 'query', 'sub', 'root']) await widget.locator(`#${id}`).click();
	// Its own handler had it (return false): not scrolled to the place it names either.
	await widget.locator('#tab').click();
	await expect(widget.locator('#out')).toHaveText('标签 2');
	await page.waitForTimeout(500);
	expect(await frameUrl(frame)).toBe('about:srcdoc');
	await expect(typed).toHaveValue('5');
	await expect(far).not.toBeInViewport();

	// A form: its own handler, nowhere sent.
	await widget.locator('#send').click();
	await expect(widget.locator('#out')).toHaveText('算了 5');
	await page.waitForTimeout(300);
	expect(await frameUrl(frame)).toBe('about:srcdoc');
	await expect(typed).toHaveValue('5');

	// A web page: opened outside (a new tab here), not in the frame.
	const popup = page.waitForEvent('popup');
	await widget.locator('#web').click();
	await (await popup).waitForURL('https://example.com/widget-link');
	expect(await frameUrl(frame)).toBe('about:srcdoc');
	await expect(typed).toHaveValue('5');

	// A place in it: scrolled to (the page around, the frame being as tall as the widget).
	await widget.locator('#far').click();
	await expect(far).toBeInViewport();
	expect(await frameUrl(frame)).toBe('about:srcdoc');
	await expect(typed).toHaveValue('5');

	// Gone all the same, by its script: shown again, not the RetainNote in it.
	await widget.locator('#leave').click();
	await expect(typed).toHaveValue('3');
	await expect(widget.locator('#out')).toHaveText('链接');
	await page.waitForTimeout(500);
	expect(await frameUrl(frame)).toBe('about:srcdoc');
	await expect(widget.locator('#crepe-editor')).toHaveCount(0);
	await expect(widget.locator('#out')).toHaveText('链接');
}

test('in an article: a widget’s links and form never take its frame anywhere', async ({ page }) => {
	appendToFixture(`\n\n\`\`\`widget title="链接"\n${LINKS}\n\`\`\`\n`);
	await openRetainNote(page);
	const frame = editor(page).locator('iframe.note-widget-frame').last();
	await frame.scrollIntoViewIfNeeded();
	await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
	await staysOnItsPage(page, frame, page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1'));
});

test('in an answer: a widget’s links and form never take its frame anywhere', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await expect(pane.locator('.ai-effort')).toBeVisible();
	await pane.locator('.ai-input .ProseMirror').fill('链接模块');
	await pane.locator('.ai-input .ProseMirror').press('Enter');
	const frame = pane.locator('figure.note-widget iframe.note-widget-frame').first();
	await expect(frame).toBeVisible();
	// As an answer ends, the conversation takes its row out and in again for up to a second or two (its widget begun anew each
	// time, what was typed in it gone): till the frame is the same one for a second.
	await expect(async () => {
		const now = await frame.elementHandle({ timeout: 1000 });
		await page.waitForTimeout(1000);
		expect(await now!.evaluate((element) => element.isConnected)).toBe(true);
	}).toPass({ timeout: 20_000 });
	await staysOnItsPage(page, frame, page.frameLocator('#side-ai figure.note-widget iframe.note-widget-frame >> nth=0'));
});
