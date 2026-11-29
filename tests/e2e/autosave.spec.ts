import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { editor, openRetainNote, resetFixture, saveStatus, savedMarkdown, slug } from './retainnote.ts';

test.beforeEach(() => resetFixture());

test('edits save themselves once typing stops', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 300 });
	await editor(page).getByText(/^结尾段落。/).click();
	await page.keyboard.press('End');
	await page.keyboard.type('自己保存');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。自己保存');
});

test('⌘S right after typing saves what was just typed', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).getByText(/^结尾段落。/).click();
	await page.keyboard.press('End');
	// No wait: the editor reports typing a moment late, and ⌘S does not wait for it.
	await page.keyboard.type('马上保存');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。马上保存');
});

test('unsaved and failed-save status stays visible in a narrow window', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 250 });
	await page.route(`**/api/retainnote/articles/${slug}`, async (route) => {
		if (route.request().method() === 'PUT') {
			await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '测试保存失败' }) });
			return;
		}
		await route.continue();
	});
	await editor(page).getByText(/^结尾段落。/).click();
	await page.keyboard.press('End');
	await page.keyboard.type('保留修改');
	await expect(saveStatus(page)).toContainText('测试保存失败，稍后自动重试');
	await page.setViewportSize({ width: 640, height: 760 });
	await expect(saveStatus(page)).toBeVisible();
	await expect(saveStatus(page)).toContainText('测试保存失败，稍后自动重试');
});

test('what is typed while a save is under way is saved next', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 300 });
	let release!: () => void;
	const held = new Promise<void>((resolve) => { release = resolve; });
	let saves = 0;
	await page.route(`**/api/retainnote/articles/${slug}`, async (route) => {
		if (route.request().method() === 'PUT' && ++saves === 1) await held;
		await route.continue();
	});
	await editor(page).getByText(/^结尾段落。/).click();
	await page.keyboard.press('End');
	await page.keyboard.type('先');
	await expect(saveStatus(page)).toHaveText('正在保存…');
	await page.keyboard.type('后');
	release();
	await expect(saveStatus(page)).toHaveText('已保存');
	await expect.poll(savedMarkdown).toContain('结尾段落。先后');
	expect(saves).toBe(2);
});

test('opening another article saves this one first, without asking', async ({ page }) => {
	const other = join(process.env.RETAINNOTE_BLOG_DIR!, 'another-article');
	cpSync(join(process.env.RETAINNOTE_BLOG_DIR!, slug), other, { recursive: true });
	try {
		let dialogs = 0;
		page.on('dialog', (dialog) => { dialogs += 1; void dialog.dismiss(); });
		await openRetainNote(page);
		await editor(page).getByText(/^结尾段落。/).click();
		await page.keyboard.press('End');
		await page.keyboard.type('切换前');
		await expect(saveStatus(page)).toHaveText('未保存');
		await page.locator('.page-row:not(.active)').click();
		await expect(page).toHaveURL(/article=another-article/);
		await expect.poll(savedMarkdown).toContain('结尾段落。切换前');
		expect(dialogs).toBe(0);
	} finally {
		rmSync(other, { recursive: true, force: true });
	}
});

test('a save that meets a change on disk asks nothing: the change elsewhere is merged with the edits, and both saved', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 300 });
	let release!: () => void;
	const held = new Promise<void>((resolve) => { release = resolve; });
	let saves = 0;
	await page.route(`**/api/retainnote/articles/${slug}`, async (route) => {
		if (route.request().method() === 'PUT' && ++saves === 1) await held;
		await route.continue();
	});
	let dialogs = 0;
	page.on('dialog', (dialog) => { dialogs += 1; void dialog.dismiss(); });
	await editor(page).getByText(/^结尾段落。/).click();
	await page.keyboard.press('End');
	await page.keyboard.type('我的改动');
	await expect(saveStatus(page)).toHaveText('正在保存…');

	const file = join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md');
	writeFileSync(file, readFileSync(file, 'utf8').replace('开头段落', '终端改过的开头'));
	release();

	await expect(page.locator('.retainnote-toast')).toContainText('已合并磁盘上的改动（1 处）');
	await expect(page.locator('#review-bar')).toBeHidden();
	await expect(saveStatus(page)).toHaveText('已保存');
	await expect.poll(savedMarkdown).toContain('结尾段落。我的改动');
	expect(savedMarkdown()).toContain('终端改过的开头');
	expect(dialogs).toBe(0);
});
