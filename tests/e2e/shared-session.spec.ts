import { expect, test, type Page } from '@playwright/test';
import { editFixture, editor, removeArticle, resetFixtureFolder, savedMarkdown, slug, writeArticle } from './retainnote.ts';

const other = 'shared-session-other';
const pageText = '---\ntitle: 春日散步\npubDate: 2026-12-25\ndraft: true\ndescription: 共享样例\ntags: [生活]\n---\n从河边出发。\n\n## 路线\n\n- [ ] 准备相机\n';
const doc = (p: Page) => p.locator('#crepe-editor .ProseMirror');
const strip = (p: Page) => p.locator('.page-strip .strip-page');
async function open(page: Page) {
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
}
async function enter(page: Page) {
	const original = await doc(page).elementHandle();
	await page.locator('#share-page').click();
	await expect(page.getByLabel('邀请权限')).toBeVisible();
	if (!(await page.locator('dialog .rn-link').count())) {
		await page.getByLabel('邀请权限').selectOption('edit');
		await page.getByRole('button', { name: '创建链接', exact: true }).click();
		await expect(page.locator('dialog .rn-link')).toHaveCount(1);
	}
	await page.getByRole('button', { name: '关闭共享窗口' }).click();
	await expect(page.locator('[data-page-share] [aria-label="在线成员"]')).toBeVisible();
	expect(await doc(page).evaluate((node, first) => node === first, original)).toBe(true);
	await expect(page.locator('.rn-source, .rn-toolbar')).toHaveCount(0);
	await expect(page.locator('.article-title-input').first()).toBeEditable();
	await expect(doc(page)).toBeVisible();
	await expect(doc(page).getByRole('heading', { name: '路线' })).toBeVisible();
	await expect(page.locator('dialog.rn-dialog')).toBeHidden();
	await expect(page.locator('#open-search')).toBeVisible();
}
test.beforeEach(async () => {
	await resetFixtureFolder();
	writeArticle(slug, pageText);
	writeArticle(other, '---\ntitle: 带回的照片\npubDate: 2026-12-26\ndraft: true\ndescription: 另一个页面\n---\n第二页。\n');
});
test.afterEach(async () => {
	removeArticle(other);
	await resetFixtureFolder();
});

test('switching a tab while typing checkpoints the current shared page before opening another one', async ({ page }, info) => {
	await page.setViewportSize({ width: 1480, height: 900 });
	await open(page);
	await page.locator('#quick-find-dialog').waitFor({ state: 'hidden' });
	await page.locator('.strip-add').click();
	await page.locator('#quick-find-input').fill('带回的照片');
	await page.locator('#quick-find-dialog .quick-find-item').filter({ hasText: '带回的照片' }).first().click();
	await expect(editor(page)).toContainText('第二页');
	await strip(page).filter({ hasText: '春日散步' }).click();
	await expect(editor(page)).toContainText('河边');
	await enter(page);
	await doc(page).locator('p').first().click();
	await page.keyboard.press('Home');
	await page.keyboard.insertText('出发前，');
	await expect(doc(page)).toContainText('出发前，从河边出发。');
	await strip(page).filter({ hasText: '带回的照片' }).click();
	await expect(page.locator('[data-page-share]')).toHaveCount(0);
	await expect(editor(page)).toContainText('第二页');
	expect(savedMarkdown()).toBe(pageText.replace('从河边', '出发前，从河边'));
	await strip(page).filter({ hasText: '春日散步' }).click();
	await expect(editor(page)).toContainText('出发前，从河边出发。');
	await expect(page.locator('[data-page-share] [aria-label="在线成员"]')).toBeVisible();
	await expect(doc(page)).toContainText('出发前，从河边出发。');
	await page.screenshot({ path: info.outputPath('shared-note.png') });
	await page.locator('#share-page').click();
	await expect(page.getByLabel('邀请权限')).toBeVisible();
});

test('two in-place editors converge on concurrent changes and keep external changes', async ({ page, browser }, info) => {
	const second = await browser.newPage({ viewport: { width: 1480, height: 900 } });
	const errors: string[] = [];
	try {
		for (const client of [page, second]) {
			client.on('pageerror', err => errors.push(err.message));
			await open(client);
			await enter(client);
			await doc(client).locator('p').first().click();
			await client.keyboard.press('Home');
		}
		await Promise.all([page.keyboard.insertText('清晨，'), second.keyboard.insertText('☀️')]);
		for (const client of [page, second]) {
			await expect(doc(client)).toContainText('清晨，');
			await expect(doc(client)).toContainText('☀️');
			await expect(client.locator('[data-page-share] [aria-label="在线成员"]')).toHaveAttribute('title', /已保存/);
		}
		// A caret widget can add a visual line break to innerText.
		expect(await doc(page).textContent()).toBe(await doc(second).textContent());
		expect(savedMarkdown()).toContain('清晨，');
		expect(savedMarkdown()).toContain('☀️');
		await page.bringToFront();
		await page.locator('#article-title-input').fill('春日的散步');
		await page.keyboard.press('Tab');
		await expect.poll(savedMarkdown).toContain('春日的散步');
		await expect(second.locator('.article-title-input').first()).toHaveValue('春日的散步');
		expect(savedMarkdown()).toContain('春日的散步');
		expect(savedMarkdown()).toContain('清晨，');
		editFixture(text => text.replace('准备相机', '带好相机和笔记本'));
		for (const client of [page, second]) await expect(doc(client)).toContainText('带好相机和笔记本');
		await second.screenshot({ path: info.outputPath('shared-pair.png') });
		expect(errors).toEqual([]);
	} finally {
		await second.close();
	}
});

test('sharing decorates the current note without replacing its document, title, shortcuts or block menu', async ({ page }, info) => {
	await open(page);
	const body = await doc(page).elementHandle();
	const title = await page.locator('.article-title-input').first().elementHandle();
	await enter(page);
	await doc(page).locator('p').first().click();
	await page.keyboard.press('End');
	await page.keyboard.insertText('沿途风景');
	await expect(doc(page)).toContainText('沿途风景');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(doc(page)).not.toContainText('沿途风景');
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(doc(page)).toContainText('沿途风景');
	await page.keyboard.press('Enter');
	await page.keyboard.press('/');
	await expect(page.locator('.milkdown-slash-menu')).toBeVisible();
	await page.screenshot({ path: info.outputPath('native-menu.png') });
	await page.keyboard.press('Escape');
	expect(await doc(page).evaluate((node, first) => node === first, body)).toBe(true);
	expect(await page.locator('.article-title-input').first().evaluate((node, first) => node === first, title)).toBe(true);
});
