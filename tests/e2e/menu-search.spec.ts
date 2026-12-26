import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// A long menu (the page's ⋯) has a field over it, as Notion's (shell/ContextMenu.tsx): an action found by its name, by
// pinyin too; short menus have none.

test.beforeEach(() => resetFixture());
const menu = (page: Page) => page.locator('.context-menu');
const items = (page: Page) => menu(page).getByRole('menuitem');

test('the page menu: typing finds an action, ↵ takes the first, ↑ ↓ go between the field and the items', async ({ page }, info) => {
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	const field = menu(page).getByRole('textbox', { name: '搜索操作' });
	await expect(field).toBeFocused();
	await page.screenshot({ path: info.outputPath('page-menu.png'), animations: 'disabled' });
	const all = await items(page).count();
	const width = (await menu(page).boundingBox())!.width;

	await page.keyboard.press('ArrowDown');
	await expect(items(page).first()).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(items(page).nth(1)).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(items(page).first()).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(field).toBeFocused();

	// The pointer over an item: what is typed still goes in the field.
	await items(page).nth(2).hover();
	await page.keyboard.type('lsbb');
	await expect(field).toHaveValue('lsbb');
	await expect(items(page).first()).toContainText('历史版本…');
	await page.screenshot({ path: info.outputPath('page-menu-found.png'), animations: 'disabled' });
	expect((await menu(page).boundingBox())!.width).toBeGreaterThanOrEqual(Math.min(width, 239));
	await field.fill('没有这样的操作');
	await expect(items(page)).toHaveCount(0);
	await expect(menu(page).getByRole('status')).toHaveText('没有找到');
	await page.keyboard.press('Enter');
	await expect(menu(page)).toBeVisible();
	await field.fill('');
	await expect(items(page)).toHaveCount(all);

	await field.fill('历史');
	await page.keyboard.press('Enter');
	await expect(menu(page)).toHaveCount(0);
	await expect(page.locator('#history-dialog')).toBeVisible();
	await page.keyboard.press('Escape');

	// Esc closes it, and the button has the keys again.
	await page.locator('#page-menu').press('Enter');
	await expect(field).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await expect(page.locator('#page-menu')).toBeFocused();
});

test('a short menu has no field, the keys on its first item', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#article-list .page-row').first().click({ button: 'right' });
	await expect(items(page).first()).toBeFocused();
	await expect(menu(page).getByRole('textbox')).toHaveCount(0);
});
