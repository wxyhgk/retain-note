import { expect, test, type Page } from '@playwright/test';

import { blockSheet, closeSheet, openRetainNote, resetFixture, sheetTab } from './retainnote.ts';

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

test('what was pasted at length, a chip: opened, all of it changed (完成); put back in the input as words (放回输入框)', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await aiInput(page).click();
	await page.keyboard.type('看看这段：');
	const lines = Array.from({ length: 12 }, (_, at) => `第 ${at + 1} 行`);
	await paste(page, lines.join('\n'));
	const chip = page.locator('#side-ai .ai-paste-chip');
	await expect(chip).toContainText('已粘贴 12 行');
	// Opened: all of it, to change; a line taken out, 完成.
	await chip.getByRole('button', { name: '看和改粘贴的内容' }).click();
	const text = page.getByRole('textbox', { name: '粘贴的内容' });
	await expect(text).toHaveValue(lines.join('\n'));
	await text.fill(lines.slice(0, 11).join('\n'));
	await page.getByRole('button', { name: '完成' }).click();
	await expect(chip).toContainText('已粘贴 11 行');
	// Put back in the input, after what was typed: no chip.
	await chip.getByRole('button', { name: '看和改粘贴的内容' }).click();
	await page.getByRole('button', { name: '放回输入框' }).click();
	await expect(chip).toHaveCount(0);
	await expect(aiInput(page)).toContainText('看看这段：');
	await expect(aiInput(page)).toContainText('第 11 行');
	await expect(aiInput(page)).not.toContainText('第 12 行');
});

test('a molecule in what is said to the AI: 插入 › SMILES, drawn as in an article (its sheet), said as its fence', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await aiInput(page).click();
	await page.keyboard.type('这个分子是什么：');
	// The chemistry plugin's blocks, once it has started (the input made again with them, as it is not typed in).
	await page.locator('#crepe-editor .ProseMirror').click();
	const insert = pane.getByRole('button', { name: '插入' });
	await expect(insert).toBeVisible();
	await insert.click();
	await page.locator('.ai-menu [role="menuitem"]', { hasText: 'SMILES' }).first().click();
	// Its sheet, as in an article: written in 源码.
	await sheetTab(page, '源码').click();
	await blockSheet(page).locator('.science-sheet-source').fill('CCO');
	await closeSheet(page);
	await expect(aiInput(page).locator('.science-block-preview svg')).toBeVisible();
	await expect(aiInput(page)).toContainText('这个分子是什么：');
	// Said as its fence: what the AI is told.
	const told = page.waitForRequest((request) => request.url().endsWith('/prompt') && request.method() === 'POST');
	// Words typed with it selected (as its sheet left it) go after it, not over it.
	await page.keyboard.type('？');
	await expect(aiInput(page).locator('.science-block-preview svg')).toBeVisible();
	await expect(aiInput(page)).toContainText('？');
	// Enter: said (not the molecule opened again).
	await page.keyboard.press('Enter');
	const body = JSON.parse((await told).postData() ?? '{}') as { text: string };
	expect(body.text).toContain('这个分子是什么：');
	expect(body.text).toMatch(/```smiles\nCCO\n```/u);
});
