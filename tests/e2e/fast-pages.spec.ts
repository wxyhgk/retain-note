import { expect, test } from '@playwright/test';

import { caretAfter, editFixture, editor, removeArticle, resetFixture, saveStatus, slug, writeArticle } from './retainnote.ts';

const other = 'cache-other';
const article = (name: string) => '---\ntitle: ' + name + '\ndescription: ""\npubDate: 2026-10-01\ndraft: true\n---\n\n' + name + '正文。\n';
test.beforeEach(() => {
	resetFixture();
	writeArticle(slug, article('甲页'));
	writeArticle(other, article('乙页'));
});
test.afterEach(() => {
	removeArticle(other);
	resetFixture();
});

test('reopening two clean pages validates stamps and reuses the response, unless changed on disk', async ({ page }) => {
	const bodies: string[] = [];
	const checks: string[] = [];
	page.on('request', request => {
		const path = new URL(request.url()).pathname;
		if (request.method() !== 'GET') return;
		for (const id of [slug, other]) {
			const base = '/api/retainnote/articles/' + id;
			if (path === base) bodies.push(id);
			if (path === base + '/body-version') checks.push(id);
		}
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/retainnote?article=' + slug);
	const open = async (name: string) => {
		await page.locator('#article-list .page-row', { hasText: name }).click();
		await expect(page.locator('#article-title-input')).toHaveValue(name);
		await expect(saveStatus(page)).toHaveText('已载入');
	};
	await expect(editor(page)).toContainText('甲页正文。');
	await expect(saveStatus(page)).toHaveText('已载入');
	for (const name of ['乙页', '甲页', '乙页', '甲页', '乙页', '甲页']) {
		await open(name);
		await expect(editor(page)).toContainText(name + '正文。');
	}
	expect(bodies).toEqual([slug, other]);
	expect(checks).toEqual([slug, other, slug, other, slug]);

	await open('乙页');
	editFixture(text => text.replace('甲页正文。', '修改正文。'));
	await open('甲页');
	await expect(editor(page)).toContainText('修改正文。');
	expect(bodies).toEqual([slug, other, slug]);
});

test('a warm page recovers its text selection, independently of the other page', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/retainnote?article=' + slug);
	await expect(saveStatus(page)).toHaveText('已载入');
	await caretAfter(page, '甲页正文。');
	await page.keyboard.press('Shift+ArrowLeft');
	await page.keyboard.press('Shift+ArrowLeft');
	const selection = () => page.evaluate(() => window.getSelection()?.toString());
	await expect.poll(selection).toBe('文。');
	await page.locator('#article-list .page-row', { hasText: '乙页' }).click();
	await expect(editor(page)).toContainText('乙页正文。');
	await expect(saveStatus(page)).toHaveText('已载入');
	await caretAfter(page, '乙页正文。');
	await page.locator('.page-strip .strip-page', { hasText: '甲页' }).click();
	await expect(editor(page)).toContainText('甲页正文。');
	await expect(saveStatus(page)).toHaveText('已载入');
	await editor(page).focus();
	await expect.poll(selection).toBe('文。');
});
