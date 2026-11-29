import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// Typing in the RetainNote: the article's editor and the AI panel's input, as one types in Notion or Google Docs.

const aiInput = (page: Page) => page.locator('#side-ai .ai-input .ProseMirror');

test.beforeEach(async ({ context }) => {
	resetFixture();
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
});

async function paste(page: Page, text: string): Promise<void> {
	await page.evaluate((words) => navigator.clipboard.writeText(words), text);
	await page.keyboard.press('ControlOrMeta+v');
}

test('a link pasted, then words typed after it: they are words, not the link’s (the AI’s input and the article)', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await aiInput(page).click();
	await paste(page, 'https://example.com/b');
	await expect(aiInput(page).locator('a')).toHaveText('https://example.com/b');
	await page.keyboard.type(' 接着打字');
	await expect(aiInput(page)).toHaveText('https://example.com/b 接着打字');
	await expect(aiInput(page).locator('a')).toHaveText('https://example.com/b');

	// The article's editor: the same.
	const paragraph = page.locator('#crepe-editor .ProseMirror > p').first();
	await paragraph.click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await paste(page, 'https://example.com/c');
	await page.keyboard.type('后面的字');
	const line = page.locator('#crepe-editor .ProseMirror p', { hasText: 'https://example.com/c' });
	await expect(line.locator('a')).toHaveText('https://example.com/c');
	await expect(line).toHaveText('https://example.com/c后面的字');
});

test('the AI’s input made larger for a long piece and smaller again; small once it is sent', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await aiInput(page).click();
	await page.keyboard.type('第一行');
	await page.keyboard.press('Shift+Enter');
	await page.keyboard.type('第二行');
	const box = page.locator('#side-ai .ai-input-editor');
	const small = (await box.boundingBox())!.height;
	await page.locator('#side-ai').getByRole('button', { name: '展开输入框' }).click();
	await expect.poll(async () => (await box.boundingBox())!.height).toBeGreaterThan(small + 200);
	// The caret still in it: typing goes on.
	await page.keyboard.type('，第三句');
	await expect(aiInput(page)).toContainText('第二行，第三句');
	if (process.env.E2E_WELCOME_SHOTS) await page.locator('#side-ai').screenshot({ path: `${process.env.E2E_WELCOME_SHOTS}/input-expanded.png` });
	await page.locator('#side-ai').getByRole('button', { name: '收起输入框' }).click();
	await expect.poll(async () => (await box.boundingBox())!.height).toBeLessThan(small + 20);
	// Larger again, then sent: small.
	await page.locator('#side-ai').getByRole('button', { name: '展开输入框' }).click();
	await aiInput(page).press('Enter');
	await expect(aiInput(page)).toHaveText('');
	await expect(page.locator('#side-ai').getByRole('button', { name: '展开输入框' })).toHaveAttribute('aria-pressed', 'false');
});
