import { expect, test } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

// The left column as Notion's: two icon tabs (页面, AI 问答) at the top, 新建页面 and the search as rows, 助手, 常用 as
// rows (dragged into an order), nothing pinned until the author pins it (自定义侧栏), the other functions in the
// 更多 menu; the two lists switching straight over, a sideways swipe going from one to the other.

const other = 'sidebar-layout-other';
test.beforeEach(() => {
	resetFixture();
	writeArticle(other, `---\ntitle: '第二个常用页'\ndescription: 'x'\npubDate: '2026-10-13'\ntags: []\ndraft: true\n---\n\n正文。\n`);
});
test.afterEach(() => removeArticle(other));

const pin = async (page: import('@playwright/test').Page, name: string) => {
	await page.locator('#sidebar-custom').getByRole('switch', { name: `固定在侧栏：${name}` }).click();
};

test('nothing is pinned at first: the functions are in the 更多 menu; one pinned is a row, taken off by its menu, kept across a reload; 恢复默认 takes all off', async ({ page }) => {
	await openRetainNote(page);
	for (const id of ['#workspace-menu', '#new-article-secondary', '#open-apps-menu']) await expect(page.locator(id)).toBeVisible();
	for (const id of ['#open-table', '#open-drive', '#open-apps']) await expect(page.locator(id)).toHaveCount(0);
	await expect(page.locator('#favorites')).toHaveCount(0);

	await page.locator('#open-apps-menu').click();
	for (const id of ['#open-table', '#open-drive', '#open-apps']) await expect(page.locator(id)).toBeVisible();
	await page.locator('#open-sidebar-custom').click();
	await pin(page, '资料库');
	await expect(page.locator('#sidebar-pinned #open-drive')).toBeVisible();
	await expect(page.locator('#sidebar-drive')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await page.reload();
	await expect(page.locator('#sidebar-pinned #open-drive')).toBeVisible();
	// A pinned one is a row, not in the menu too.
	await page.locator('#open-apps-menu').click();
	await expect(page.locator('#open-drive')).toHaveCount(1);
	await page.keyboard.press('Escape');

	await page.locator('#open-drive').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '从侧栏移除' }).click();
	await expect(page.locator('#sidebar-pinned #open-drive')).toHaveCount(0);
	await page.locator('#open-apps-menu').click();
	await expect(page.locator('#open-drive')).toBeVisible();
	await page.keyboard.press('Escape');

	// Off the column, not off the RetainNote: ⌘K has it.
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>资料库');
	await page.locator('#quick-find-dialog [cmdk-item]', { hasText: '打开：资料库' }).click();
	await expect(page.locator('#drive-view')).toBeVisible();

	await page.locator('#open-apps-menu').click();
	await page.locator('#open-sidebar-custom').click();
	await pin(page, '全部页面');
	await expect(page.locator('#sidebar-pinned #open-table')).toBeVisible();
	await page.locator('#sidebar-custom-reset').click();
	await expect(page.locator('#sidebar-pinned #open-table')).toHaveCount(0);
});

test('the order chosen in 自定义侧栏 is the order of the pinned rows, and is kept', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#open-apps-menu').click();
	await page.locator('#open-sidebar-custom').click();
	await pin(page, '全部页面');
	await pin(page, '资料库');
	const order = () => page.locator('#sidebar-pinned > button').evaluateAll((rows) => rows.map((row) => row.id));
	await expect.poll(order).toEqual(['open-table', 'open-drive']);
	await page.locator('#sidebar-custom').getByRole('button', { name: '下移：全部页面' }).click();
	await expect.poll(order).toEqual(['open-drive', 'open-table']);
	await page.keyboard.press('Escape');
	await page.reload();
	await expect.poll(order).toEqual(['open-drive', 'open-table']);
});

test('the pages starred are rows under 常用, dragged into an order that is kept; the open one is on', async ({ page }) => {
	await page.addInitScript(([first, second]) => {
		try {
			if (!localStorage.getItem('retainnote.favorites')) localStorage.setItem('retainnote.favorites', JSON.stringify([first, second]));
		} catch {}
	}, [slug, other]);
	await openRetainNote(page);
	const rows = page.locator('#favorites .favorite-row');
	await expect(rows).toHaveText(['RetainNote 测试夹具', '第二个常用页']);
	await expect(rows.first()).toHaveAttribute('aria-pressed', 'true');
	await expect(rows.last()).toHaveAttribute('aria-pressed', 'false');
	await rows.last().dragTo(rows.first());
	await expect(rows).toHaveText(['第二个常用页', 'RetainNote 测试夹具']);
	await page.reload();
	await expect(page.locator('#favorites .favorite-row')).toHaveText(['第二个常用页', 'RetainNote 测试夹具']);
});

test('the pages and the conversations switch straight over; a sideways swipe along them goes to the other', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#article-list').hover();
	await page.mouse.wheel(150, 0);
	await expect(page.locator('#sidebar-pane-chats')).toBeVisible();
	await expect(page.locator('#chat-list')).toBeVisible();
	await expect(page.locator('#article-list')).toBeHidden();
	await page.locator('#chat-list').hover();
	await page.waitForTimeout(400);
	await page.mouse.wheel(-150, 0);
	await expect(page.locator('#sidebar-pane-pages')).toBeVisible();
	await expect(page.locator('#article-list')).toBeVisible();
});
