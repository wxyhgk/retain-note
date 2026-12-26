import { expect, test } from '@playwright/test';
import { openRetainNote, openSettings, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

test.beforeEach(() => resetFixture());

test('appearance previews keep both palettes, arrow keys change a choice, disabled groups skip input', async ({ page }, info) => {
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await openRetainNote(page);
	const settings = await openSettings(page, 'theme');
	const follow = settings.locator('[data-theme-choice="system"]');
	const light = settings.locator('[data-theme-choice="light"]');
	const dark = settings.locator('[data-theme-choice="dark"]');
	const lightPage = light.locator('.appearance-preview');
	const darkPage = dark.locator('.appearance-preview');
	await expect(follow).toBeEnabled();
	await expect(lightPage).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expect(darkPage).toHaveCSS('background-color', 'rgb(25, 25, 25)');
	await expect(follow.locator('.appearance-preview')).toHaveCount(2);
	await page.screenshot({ path: info.outputPath('settings-light.png') });
	await follow.press('ArrowRight');
	await expect(light).toBeFocused();
	await expect(light).toHaveAttribute('aria-checked', 'true');
	await light.press('ArrowRight');
	await expect(dark).toBeFocused();
	await expect(dark).toHaveAttribute('aria-checked', 'true');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await expect(lightPage).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expect(darkPage).toHaveCSS('background-color', 'rgb(25, 25, 25)');
	await expect(dark).toHaveCSS('outline-style', 'solid');
	await page.screenshot({ path: info.outputPath('settings-dark.png') });
	await dark.press('Home');
	await expect(follow).toHaveAttribute('aria-checked', 'true');
	await follow.press('End');
	await expect(dark).toHaveAttribute('aria-checked', 'true');
	const size = settings.locator('[data-text-size="16"]');
	await size.press('ArrowRight');
	await expect(settings.locator('[data-text-size="17"]')).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('ArrowLeft');
	await expect(size).toHaveAttribute('aria-checked', 'true');
	const toggle = settings.getByRole('switch', { name: '季节动效' });
	await toggle.click();
	await expect(settings.locator('[data-seasonal-theme="snow"]')).toBeDisabled();
	await toggle.click();
	await expect(settings.locator('[data-seasonal-theme="snow"]')).toBeEnabled();
	await follow.click();
	await page.setViewportSize({ width: 340, height: 680 });
	await expect(follow).toBeVisible();
	await page.screenshot({ path: info.outputPath('settings-mobile.png') });
	const group = settings.getByRole('radiogroup', { name: '外观' });
	expect(await group.evaluate(n => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().right <= innerWidth)).toBe(true);
	for (const name of ['正文字号', '季节主题']) {
		const label = settings.getByText(name, { exact: true });
		const choices = settings.getByRole('radiogroup', { name });
		await expect(label).toBeVisible();
		expect(await label.evaluate(n => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().height <= 28)).toBe(true);
		expect(await choices.evaluate(n => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().right <= innerWidth)).toBe(true);
	}
	await settings.locator('[data-seasonal-theme="snow"]').scrollIntoViewIfNeeded();
	await page.screenshot({ path: info.outputPath('settings-choices.png') });
});

test('database actions and checks keep their blues and support a live palette change', async ({ page }, info) => {
	const db = 'palette-database';
	const item = 'palette-row';
	try {
		writeArticle(slug, '---\ntitle: 周末计划\npubDate: 2026-12-26\ndraft: true\ndescription: 散步路线\n---\n\n从桥下出发，沿着河岸往北走。\n\n```database\n{"source":"palette-database"}\n```\n');
		writeArticle(db, '---\ntitle: 出发前\npubDate: 2026-12-26\ndraft: true\nparent: retainnote-fixture\ntype: database\n---\n\n```database\n{"columns":[{"name":"已完成","type":"checkbox"}],"view":"table"}\n```\n');
		writeArticle(item, '---\ntitle: 给相机充电\npubDate: 2026-12-26\ndraft: true\nparent: palette-database\nprops: { "已完成": true }\n---\n\n带上速写本。\n');
		await page.goto('/retainnote?article=' + slug);
		const block = page.locator('#crepe-editor .database-block');
		const add = block.locator('.db-new');
		const check = block.locator('[data-database-checkbox]');
		await expect(check).toHaveAttribute('aria-checked', 'true');
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
			const fill = colorScheme === 'light' ? 'rgb(40, 118, 204)' : 'rgb(39, 106, 180)';
			await expect(add).toHaveCSS('background-color', fill);
			await expect(check).toHaveCSS('background-color', colorScheme === 'light' ? 'rgb(35, 131, 226)' : 'color(srgb 0.188235 0.515686 0.873529)');
			await expect(check).toHaveCSS('color', 'rgb(255, 255, 255)');
			await page.screenshot({ path: info.outputPath('database-' + colorScheme + '.png') });
		}
	} finally {
		removeArticle(item);
		removeArticle(db);
	}
});
