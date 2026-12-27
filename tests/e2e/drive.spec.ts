import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { driveHas, editor, fixtureHas, openRetainNote, removeArticle, resetDrive, resetFixture, savedMarkdown, saveStatus, writeArticle, openFunction } from './retainnote.ts';

// The drive (资料库): a folder of the author's, browsed in the RetainNote, its files previewed and copied into articles.

const fixture = (name: string) => readFileSync(new URL(`./fixtures/office/${name}`, import.meta.url));
const page_ = (page: Page): Locator => page.locator('#drive-view');
const pane = (page: Page): Locator => page.locator('#side-drive');
const row = (where: Locator, path: string): Locator => where.locator(`.drive-row[data-path="${path}"]`);
const status = (where: Locator): Locator => where.locator('.drive-status');

test.beforeEach(async ({ page }) => {
	resetFixture();
	resetDrive({
		'组会/第 3 次组会 (定稿).pptx': fixture('slides.pptx'),
		'组会/2026 秋/优化报告.docx': fixture('report.docx'),
		'计算输出/water opt.log': ' SCF Done:  E(RB3LYP) =  -76.4089 A.U.\n',
	});
	await openRetainNote(page);
});

test('the drive is a page of its own: folders opened, crumbs back, the article kept behind it', async ({ page }) => {
	await openFunction(page, '#open-drive');
	await expect(page.locator('.crepe-host')).toBeHidden();
	await expect(page_(page).locator('.drive-row:not(.drive-head) .drive-name')).toHaveText(['计算输出', '组会']);
	await row(page_(page), '组会').dblclick();
	await expect(page_(page).locator('.drive-row:not(.drive-head) .drive-name')).toHaveText(['2026 秋', '第 3 次组会 (定稿).pptx']);
	await expect(page).toHaveURL(/drive=%E7%BB%84%E4%BC%9A/u);
	await expect(row(page_(page), '组会/第 3 次组会 (定稿).pptx').locator('.drive-size')).toHaveText(/KB$/u);

	// A file opens in the page's viewer.
	await row(page_(page), '组会/第 3 次组会 (定稿).pptx').dblclick();
	await expect(page.locator('.office-viewer-body')).toContainText('水分子几何优化');
	await page.keyboard.press('Escape');

	await page_(page).locator('.drive-crumb').first().click();
	await expect(row(page_(page), '计算输出')).toBeVisible();

	// Back to the article from the sidebar.
	await page.locator('#article-list').getByText('RetainNote 测试夹具').click();
	await expect(page.locator('.crepe-host')).toBeVisible();
	await expect(page_(page)).toBeHidden();
	await expect(page).not.toHaveURL(/drive=/u);
});

test('uploads, a new folder named, a file moved into it, trashed and put back', async ({ page }) => {
	await openFunction(page, '#open-drive');
	const list = page_(page).locator('.drive-list');
	await expect(row(page_(page), '组会')).toBeVisible();

	// A file dropped in from the desktop.
	await list.evaluate((target) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['C 0 0 0\n'], 'methane draft.xyz', { type: 'chemical/x-xyz' }));
		target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
	});
	await expect(status(page_(page))).toHaveText('已上传 methane draft.xyz');
	expect(driveHas('methane draft.xyz')).toBe(true);

	await page_(page).getByRole('button', { name: '新建文件夹' }).click();
	const name = page_(page).locator('.drive-name-input');
	await expect(name).toHaveValue('新建文件夹');
	await name.fill('草稿 (旧)');
	await name.press('Enter');
	await expect(row(page_(page), '草稿 (旧)')).toBeVisible();

	await row(page_(page), 'methane draft.xyz').dragTo(row(page_(page), '草稿 (旧)'));
	await expect(row(page_(page), 'methane draft.xyz')).toHaveCount(0);
	expect(driveHas('草稿 (旧)/methane draft.xyz')).toBe(true);
	// The side panel's list shows it too.
	await page.locator('#side-tab-drive').click();
	await expect(row(pane(page), '草稿 (旧)')).toBeVisible();

	await row(page_(page), '草稿 (旧)').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	await expect(row(page_(page), '草稿 (旧)')).toHaveCount(0);
	expect(driveHas('草稿 (旧)')).toBe(false);
	await page.locator('.retainnote-toast').getByRole('button', { name: '撤销' }).click();
	await expect(row(page_(page), '草稿 (旧)')).toBeVisible();
	expect(driveHas('草稿 (旧)/methane draft.xyz')).toBe(true);
});

