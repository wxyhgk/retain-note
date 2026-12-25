import { expect, test, type Locator } from '@playwright/test';
import { editor, resetFixture, slug, writeArticle } from './retainnote.ts';

// The editor, the side panel and the portalled preview inherit different theme scopes.
async function checkButton(button: Locator, dark: boolean) {
	await expect(button).toBeVisible();
	await expect.poll(() => button.evaluate((node, darkMode) => {
		const style = getComputedStyle(node);
		// color-mix() and transitions can return oklab() instead of rgb().
		const ctx = document.createElement('canvas').getContext('2d')!;
		const rgb = (value: string) => {
			ctx.fillStyle = value;
			ctx.fillRect(0, 0, 1, 1);
			return ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
		};
		const ink = rgb(style.color);
		const fill = rgb(style.backgroundColor);
		const [light, deep] = darkMode ? [fill, ink] : [ink, fill];
		return [ink, fill].every(c => Math.max(...c) - Math.min(...c) < 12)
			&& Math.min(...light) - Math.max(...deep) > 150;
	}, dark)).toBe(true);
}

test.afterEach(() => resetFixture());

for (const theme of ['light', 'dark']) test(`writing and excerpt controls follow the editor in ${theme} mode`, async ({ page }, info) => {
	resetFixture();
	writeArticle(slug, `---
title: 城市散步计划
icon: 🗺️
---

每周留一个下午散步。沿着河岸和老街走，不急着到达目的地，记下城市在不同季节里的变化。

## 本周路线

从旧车站出发，沿河向南，在梧桐树下的书店停一会儿。带上相机，拍下斜阳穿过桥洞的那一刻。

- [x] 确认周末的天气
- [ ] 给相机充电，带一本速写本
- [ ] 标记沿途的老建筑

## 观察笔记

> 同一条街，在不同的时间经过，总有新的发现。
`);
	await page.goto('/retainnote?article=' + slug);
	const paragraph = editor(page).locator('p', { hasText: '每周留一个下午' });
	await expect(paragraph).toBeVisible();
	await page.locator('html').evaluate((html, mode) => { html.dataset.theme = mode; }, theme);
	await paragraph.click();
	await page.keyboard.press('ControlOrMeta+j');
	const inline = page.locator('.inline-ai');
	await inline.getByRole('button', { name: '段后续写' }).click();
	await inline.locator('input.inline-ai-input').fill('顺着开头的语气，写一段冬日河岸的见闻。');
	await checkButton(inline.locator('.inline-ai-submit'), theme === 'dark');
	await inline.screenshot({ path: info.outputPath('inline.png') });
	await page.keyboard.press('Escape');
	await page.locator('#side-tab-ai').click();
	const side = page.locator('#side-ai');
	await side.locator('.ai-input .ProseMirror').fill('把本周的散步安排整理成一张清单。');
	await checkButton(side.locator('.ai-send .oc-action-disc'), theme === 'dark');
	await side.getByRole('button', { name: '引用内容', exact: true }).click();
	const popup = page.locator('.ai-excerpt-list');
	await popup.getByRole('button', { name: /当前页 · retainnote-fixture/u }).click();
	await expect(popup.getByRole('img', { name: '已完成' })).toHaveCount(1);
	await expect(popup.getByRole('img', { name: '未完成' })).toHaveCount(2);
	const attach = popup.getByRole('button', { name: '仅附在下一条提问' });
	await checkButton(attach, theme === 'dark');
	await expect(popup.getByRole('button', { name: '重新选择' })).toBeInViewport();
	await expect(attach).toBeInViewport();
	await popup.screenshot({ path: info.outputPath('excerpt.png') });
	await attach.click();
	await expect(side.locator('[data-snapshot]')).toContainText('城市散步计划');
});
