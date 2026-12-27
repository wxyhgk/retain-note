import { expect, test } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

// 常用: pages starred (☆ in the bar, a page's menu), at the top of the left column; kept on this machine.

test.beforeEach(() => resetFixture());

test('a page starred from the bar is in 常用, opened from there, and unstarred from its menu or the tree’s', async ({ page }) => {
	await openRetainNote(page);
	const favorites = page.locator('#favorites');
	await expect(favorites).toHaveCount(0);
	const star = page.locator('#page-favorite');
	await expect(star).toHaveAttribute('aria-pressed', 'false');
	await star.click();
	await expect(star).toHaveAttribute('aria-pressed', 'true');
	await expect(favorites.locator('.favorite-row')).toHaveText(['RetainNote 测试夹具']);

	// Kept across a reload; opened from there.
	await page.reload();
	await expect(page.locator('#favorites .favorite-row')).toHaveText(['RetainNote 测试夹具']);
	await page.locator('#favorites').getByRole('button', { name: 'RetainNote 测试夹具', exact: true }).click();
	await expect(page.locator('#breadcrumb-title')).toHaveText('RetainNote 测试夹具');

	// Unstarred from its own menu (the right button there).
	await page.locator('#favorites').getByRole('button', { name: 'RetainNote 测试夹具', exact: true }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移出常用' }).click();
	await expect(page.locator('#favorites')).toHaveCount(0);
	await expect(page.locator('#page-favorite')).toHaveAttribute('aria-pressed', 'false');

	// And starred from the tree's menu.
	await page.locator('#article-list .page-row', { hasText: 'RetainNote 测试夹具' }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '加入常用' }).click();
	await expect(page.locator('#favorites .favorite-row')).toHaveText(['RetainNote 测试夹具']);
});

test('常用’s rows are the tree’s: as tall, as large, ⋯ while pointed at; ⋯ unstars; a line says where one dragged will land', async ({ page }) => {
	const other = 'favorites-other';
	writeArticle(other, "---\ntitle: 另一页\ndescription: ''\npubDate: 2026-10-13\ndraft: true\n---\n\n正文。\n");
	try {
		await page.addInitScript((starred) => localStorage.setItem('retainnote.favorites', JSON.stringify(starred)), [slug, other]);
		await openRetainNote(page);
		const items = page.locator('#favorites .favorite-item');
		const look = (selector: string) => page.locator(selector).first().evaluate((row) => {
			const { height } = row.getBoundingClientRect();
			const title = getComputedStyle(row.querySelector('.favorite-title, .page-title')!);
			const icon = row.querySelector('svg')!.getBoundingClientRect();
			return { height, size: title.fontSize, weight: title.fontWeight, colour: title.color, icon: [icon.x, icon.width] };
		});
		expect(await look('#favorites .favorite-row')).toEqual(await look(`#article-list [data-slug="${slug}"] .page-row`));

		const more = items.last().locator('.favorite-more');
		await page.mouse.move(700, 300);
		await expect(more).toHaveCSS('opacity', '0');
		await items.last().hover();
		await expect(more).toHaveCSS('opacity', '1');

		// The line under the row it will go below, and above the one it will go before.
		const data = await page.evaluateHandle(() => new DataTransfer());
		await items.first().dispatchEvent('dragstart', { dataTransfer: data });
		await items.last().dispatchEvent('dragover', { dataTransfer: data });
		await expect(items.last()).toHaveAttribute('data-drop', 'after');
		await items.first().dispatchEvent('dragend', { dataTransfer: data });
		await expect(items.last()).not.toHaveAttribute('data-drop');

		await items.last().hover();
		await more.click();
		await expect(page.getByRole('menuitem')).toHaveText(['移出常用', '复制链接', '复制一份', '重命名F2', '移到…', '移到回收站', '在新标签页打开', '在旁边打开']);
		await page.getByRole('menuitem', { name: '移出常用' }).click();
		await expect(items).toHaveCount(1);
	} finally {
		removeArticle(other);
	}
});