test('a file of the drive goes into the article as a copy: from the menu, and dragged from the side panel', async ({ page }) => {
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');

	await openFunction(page, '#open-drive');
	await row(page_(page), '计算输出').dblclick();
	await row(page_(page), '计算输出/water opt.log').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '插入到《RetainNote 测试夹具》' }).click();
	await expect(status(page_(page))).toHaveText('已复制到页面并插入：water opt.log');
	expect(fixtureHas('assets/water-opt.log')).toBe(true);

	await page.locator('#article-list').getByText('RetainNote 测试夹具').click();
	await expect(editor(page).locator('.code-file-figure, figure', { hasText: 'SCF Done' }).first()).toBeVisible();

	await page.locator('#side-tab-drive').click();
	await row(pane(page), '组会').dblclick();
	const target = editor(page).locator('p', { hasText: '结尾段落' });
	await target.scrollIntoViewIfNeeded();
	const box = (await target.boundingBox())!;
	await page.evaluate(({ x, y }) => {
		const transfer = new DataTransfer();
		transfer.setData('application/x-retainnote-drive', '组会/第 3 次组会 (定稿).pptx');
		document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
	}, { x: box.x + box.width - 2, y: box.y + box.height / 2 });
	await expect(editor(page).locator('.office-card .office-card-name')).toHaveText('第-3-次组会-定稿.pptx');
	expect(fixtureHas('assets/第-3-次组会-定稿.pptx')).toBe(true);
	await page.waitForTimeout(500);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('[第-3-次组会-定稿.pptx](./assets/第-3-次组会-定稿.pptx)');
	expect(savedMarkdown()).toContain('@file ./assets/water-opt.log');
});

test('⌘K finds files of the drive by their words, and shows the one chosen', async ({ page }) => {
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('收敛四项');
	const found = page.locator('.quick-find-item', { has: page.locator('.quick-find-icon.is-drive') });
	await expect(found.locator('.quick-find-title')).toHaveText(['优化报告.docx', '第 3 次组会 (定稿).pptx'], { timeout: 20_000 });
	await expect(found.first().locator('.quick-find-snippet')).toHaveText('收敛四项都达标。');
	await found.first().click();
	await expect(page_(page)).toBeVisible();
	await expect(row(page_(page), '组会/2026 秋/优化报告.docx')).toHaveAttribute('aria-selected', 'true');
	// The words are kept beside the drive, for an AI to read.
	expect(driveHas('.retainnote-text/组会/2026 秋/优化报告.docx.txt')).toBe(true);
	await expect(page_(page).locator('.drive-name', { hasText: '.retainnote-text' })).toHaveCount(0);
});

test('⌘K finds a file attached to a page by its words (its assets/), after the pages; chosen, the page opened and the file shown', async ({ page }) => {
	writeArticle('attached-report', '---\ntitle: 带附件的页面\npubDate: 2026-10-01\ndraft: true\n---\n\n正文没有那几个字。\n');
	mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, 'attached-report', 'assets'), { recursive: true });
	writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, 'attached-report', 'assets', '组会报告.docx'), fixture('report.docx'));
	try {
		await page.reload();
		await page.keyboard.press('ControlOrMeta+k');
		const attached = page.locator('.quick-find-item', { has: page.locator('.quick-find-where') });
		// Looked for again till it is there: the pages' files are looked through at most every five seconds
		// (article-files-text.mjs `staleAfter`), and the test before may just have searched.
		await expect(async () => {
			await page.locator('#quick-find-input').fill('');
			await page.locator('#quick-find-input').fill('收敛四项');
			await expect(attached.locator('.quick-find-title')).toHaveText(['组会报告.docx「带附件的页面」的附件'], { timeout: 2000 });
		}).toPass({ timeout: 20_000 });
		await expect(attached.locator('.quick-find-snippet')).toHaveText('收敛四项都达标。');
		// After it, the drive's (they follow the pages' own).
		const titles = await page.locator('.quick-find-item .quick-find-title').allTextContents();
		expect(titles.indexOf('组会报告.docx「带附件的页面」的附件')).toBeLessThan(titles.indexOf('优化报告.docx'));
		await attached.click();
		await expect(page.locator('#article-title-input')).toHaveValue('带附件的页面');
		await expect(page.locator('.office-viewer-body')).toContainText('水分子的几何优化报告');
		// Its words kept in the notes' cache, not beside the page.
		const blog = process.env.RETAINNOTE_BLOG_DIR!;
		expect(existsSync(join(blog, '.retainnote-cache', 'file-text', 'attached-report', 'assets', '组会报告.docx.txt'))).toBe(true);
		expect(existsSync(join(blog, 'attached-report', 'assets', '.retainnote-text'))).toBe(false);
	} finally {
		removeArticle('attached-report');
	}
});

test('问 AI: the file and where its words are, typed into a shell in the drive', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('retainnote.terminal-cwd', 'drive'));
	await page.reload();
	await openFunction(page, '#open-drive');
	await row(page_(page), '组会').dblclick();
	await row(page_(page), '组会/第 3 次组会 (定稿).pptx').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '问 AI' }).click();
	await expect(page.locator('#terminal-screen')).toHaveAttribute('data-state', 'running', { timeout: 120_000 });
	await expect(page.locator('#terminal-cwd')).toHaveText(/^retainnote-drive-.+\/$/u);
	const rows = page.locator('#terminal-screen .xterm-rows');
	// Without spaces on either side: where the shell's lines wrap (after its prompt, as long as it is) a space may go.
	const spaceless = (text: string) => text.replace(/\s+/gu, '');
	await expect.poll(async () => spaceless(await rows.innerText()), { timeout: 20_000 })
		.toContain(spaceless('资料库里的 组会/第 3 次组会 (定稿).pptx（文字版：.retainnote-text/组会/第 3 次组会 (定稿).pptx.txt）。要求：'));
});
