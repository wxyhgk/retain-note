import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { editor, openRetainNote, resetFixture, saveStatus, savedMarkdown, slug, writeFixtureFile } from './retainnote.ts';

// 历史版本, as Notion's page history: what is written is kept every ten minutes as it is saved (the article as it
// was before the save), besides the versions kept before changes on disk; any of them is compared with the article
// and brought back, through review.

test.beforeEach(() => {
	resetFixture();
	rmSync(join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'ai', 'history'), { recursive: true, force: true });
});

test('a save keeps the article as it was before; saved again soon, nothing more; it comes back through review', async ({ page }) => {
	await openRetainNote(page);
	const before = savedMarkdown();
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('第一次写的');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	await page.keyboard.type('，又写的');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');

	await page.locator('#page-menu').click();
	await page.getByText('历史版本…').click();
	const history = page.locator('#history-dialog');
	await expect(history.locator('.history-day')).toHaveText(['今天']);
	await expect(history.locator('.history-reason')).toHaveText(['自动存档']);
	// The version is shown as a page before it is brought back.
	await expect(history.locator('.history-title')).toHaveText('RetainNote 测试夹具');
	await expect(history.locator('.template-preview')).toContainText('结尾段落。');
	await expect(history.locator('.template-preview')).not.toContainText('第一次写的');
	await history.getByRole('button', { name: '对比并恢复' }).click();
	await expect(page.locator('#review-count')).toHaveText(/^这个历史版本和现在有 \d+ 处不同$/u);
	await page.locator('#review-bar').getByRole('button', { name: '全部接受' }).click();
	await expect(editor(page)).not.toContainText('第一次写的');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toBe(before);
});

/** Versions kept as the server names them (article-history.mjs), `minutes` ago. */
function keepVersions(versions: Array<{ minutes: number; text: string }>): void {
	const folder = join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'ai', 'history');
	mkdirSync(folder, { recursive: true });
	for (const { minutes, text } of versions) {
		const stamp = new Date(Date.now() - minutes * 60_000).toISOString().replaceAll(/[:.]/gu, '-').slice(0, -1);
		writeFileSync(join(folder, `${stamp}-edit.md`), `---\ntitle: '河边的一天'\ndescription: ''\npubDate: '2026-10-13'\ndraft: true\n---\n\n${text}\n\n![图](./img/plot.png)\n`);
	}
}

test('the versions are gone through with the keys, each shown; one that cannot be read is tried again; it fits a phone', async ({ page }, info) => {
	writeFixtureFile('img/plot.png', readFileSync(new URL('./fixtures/plot.png', import.meta.url)));
	keepVersions([{ minutes: 30, text: '后来写的一句。' }, { minutes: 60 * 24 * 3, text: '最早写的一句。' }]);
	let refuse = true;
	await page.route('**/history/**', (route) => (refuse && route.request().url().includes('-edit') ? route.abort() : route.continue()));
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	await page.getByText('历史版本…').click();
	const history = page.locator('#history-dialog');
	const items = history.locator('.history-item');
	await expect(items).toHaveCount(2);
	await expect(items.first()).toBeFocused();
	await expect(history.locator('#history-restore')).toBeDisabled();
	refuse = false;
	await history.getByRole('button', { name: '重试' }).click();
	await expect(history.locator('.template-preview')).toContainText('后来写的一句。');
	await expect.poll(() => history.locator('.template-preview img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
	await page.screenshot({ path: info.outputPath('history.png') });

	await items.first().focus();
	await page.keyboard.press('ArrowDown');
	await expect(items.nth(1)).toBeFocused();
	await expect(items.nth(1)).toHaveAttribute('aria-current', 'true');
	await expect(history.locator('.template-preview')).toContainText('最早写的一句。');

	await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
	await page.setViewportSize({ width: 340, height: 680 });
	const box = (await history.boundingBox())!;
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(340);
	await expect(history.locator('#history-restore')).toBeInViewport({ ratio: 1 });
	await page.screenshot({ path: info.outputPath('history-narrow.png') });
	await page.keyboard.press('Escape');
	await expect(history).toBeHidden();
});
