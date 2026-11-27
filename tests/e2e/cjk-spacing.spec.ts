import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// 中英文之间加空格 (SiYuan's 优化排版): only when asked, from the page's ⋯; code and formulas left as they are; one ⌘Z.

test.beforeEach(() => resetFixture());

test('the page menu puts a space between Chinese and Latin words, not in code, not doubled; ⌘Z takes them all back', async ({ page }) => {
	appendToFixture('\n用B3LYP算了3个构象，`code中文A`和**粗体B3LYP**结尾，已有 ORCA 空格\n');
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '中英文之间加空格' }).click();
	await expect(page.getByText(/^加了 \d+ 处空格/u)).toBeVisible();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('\n用 B3LYP 算了 3 个构象，`code中文A`和**粗体 B3LYP** 结尾，已有 ORCA 空格\n');

	await editor(page).getByText('结尾，已有').click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor(page).getByText(/^用B3LYP算了3个构象/u)).toBeVisible();
});
