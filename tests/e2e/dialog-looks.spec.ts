import { expect, test } from '@playwright/test';

import { openRetainNote, openSettings, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The parts every dialog shares, as Notion's: a switch that is on is blue in both themes; the message at the foot waits
// under the pointer; a question's buttons are of a size to be pressed, and fit a phone.

test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle('looks-page'));

test('a switch that is on is blue with a white knob, in the light and the dark', async ({ page }) => {
	await openRetainNote(page);
	const settings = await openSettings(page, 'theme');
	const on = settings.locator('[data-slot=switch][data-state=checked]').first();
	for (const [theme, blue] of [['light', 'rgb(35, 131, 226)'], ['dark', 'rgb(82, 156, 202)']] as const) {
		await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
		await expect(on).toHaveCSS('background-color', blue);
		await expect(on.locator('[data-slot=switch-thumb]')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	}
});

test('the message at the foot stays while the pointer is on it, then goes', async ({ page }, info) => {
	writeArticle('looks-page', "---\ntitle: 要删的一页\ndescription: ''\npubDate: 2026-10-01\ndraft: true\n---\n\n正文。\n");
	await openRetainNote(page);
	await page.setViewportSize({ width: 1000, height: 700 });
	const row = page.locator('#article-list .page-row', { hasText: '要删的一页' });
	await row.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	const ask = page.locator('#delete-page-dialog');
	await expect(ask).toBeVisible();
	for (const button of await ask.locator('button:not([data-slot=dialog-close])').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(31);
	await page.screenshot({ path: info.outputPath('ask.png'), animations: 'disabled' });
	await page.clock.install();
	await page.locator('#delete-page-all').click();
	const said = page.locator('.retainnote-toast');
	await expect(said).toContainText('已删除');
	await said.hover();
	await page.screenshot({ path: info.outputPath('toast.png'), animations: 'disabled' });
	await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
	await expect(said).toHaveCSS('background-color', 'rgb(37, 37, 37)');
	await page.screenshot({ path: info.outputPath('toast-dark.png'), animations: 'disabled' });
	await page.clock.runFor(20_000);
	await expect(said).toBeVisible();
	await page.mouse.move(400, 200);
	await page.clock.runFor(9000);
	await expect(said).toHaveCount(0);
});
