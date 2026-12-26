import { expect, test, type Page } from '@playwright/test';
import { resetFixture, slug, writeArticle } from './retainnote.ts';

async function open(page: Page) {
	resetFixture();
	writeArticle(slug, '---\ntitle: 城市散步计划\ndraft: true\npubDate: "2026-12-25"\ndescription: 散步路线\n---\n\n每周留一个下午散步。沿着河岸和老街走，记下城市在不同季节里的变化。\n\n## 本周路线\n\n从旧车站出发，在桥下的书店停一会儿。带上相机，拍下斜阳穿过桥洞的那一刻。\n\n- [x] 确认周末的天气\n- [ ] 给相机充电，带一本速写本\n- [ ] 标记沿途的老建筑\n\n## 观察笔记\n\n> 同一条路，在不同时间经过，总有新的发现。\n');
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
}

test('pointer, keyboard and reduced motion keep navigation stable', async ({ page }, info) => {
	await open(page);
	const trigger = page.locator('#workspace-menu');
	const tree = page.locator('#article-list');
	const before = await tree.boundingBox();
	await page.screenshot({ path: info.outputPath('workspace.png') });
	await trigger.click();
	const first = page.locator('#sidebar-pages');
	await first.hover();
	await page.locator('#sidebar-chats').hover();
	expect(await tree.boundingBox()).toEqual(before);
	await page.keyboard.press('Escape');
	await expect(first).toHaveCount(0);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await trigger.press('Enter');
	await expect(first).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#sidebar-chats')).toBeFocused();
	await page.keyboard.press('Home');
	await expect(first).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	expect(await tree.boundingBox()).toEqual(before);
});

test('commands preserve search text and retry an incomplete result without losing focus', async ({ page }, info) => {
	await open(page);
	await page.locator('#open-search').click();
	const input = page.locator('#quick-find-input');
	const mode = page.locator('#quick-find-commands');
	await input.fill('快捷键');
	await mode.click();
	await expect(input).toHaveValue('>快捷键');
	await expect(input).toBeFocused();
	await expect(page.locator('.quick-find-item').first()).toContainText('快捷键');
	await page.locator('#quick-find-dialog').screenshot({ path: info.outputPath('commands.png') });
	await mode.click();
	await expect(input).toHaveValue('快捷键');
	await input.fill('>快捷键');
	await expect(mode).toHaveAttribute('aria-pressed', 'true');
	await input.press('Tab');
	await expect(input).toHaveValue('快捷键');
	await expect(page.locator('#quick-find-meaning')).toHaveAttribute('aria-pressed', 'true');
	await input.press('Tab');
	await page.route('**/api/retainnote/search?*', async route => {
		await new Promise(resolve => setTimeout(resolve, 450));
		await route.abort();
	});
	await input.fill('no-page-with-this-name-0024');
	await expect(page.locator('.quick-find-empty .rn-skeleton')).toBeVisible();
	await expect(page.locator('#quick-find-dialog [role=alert]')).toContainText('搜索失败');
	await page.unroute('**/api/retainnote/search?*');
	await page.getByRole('button', { name: '重试', exact: true }).click();
	await expect(input).toBeFocused();
	await expect(page.locator('.quick-find-empty')).toHaveText('没有找到');
	await page.keyboard.press('Escape');
	await expect(input).toBeHidden();
});

test('owner respects explicit theme even when OS disagrees, and the invite fits a phone', async ({ page }, info) => {
	await open(page);
	await page.emulateMedia({ colorScheme: 'light' });
	await page.locator('#share-page').click();
	await expect(page.getByLabel('邀请权限')).toBeVisible();
	const root = page.locator('.rn-live');
	for (const theme of ['light','dark']) {
		await page.locator('html').evaluate((h, theme) => { h.dataset.theme = theme; }, theme);
		await expect(root).toHaveCSS('color-scheme', theme);
		const card = page.locator('.rn-card');
		expect(await card.evaluate(n => getComputedStyle(n).backgroundColor)).toBe(theme === 'dark' ? 'rgb(37, 37, 37)' : 'rgb(255, 255, 255)');
		await page.screenshot({ path: info.outputPath('invite-' + theme + '.png') });
	}
	await page.setViewportSize({ width: 340, height: 560 });
	expect(await root.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
	const rect = (await page.locator('.rn-card').boundingBox())!;
	expect(rect.x).toBeGreaterThan(0);
	expect(rect.x * 2 + rect.width).toBeCloseTo(340, 0);
	await page.screenshot({ path: info.outputPath('invite-mobile.png') });
	await page.keyboard.press('Escape');
	await expect(root).toBeHidden();
});
