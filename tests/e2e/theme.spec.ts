import { expect, test } from '@playwright/test';

import { openSettings, openRetainNote, resetFixture } from './retainnote.ts';

// 外观: light, dark, or the system's, followed as it changes (common/theme.ts); kept as the blog keeps it.

const theme = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.dataset.theme);

test.beforeEach(() => resetFixture());

test('设置 › 外观: dark at once and after a reload; the system’s followed as it changes; ⌘K switches', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await openRetainNote(page);
	expect(await theme(page)).toBe('light');
	const settings = await openSettings(page, 'theme');
	await settings.locator('[data-theme-choice="dark"]').click();
	await expect.poll(() => theme(page)).toBe('dark');
	await expect(settings.locator('[data-theme-choice="dark"]')).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await page.reload();
	await expect(page.locator('#crepe-editor .milkdown .ProseMirror')).toBeVisible();
	expect(await theme(page)).toBe('dark');

	await (await openSettings(page, 'theme')).locator('[data-theme-choice="system"]').click();
	await expect.poll(() => theme(page)).toBe('light');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(() => theme(page)).toBe('dark');
	await page.emulateMedia({ colorScheme: 'light' });
	await expect.poll(() => theme(page)).toBe('light');
	await page.keyboard.press('Escape');

	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>暗色');
	await page.locator('#quick-find-dialog .quick-find-item', { hasText: '切换亮色 / 暗色' }).click();
	await expect.poll(() => theme(page)).toBe('dark');
	if (process.env.THEME_SHOT) {
		await page.waitForTimeout(1000);
		await page.screenshot({ path: process.env.THEME_SHOT });
	}
	await (await openSettings(page, 'theme')).locator('[data-theme-choice="system"]').click();
	await expect.poll(() => theme(page)).toBe('light');
});

test('设置 › 外观 › 正文字号: the article’s words larger at once and after a reload, the rest of the window as it was', async ({ page }) => {
	await openRetainNote(page);
	const words = page.locator('#crepe-editor .milkdown .ProseMirror');
	const size = (locator: import('@playwright/test').Locator) => locator.evaluate((element) => getComputedStyle(element).fontSize);
	expect(await size(words)).toBe('16px');
	const sidebar = await size(page.locator('body'));
	const settings = await openSettings(page, 'theme');
	await expect(settings.locator('[data-text-size="16"]')).toHaveAttribute('aria-checked', 'true');
	await settings.locator('[data-text-size="18"]').click();
	await expect.poll(() => size(words)).toBe('18px');
	expect(await size(page.locator('body'))).toBe(sidebar);
	await page.keyboard.press('Escape');
	await page.reload();
	await expect(words).toBeVisible();
	expect(await size(words)).toBe('18px');
	await (await openSettings(page, 'theme')).locator('[data-text-size="16"]').click();
	await expect.poll(() => size(words)).toBe('16px');
});

test('appearance changes reach another open window and preserve its first saved choice', async ({ page, browser }) => {
	await openRetainNote(page);
	const other = await browser.newContext({ colorScheme: 'light' });
	try {
		const second = await other.newPage();
		await second.goto(page.url());
		const words = second.locator('#crepe-editor .milkdown .ProseMirror');
		await expect(words).toBeVisible();
		const settings = await openSettings(page, 'theme');
		await settings.locator('[data-theme-choice="dark"]').click();
		await settings.locator('[data-text-size="20"]').click();
		await expect.poll(() => theme(second)).toBe('dark');
		await expect(words).toHaveCSS('font-size', '20px');
		await settings.locator('[data-theme-choice="system"]').click();
		await settings.locator('[data-text-size="16"]').click();
		await expect.poll(() => theme(second)).toBe('light');
		await expect(words).toHaveCSS('font-size', '16px');
	} finally {
		await other.close();
	}
});
