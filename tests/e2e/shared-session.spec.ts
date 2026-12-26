import { expect, test, type Page } from '@playwright/test';
import { editFixture, editor, removeArticle, resetFixture, savedMarkdown, slug, writeArticle } from './retainnote.ts';

const other = 'shared-session-other';
const pageText = '---\ntitle: 春日散步\ndescription: 共享样例\ntags: [生活]\n---\n从河边出发。\n\n## 路线\n\n- [ ] 准备相机\n';
const doc = (p: Page) => p.locator('.editor-panel [data-page-share] .rn-source .ProseMirror');
const strip = (p: Page) => p.locator('.page-strip .strip-page');
async function open(page: Page) {
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
}
async function enter(page: Page) {
	await page.locator('#share-page').click();
	await page.getByRole('button', { name: /进入协作编辑/u }).click();
	await expect(doc(page)).toBeVisible();
	await expect(doc(page).getByRole('heading', { name: '路线' })).toBeVisible();
	await expect(page.locator('dialog.rn-dialog')).toBeHidden();
	await expect(page.locator('#open-search')).toBeVisible();
}
test.beforeEach(() => {
	resetFixture();
	writeArticle(slug, pageText);
	writeArticle(other, '---\ntitle: 带回的照片\ndescription: 另一个页面\n---\n第二页。\n');
});
test.afterEach(() => {
	removeArticle(other);
	resetFixture();
});

test('switching a tab while typing checkpoints the current shared page before opening another one', async ({ page }, info) => {
	await page.setViewportSize({ width: 1480, height: 900 });
	await open(page);
	await page.locator('#quick-find-dialog').waitFor({ state: 'hidden' });
	await page.locator('#open-search').click();
	await page.locator('#quick-find-input').fill('带回的照片');
	await page.locator('#quick-find-dialog .quick-find-item').filter({ hasText: '带回的照片' }).first().click();
	await expect(editor(page)).toContainText('第二页');
	await strip(page).filter({ hasText: '春日散步' }).click();
	await expect(editor(page)).toContainText('河边');
	await enter(page);
	await doc(page).click();
	await page.keyboard.press('Control+Home');
	await page.keyboard.insertText('出发前，');
	await expect(doc(page)).toContainText('出发前，从河边出发。');
	await strip(page).filter({ hasText: '带回的照片' }).click();
	await expect(page.locator('[data-page-share]')).toHaveCount(0);
	await expect(editor(page)).toContainText('第二页');
	expect(savedMarkdown()).toBe(pageText.replace('从河边', '出发前，从河边'));
	await strip(page).filter({ hasText: '春日散步' }).click();
	await expect(editor(page)).toContainText('出发前，从河边出发。');
	await enter(page);
	await expect(doc(page)).toContainText('出发前，从河边出发。');
	await page.screenshot({ path: info.outputPath('shared-note.png') });
	await page.locator('#share-page').click();
	await expect(page.locator('.rn-rail')).toBeVisible();
});

test('two in-place editors converge on concurrent changes and keep external changes', async ({ page, browser }, info) => {
	const second = await browser.newPage({ viewport: { width: 1480, height: 900 } });
	const errors: string[] = [];
	try {
		for (const client of [page, second]) {
			client.on('pageerror', err => errors.push(err.message));
			await open(client);
			await enter(client);
			await doc(client).click();
			await client.keyboard.press('Control+Home');
		}
		await Promise.all([page.keyboard.insertText('清晨，'), second.keyboard.insertText('☀️')]);
		for (const client of [page, second]) {
			await expect(doc(client)).toContainText('清晨，');
			await expect(doc(client)).toContainText('☀️');
			await expect(client.locator('.rn-status')).toHaveText('已保存');
		}
		// A caret widget can add a visual line break to innerText.
		expect(await doc(page).textContent()).toBe(await doc(second).textContent());
		expect(savedMarkdown()).toContain('清晨，');
		expect(savedMarkdown()).toContain('☀️');
		editFixture(text => text.replace('准备相机', '带好相机和笔记本'));
		for (const client of [page, second]) await expect(doc(client)).toContainText('带好相机和笔记本');
		await second.screenshot({ path: info.outputPath('shared-pair.png') });
		expect(errors).toEqual([]);
	} finally {
		await second.close();
	}
});
