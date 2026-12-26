import { expect, test } from '@playwright/test';
import { resetFixture, removeArticle, slug, writeArticle } from './retainnote.ts';

const rows = ['整理参考资料', '绘制路线图', '安排下一次讨论', '归档会议纪要', '汇总意见', '发送周报'];
const rowId = (index: number) => 'list-preview-' + index;
test.afterEach(() => {
	rows.forEach((_, i) => removeArticle(rowId(i)));
	resetFixture();
});

test('侧栏独立切换、分组快捷方式、宽表格与窗口内页面切换', async ({ page }, info) => {
	resetFixture();
	writeArticle(slug, '---\ntitle: 项目资料库\ndescription: ""\npubDate: 2026-12-26\ndraft: true\ntype: database\n---\n\n```database\n{"columns":[{"name":"下一步","type":"text"},{"name":"负责人","type":"text"}],"view":"table"}\n```\n');
	rows.forEach((title, i) => writeArticle(rowId(i), `---
title: ${title}
description: ""
pubDate: 2026-12-26
draft: true
parent: ${slug}
props: { "下一步": "${i % 2 ? '整理' : '评审'}", "负责人": "${i % 2 ? '小林' : '小周'}" }
---

记录 ${i}
`));
	await page.setViewportSize({ width: 1920, height: 1032 });
	await page.goto('/retainnote?article=' + slug);
	const grid = page.locator('#crepe-editor .database-block.is-own .db-table');
	await expect(grid.locator('.database-row')).toHaveCount(rows.length);
	await page.locator('#toggle-side-panel').click();
	const heading = page.locator('#article-title-input');
	await expect(heading).toHaveValue('项目资料库');
	await expect(page.locator('#property-error')).toBeHidden();
	await expect.poll(async () => (await heading.boundingBox())!.width).toBeGreaterThan(1200);
	await expect.poll(async () => (await grid.boundingBox())!.width).toBeGreaterThan(1200);
	const shot = (key: string) => page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
	await page.mouse.move(1400, 850);
	await shot('library');
	const initial = page.url();
	const chats = page.locator('[data-list="chats"]');
	const pages = page.locator('[data-list="pages"]');
	await chats.click();
	await expect(page.locator('#new-chat')).toBeVisible();
	await expect(grid).toBeVisible();
	expect(page.url()).toEqual(initial);
	await shot('library-chats');
	await chats.press('ArrowLeft');
	await expect(pages).toBeFocused();
	await expect(page.locator('#article-list')).toBeVisible();
	await page.locator('#add-sidebar-group').click();
	const name = page.getByRole('textbox', { name: '分组名称' });
	await expect(name).toBeFocused();
	await shot('group-picker');
	await name.fill('调研记录');
	await name.press('Enter');
	const group = page.getByRole('region', { name: '调研记录' });
	await group.getByRole('button', { name: '添加当前页面' }).click();
	await expect(group.getByRole('button', { name: '已添加当前页面' })).toBeDisabled();
	await page.reload();
	await expect(grid).toBeVisible();
	await page.getByRole('button', { name: '调研记录', exact: true }).click();
	await expect(group.getByRole('button', { name: '项目资料库' })).toBeVisible();
	await group.getByRole('button', { name: '移出分组' }).click();
	await group.getByRole('button', { name: '移除空分组' }).click();
	await expect(pages).toHaveAttribute('aria-pressed', 'true');
	await expect(grid).toBeVisible();
	await page.locator('.strip-add').click();
	await page.locator('#quick-find-input').fill(rows[0]!);
	await page.locator('#quick-find-dialog .quick-find-item').filter({ hasText: rows[0] }).first().click();
	await expect(heading).toHaveValue(rows[0]!);
	const strip = page.locator('.page-strip');
	await expect(strip.locator('.strip-page')).toHaveCount(2);
	await strip.getByRole('button', { name: '项目资料库', exact: true }).click();
	await expect(grid).toBeVisible();
	await strip.locator('.strip-item:not([data-active]) .strip-close').click();
	await expect(strip.locator('.strip-page')).toHaveCount(1);
	await expect(heading).toHaveValue('项目资料库');

	const tabs = strip.locator('.strip-page');
	const root = tabs.filter({ hasText: '项目资料库' });
	const first = tabs.filter({ hasText: rows[0]! });
	await root.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重新打开关闭的标签页' }).click();
	await expect(heading).toHaveValue(rows[0]!);
	await strip.locator('.strip-add').click();
	await page.locator('#quick-find-input').fill(rows[1]!);
	await page.locator('#quick-find-dialog .quick-find-item').filter({ hasText: rows[1] }).first().click();
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveCount(3);
	const second = tabs.filter({ hasText: rows[1]! });
	await root.click();
	await expect(grid).toBeVisible();
	await root.click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '关闭右侧标签页' })).toBeVisible();
	await shot('tab-menu');
	await page.keyboard.press('Escape');
	await second.dragTo(first);
	await expect(tabs).toHaveText(['项目资料库', rows[1]!, rows[0]!]);
	await second.press('Shift+ArrowRight');
	await expect(tabs).toHaveText(['项目资料库', rows[0]!, rows[1]!]);
	await root.press('ArrowDown');
	await page.getByRole('menuitem', { name: '固定标签页', exact: true }).click();
	await expect(root.locator('svg')).toBeVisible();
	await first.click();
	await expect(heading).toHaveValue(rows[0]!);
	await first.click({ button: 'middle' });
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveCount(2);

	// Simulate a failed fetch when closing the rightmost tab. Nothing should be discarded.
	const request = new RegExp('/api/retainnote/articles/' + slug + '(?:/body-version)?$');
	await page.route(request, route => route.fulfill({ status: 503, json: { error: '测试加载失败' } }));
	await second.click({ button: 'middle' });
	await expect(page.locator('.retainnote-toast')).toContainText('打不开');
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveCount(2);
	await page.unroute(request);
	await second.click({ button: 'middle' });
	await expect(grid).toBeVisible();
	await expect(tabs).toHaveCount(1);
	await expect(heading).toHaveValue('项目资料库');

	for (const title of [rows[1]!, rows[0]!]) {
		await root.click({ button: 'right' });
		await page.getByRole('menuitem', { name: '重新打开关闭的标签页' }).click();
		await expect(heading).toHaveValue(title);
	}
	await second.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '关闭其他标签页' }).click();
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveText(['项目资料库', rows[1]!]);
	await root.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '关闭右侧标签页' }).click();
	await expect(grid).toBeVisible();
	await expect(tabs).toHaveCount(1);
});

