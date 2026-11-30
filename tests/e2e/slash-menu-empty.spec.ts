import { expect, test, type Page } from '@playwright/test';

import { editor, openRetainNote, resetFixture } from './retainnote.ts';

// The slash menu when nothing answers what is typed after `/`: it stays open and says so, rather than going away
// silently. Going away let the next Esc reach the editor, which selected the whole block, and the ⌫ after it
// deleted the paragraph the `/…` was typed after.

test.beforeEach(() => resetFixture());

const menu = (page: Page) => page.locator('.milkdown-slash-menu');
const empty = (page: Page) => menu(page).locator('.menu-empty');
const shownItems = (page: Page) => menu(page).locator('.menu-groups [data-index] .menu-item-label');
const blockRange = (page: Page) => editor(page).locator('.pm-block-range');
const lastLine = (page: Page) => editor(page).locator('p', { hasText: '结尾段落' });

/** The caret after the fixture's last paragraph's words (`结尾段落。`). */
async function atEnd(page: Page): Promise<void> {
	await openRetainNote(page);
	await lastLine(page).click();
	await page.keyboard.press('End');
}

test('nothing found: the menu says so, nothing in it to pick; deleting back to a search that finds brings the list back', async ({ page }) => {
	await atEnd(page);
	await page.keyboard.type('/bt');
	await expect(shownItems(page).first()).toHaveText('标题 1');
	await page.keyboard.type('qq');
	await expect(empty(page)).toHaveText('没有找到「btqq」');
	await expect(menu(page).locator('[data-index]')).toHaveCount(0);
	for (let index = 0; index < 2; index += 1) await page.keyboard.press('Backspace');
	await expect(empty(page)).toHaveCount(0);
	await expect(shownItems(page).first()).toHaveText('标题 1');
});

test('Esc with nothing found closes the menu only: the `/…` stays, the block is not selected, ⌫ then deletes one character', async ({ page }) => {
	await atEnd(page);
	await page.keyboard.type('/没有这种块');
	await expect(empty(page)).toHaveText('没有找到「没有这种块」');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await expect(blockRange(page)).toHaveCount(0);
	await expect(lastLine(page)).toHaveText('结尾段落。/没有这种块');
	await page.keyboard.press('Backspace');
	await expect(lastLine(page)).toHaveText('结尾段落。/没有这种');
	// The caret where it was, and the menu closed till `/` is typed again.
	await page.keyboard.type('X');
	await expect(lastLine(page)).toHaveText('结尾段落。/没有这种X');
	await page.waitForTimeout(100);
	await expect(menu(page)).toBeHidden();
	// With no menu open, Esc selects the block, as before.
	await page.keyboard.press('Escape');
	await expect(blockRange(page)).toHaveText(['结尾段落。/没有这种X']);
});

test('Esc with the list shown closes the menu only, too', async ({ page }) => {
	await atEnd(page);
	await page.keyboard.type('/bt');
	await expect(shownItems(page).first()).toHaveText('标题 1');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await expect(blockRange(page)).toHaveCount(0);
	await page.keyboard.press('Backspace');
	await expect(lastLine(page)).toHaveText('结尾段落。/b');
});

test('nothing found, then a space or Enter: writing, as with the menu closed', async ({ page }) => {
	await atEnd(page);
	await page.keyboard.type('/没有这种块');
	await expect(empty(page)).toBeVisible();
	await page.keyboard.type(' 的说法');
	await expect(menu(page)).toBeHidden();
	await expect(lastLine(page)).toHaveText('结尾段落。/没有这种块 的说法');

	await page.keyboard.press('Enter');
	await page.keyboard.type('/没有这种块');
	await expect(empty(page)).toBeVisible();
	// Enter is the editor's: a new line, the words kept.
	await page.keyboard.press('Enter');
	await expect(menu(page)).toBeHidden();
	await expect(editor(page).locator('p', { hasText: /^\/没有这种块$/u })).toHaveCount(1);
});
