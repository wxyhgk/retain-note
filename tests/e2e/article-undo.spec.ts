import { expect, test } from '@playwright/test';

import { editFixture, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, saveStatus, writeArticle } from './retainnote.ts';

// Each article keeps its own undo (SiYuan's): another opened and this one again, unchanged since, ⌘Z goes back over
// what was done before it was left. Changed on disk meanwhile, it is read anew.

test.beforeEach(() => {
	resetFixture();
	writeArticle('undo-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
});
test.afterEach(() => removeArticle('undo-other'));

test('back from another article, ⌘Z still takes back what was typed before it was left', async ({ page }) => {
	await openRetainNote(page);
	const title = page.locator('#breadcrumb-title');
	await editor(page).getByText('结尾段落。', { exact: true }).click();
	await page.keyboard.press('ControlOrMeta+ArrowRight');
	await page.keyboard.type('加上的字');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');

	await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
	await expect(title).toHaveText('另一页');
	await expect(editor(page)).toContainText('另一页的正文。');
	await page.locator('#go-back').click();
	await expect(title).toHaveText('RetainNote 测试夹具');
	await expect(editor(page)).toContainText('结尾段落。加上的字');

	await editor(page).getByText('结尾段落。加上的字').click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor(page).getByText('结尾段落。', { exact: true })).toBeVisible();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toMatch(/\n结尾段落。\n$/u);
});

test('changed on disk while another was open, it is read anew: what was typed before is not brought back by ⌘Z', async ({ page }) => {
	await openRetainNote(page);
	const title = page.locator('#breadcrumb-title');
	await editor(page).getByText('结尾段落。', { exact: true }).click();
	await page.keyboard.press('ControlOrMeta+ArrowRight');
	await page.keyboard.type('加上的字');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
	await expect(title).toHaveText('另一页');
	editFixture((markdown) => markdown.replace('结尾段落。加上的字', '终端改过的结尾'));
	await page.locator('#go-back').click();
	await expect(title).toHaveText('RetainNote 测试夹具');
	await expect(editor(page)).toContainText('终端改过的结尾');
	await editor(page).getByText('终端改过的结尾').click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor(page)).toContainText('终端改过的结尾');
	await expect(editor(page)).not.toContainText('加上的字');
});
