import { expect, test } from '@playwright/test';
import { editor, openSettings, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

const neighbors = [
	['notion-journal', '研究手记', '🌱'],
	['notion-reading', '阅读清单', '📖'],
	['notion-ideas', '灵感收集'],
	['notion-inbox', '随手记'],
] as const;

test.afterEach(() => {
	for (const [id] of neighbors) removeArticle(id);
	resetFixture();
});

test('笔记页头跟随正文宽度，属性操作不挤动标题，明暗和窄屏都能操作', async ({ page }, info) => {
	resetFixture();
	for (const [id, title, symbol] of neighbors) {
		writeArticle(id, `---\ntitle: ${title}\ndescription: ""\nicon: "${symbol ?? ''}"\ndraft: true\npubDate: "2026-12-25"\n---\n\n`);
	}
	writeArticle(slug, `---
title: 城市散步计划
draft: true
pubDate: "2026-12-26"
parent: notion-journal
icon: 🗺️
description: 沿着河岸，记录城市里的季节变化。
---

每周留一个下午，带上相机和速写本，去看看平时匆匆路过的地方。

## 本周路线

从旧车站出发，沿河向南，在梧桐树下的书店停一会儿。

- [x] 确认周末的天气
- [ ] 给相机充电
- [ ] 标记沿途的老建筑

## 观察笔记

> 同一条街，在不同的时间经过，总有新的发现。
`);
	await page.setViewportSize({ width: 1440, height: 920 });
	await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
	await page.goto('/retainnote?article=' + slug);
	const first = editor(page).getByText('每周留一个下午', { exact: false }).first();
	await expect(first).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await expect(page.locator('#property-error')).toBeHidden();
	await expect(editor(page).locator('p', { hasText: '确认周末的天气' })).toHaveCSS('text-decoration-line', 'line-through');
	await expect(editor(page).locator('p', { hasText: '给相机充电' })).toHaveCSS('text-decoration-line', 'none');
	const title = page.locator('#article-title-input');
	const icon = page.locator('#page-icon');
	const description = page.locator('#article-description');
	await expect(description).toHaveValue('沿着河岸，记录城市里的季节变化。');
	// All measured at once: read one by one, a window just narrowed was laid out between two of them.
	await expect(icon).toBeVisible();
	const aligned = async () => {
		const [heading, glyph, body, about] = await first.evaluate((node) => ['#article-title-input', '#page-icon', '', '#article-description']
			.map((selector) => (selector ? document.querySelector(selector)! : node).getBoundingClientRect().toJSON() as DOMRect));
		expect(glyph!.bottom).toBeLessThan(heading!.y);
		expect(Math.abs(heading!.x - body!.x)).toBeLessThan(2);
		expect(Math.abs(heading!.x - about!.x)).toBeLessThan(2);
		expect(heading!.right).toBeLessThanOrEqual(page.viewportSize()!.width);
	};
	const shot = (name: string) => page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
	await aligned();
	await shot('panels');
	const toggle = page.locator('#toggle-side-panel');
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await page.mouse.move(0, 0);
	await aligned();
	await shot('writing');
	const before = await title.boundingBox();
	await title.hover();
	const add = page.locator('#add-property');
	await add.focus();
	await expect(add).toBeFocused();
	await expect(add.locator('..')).toHaveCSS('opacity', '1');
	expect(await title.boundingBox()).toEqual(before);
	await page.mouse.move(0, 0);
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.locator('html').evaluate(html => { html.dataset.theme = 'dark'; });
	await aligned();
	await page.locator('#open-search').focus();
	await shot('writing-dark');
	await openSettings(page, 'general');
	await shot('preferences-dark');
	await page.keyboard.press('Escape');
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(first).toBeVisible();
	await aligned();
	const shade = page.locator('.sidebar-shade');
	await expect(shade).toBeVisible();
	await shot('drawer');
	await shade.click({ position: { x: 360, y: 420 } });
	await expect(shade).toBeHidden();
	await shot('phone');
	await page.locator('#toggle-sidebar').click();
	await openSettings(page, 'general');
	const dialog = page.locator('#settings-dialog');
	await expect(dialog).toBeVisible();
	expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
});