test('点页面在当前标签里打开，另要的才开新标签', async ({ page }) => {
	resetFixture();
	rows.slice(0, 4).forEach((title, i) => writeArticle(rowId(i), `---\ntitle: ${title}\ndescription: ""\npubDate: 2026-12-26\ndraft: true\n---\n\n${i === 0 ? `见 [${rows[1]}](/blog/${rowId(1)}/) 一页` : `记录 ${i}`}\n`));
	await page.setViewportSize({ width: 1500, height: 900 });
	await page.goto('/retainnote?article=' + rowId(0));
	const heading = page.locator('#article-title-input');
	const tabs = page.locator('.page-strip .strip-page');
	const inTree = (i: number) => page.locator(`#article-list .page-item[data-slug="${rowId(i)}"] .page-row`);
	await expect(heading).toHaveValue(rows[0]!);
	await expect(tabs).toHaveText([rows[0]!]);

	// From the tree, ‹ and ⌘K: the same tab.
	await inTree(2).click();
	await expect(heading).toHaveValue(rows[2]!);
	await expect(tabs).toHaveText([rows[2]!]);
	await inTree(0).click();
	await expect(heading).toHaveValue(rows[0]!);
	await expect(tabs).toHaveText([rows[0]!]);

	// A link: here, and with ⌘ in a tab of its own.
	const link = page.locator('#crepe-editor a', { hasText: rows[1]! });
	await link.click({ modifiers: ['ControlOrMeta'] });
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveText([rows[0]!, rows[1]!]);
	// In the second tab the first stays as it is; a page that has a tab is gone to there.
	await inTree(3).click();
	await expect(tabs).toHaveText([rows[0]!, rows[3]!]);
	await inTree(0).click();
	await expect(heading).toHaveValue(rows[0]!);
	await expect(tabs).toHaveText([rows[0]!, rows[3]!]);

	// The tree's menu and the middle button.
	await inTree(1).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在新标签页打开' }).click();
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs).toHaveCount(3);
	await inTree(2).click({ button: 'middle' });
	await expect(heading).toHaveValue(rows[2]!);
	await expect(tabs).toHaveCount(4);

	// A pinned tab keeps its page.
	await tabs.filter({ hasText: rows[2]! }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '固定标签页', exact: true }).click();
	await tabs.filter({ hasText: rows[1]! }).locator('..').locator('.strip-close').click();
	await inTree(1).click();
	await expect(heading).toHaveValue(rows[1]!);
	await expect(tabs.filter({ hasText: rows[2]! })).toHaveCount(1);
	await expect(tabs).toHaveCount(4);
});

