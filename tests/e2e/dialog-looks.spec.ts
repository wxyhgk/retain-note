import { expect, test } from '@playwright/test';

import { openRetainNote, openSettings, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The parts every dialog shares: a switch that is on is a carbon slot in both themes, its block white; the message at the foot waits
// under the pointer; a question's buttons are of a size to be pressed, and fit a phone; a menu's rows are 28px and its
// item that destroys is red once chosen; ⌘K keeps its height; a tooltip comes soon.

test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle('looks-page'));

test('a switch that is on is a carbon slot with a white block and its lamp lit, in the light and the dark', async ({ page }) => {
	await openRetainNote(page);
	const settings = await openSettings(page, 'theme');
	const on = settings.locator('[data-slot=switch][data-state=checked]').first();
	for (const [theme, slot, block] of [
		['light', 'rgb(28, 29, 32)', 'linear-gradient(160deg, rgb(255, 255, 255), rgb(236, 236, 234))'],
		['dark', 'rgb(8, 9, 10)', 'linear-gradient(160deg, rgb(255, 255, 255), rgb(214, 214, 207))'],
	] as const) {
		await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
		await expect(on).toHaveCSS('background-color', slot);
		await expect(on.locator('[data-slot=switch-thumb]')).toHaveCSS('background-image', block);
		const lamp = await on.evaluate((one) => { const { backgroundImage, opacity } = getComputedStyle(one, '::before'); return { backgroundImage, opacity }; });
		expect(lamp).toEqual({ backgroundImage: 'linear-gradient(160deg, rgb(217, 255, 117), rgb(171, 244, 65))', opacity: '1' });
	}
	// 30 by 18, the knob 14 and 2px from the edge.
	const box = (await on.boundingBox())!;
	const knob = (await on.locator('[data-slot=switch-thumb]').boundingBox())!;
	expect([box.width, box.height, knob.width, box.x + box.width - knob.x - knob.width, knob.y - box.y].map(Math.round)).toEqual([30, 18, 14, 2, 2]);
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
	await expect(said).toHaveCSS('background-color', 'rgb(23, 24, 27)');
	await page.screenshot({ path: info.outputPath('toast-dark.png'), animations: 'disabled' });
	await page.clock.runFor(20_000);
	await expect(said).toBeVisible();
	await page.mouse.move(400, 200);
	await page.clock.runFor(9000);
	await expect(said).toHaveCount(0);
});

test('a menu: rows 28px, what destroys red once it is the chosen one', async ({ page }, info) => {
	await openRetainNote(page);
	await page.locator('#article-list .page-row').first().click({ button: 'right' });
	const menu = page.locator('.context-menu');
	const gone = menu.getByRole('menuitem', { name: '移到回收站' });
	await expect(gone).toBeVisible();
	await expect.poll(async () => Math.round((await gone.boundingBox())!.height)).toBe(28);
	const ink = await menu.getByRole('menuitem').nth(1).evaluate((item) => getComputedStyle(item).color);
	await expect(gone).toHaveCSS('color', ink);
	await page.screenshot({ path: info.outputPath('menu.png'), animations: 'disabled' });
	await gone.hover();
	await expect(gone).not.toHaveCSS('color', ink);
	await page.screenshot({ path: info.outputPath('menu-danger.png'), animations: 'disabled' });
});

test('⌘K keeps its height whatever is found, inside a short window too', async ({ page }, info) => {
	await openRetainNote(page);
	for (const [width, height] of [[1280, 900], [1000, 620]] as const) {
		await page.setViewportSize({ width, height });
		await page.keyboard.press('ControlOrMeta+k');
		const dialog = page.locator('#quick-find-dialog');
		await expect(dialog).toBeVisible();
		await page.screenshot({ path: info.outputPath(`find-${height}.png`), animations: 'disabled' });
		const before = await dialog.evaluate((one) => [one.clientWidth, one.clientHeight, one.getBoundingClientRect().bottom]);
		expect(before[0]).toBe(600);
		expect(before[2]).toBeLessThanOrEqual(height);
		await page.locator('#quick-find-input').fill('没有这样的一页没有');
		await expect(page.locator('.quick-find-empty')).toBeVisible();
		expect(await dialog.evaluate((one) => one.clientHeight)).toBe(before[1]);
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
	}
});

test('a tooltip comes 150ms after the pointer rests', async ({ page }, info) => {
	await openRetainNote(page);
	const settings = await openSettings(page, 'theme');
	const mark = settings.locator('[data-slot=tooltip-trigger]').first();
	await expect(mark).toBeVisible();
	await page.clock.install();
	await page.clock.pauseAt(Date.now() + 60_000);
	await mark.hover();
	await page.clock.runFor(100);
	await expect(page.getByRole('tooltip')).toHaveCount(0);
	await page.clock.runFor(200);
	await expect(page.getByRole('tooltip')).toHaveCount(1);
	await page.screenshot({ path: info.outputPath('tooltip.png'), animations: 'disabled' });
});