test('标签照 Notion 的尺寸、快捷键和拖放；刷新后还在', async ({ page }, info) => {
	resetFixture();
	rows.slice(0, 4).forEach((title, i) => writeArticle(rowId(i), `---\ntitle: ${title}\ndescription: ""\npubDate: 2026-12-26\ndraft: true\n---\n\n记录 ${i}\n`));
	await page.setViewportSize({ width: 1500, height: 900 });
	await page.goto('/retainnote?article=' + rowId(0));
	const heading = page.locator('#article-title-input');
	const items = page.locator('.page-strip .strip-item');
	const tabs = page.locator('.page-strip .strip-page');
	const inTree = (i: number) => page.locator(`#article-list .page-item[data-slug="${rowId(i)}"] .page-row`);
	const width = (i: number) => items.nth(i).evaluate(node => Math.round(node.getBoundingClientRect().width));
	await expect(heading).toHaveValue(rows[0]!);
	for (const i of [1, 2, 3]) {
		await inTree(i).click({ button: 'middle' });
		await expect(heading).toHaveValue(rows[i]!);
	}
	await expect(tabs).toHaveText(rows.slice(0, 4));
	expect(await width(0)).toBe(200);
	expect(await page.locator('.bar-navigation').evaluate(node => node.getBoundingClientRect().height)).toBe(36);
	await page.screenshot({ path: info.outputPath('tabs-light.png'), clip: { x: 0, y: 0, width: 1500, height: 160 } });

	// The keys, from inside the text too.
	await page.locator('#crepe-editor .ProseMirror').click();
	await page.keyboard.press('Control+Tab');
	await expect(heading).toHaveValue(rows[0]!);
	await page.keyboard.press('Control+Shift+Tab');
	await expect(heading).toHaveValue(rows[3]!);
	await page.keyboard.press('ControlOrMeta+2');
	await expect(heading).toHaveValue(rows[1]!);
	await page.keyboard.press('ControlOrMeta+9');
	await expect(heading).toHaveValue(rows[3]!);
	await page.keyboard.press('ControlOrMeta+w');
	await expect(heading).toHaveValue(rows[2]!);
	await expect(tabs).toHaveCount(3);
	await page.keyboard.press('ControlOrMeta+Shift+t');
	await expect(heading).toHaveValue(rows[3]!);
	await expect(tabs).toHaveCount(4);
	await page.keyboard.press('ControlOrMeta+t');
	await expect(page.locator('#quick-find-input')).toBeFocused();
	await page.keyboard.press('Escape');

	// Dropped on the right half of a tab: after it; and it is the one open.
	const box = (await items.nth(2).boundingBox())!;
	await tabs.nth(0).dragTo(tabs.nth(2), { targetPosition: { x: box.width - 50, y: 15 } });
	await expect(tabs).toHaveText([rows[1]!, rows[2]!, rows[0]!, rows[3]!]);
	await expect(heading).toHaveValue(rows[0]!);

	// Pinned: 36px, its icon alone; what is on its left cannot be closed from the menu.
	await tabs.nth(3).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '固定标签页', exact: true }).click();
	await expect(tabs).toHaveText([rows[3]!, rows[1]!, rows[2]!, rows[0]!]);
	await expect.poll(() => width(0)).toBe(36);
	await tabs.nth(3).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '关闭左侧标签页' }).click();
	await expect(tabs).toHaveText([rows[3]!, rows[0]!]);

	await page.reload();
	await expect(heading).toHaveValue(rows[0]!);
	await expect(tabs).toHaveText([rows[3]!, rows[0]!]);
	await expect.poll(() => width(0)).toBe(36);
	await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
	await tabs.nth(1).hover();
	await page.waitForTimeout(400);
	await page.screenshot({ path: info.outputPath('tabs-dark.png'), clip: { x: 0, y: 0, width: 1500, height: 160 } });
});
