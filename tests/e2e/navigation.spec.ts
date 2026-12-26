import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { blogHasArticle, fixtureHas, openRetainNote, removeArticle, resetFixture, slug, workspaceMenu, writeArticle, writeFixtureFile } from './retainnote.ts';

// Getting about as in Notion: ⌘K finds titles and text, ⋯ on a row, the trash.

const TITLE = 'RetainNote 测试夹具';
const COPY = `${slug}-copy`;
const PLOT = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
const row = (page: Page, title: string) => page.locator('.page-item', { has: page.locator('.page-row', { hasText: title }) });

test.beforeEach(() => {
	removeArticle(COPY);
	resetFixture();
});
test.afterAll(() => {
	removeArticle(COPY);
	resetFixture();
});

test('⌘K finds an article by its text, and opening it shows where', async ({ page }) => {
	await openRetainNote(page);
	await page.keyboard.press('ControlOrMeta+k');
	const dialog = page.locator('#quick-find-dialog');
	await expect(dialog).toBeVisible();
	await page.locator('#quick-find-input').fill('结尾段');
	const result = dialog.locator('.quick-find-item').first();
	await expect(result.locator('.quick-find-title')).toHaveText(TITLE);
	await expect(result.locator('.quick-find-snippet mark')).toHaveText('结尾段');
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	// Marked where it is: the mark lies over the paragraph that holds it, which is in view.
	const mark = await page.locator('.editor-scroll .search-flash').boundingBox();
	const paragraph = page.locator('.ProseMirror p', { hasText: '结尾段落' });
	await expect(paragraph).toBeInViewport();
	const box = (await paragraph.boundingBox())!;
	expect(mark && Math.abs(mark.y - box.y) < 8 && Math.abs(mark.height - box.height) < 10).toBe(true);

	await page.locator('#open-search').click();
	await page.locator('#quick-find-input').fill('没有这样的字');
	await expect(dialog.locator('.quick-find-empty')).toHaveText('没有找到');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test('⌘K finds a page by its pinyin, whole, by initials or cut short, a word allowed in the page above; the text by every word', async ({ page }) => {
	writeArticle('pinyin-parent', '---\ntitle: 课题\npubDate: 2026-10-01\ndraft: true\n---\n\n上面的页面。\n');
	writeArticle('pinyin-weekly', '---\ntitle: 周报\nparent: pinyin-parent\npubDate: 2026-10-01\ndraft: true\n---\n\n这周算了过渡态，\n\n虚频只有一个的才是过渡态。\n');
	writeArticle('pinyin-hf', '---\ntitle: HF 推导\npubDate: 2026-10-01\ndraft: true\n---\n\n自洽场。\n');
	try {
		await openRetainNote(page);
		await page.keyboard.press('ControlOrMeta+k');
		const dialog = page.locator('#quick-find-dialog');
		const first = dialog.locator('.quick-find-item').first();
		for (const typed of ['zhoubao', 'zb', 'zhoub', 'ke zb']) {
			await page.locator('#quick-find-input').fill(typed);
			// The path is part of the title line, so duplicate names can be distinguished.
			await expect(first.locator('.quick-find-title')).toHaveText('周报课题');
			await expect(first.locator('.quick-find-where')).toHaveText('课题');
		}
		// Where the pinyin matched, marked.
		await page.locator('#quick-find-input').fill('zb');
		await expect(first.locator('.quick-find-title mark')).toHaveText('周报');
		await page.locator('#quick-find-input').fill('hf tui');
		await expect(first.locator('.quick-find-title')).toHaveText('HF 推导');
		await expect(first.locator('.quick-find-title mark')).toHaveText(['HF', '推']);

		// The text: every word, the line where they are together, both marked.
		await page.locator('#quick-find-input').fill('虚频 过渡态');
		const found = dialog.locator('.quick-find-item', { hasText: '周报' });
		await expect(found.locator('.quick-find-snippet')).toHaveText('虚频只有一个的才是过渡态。');
		await expect(found.locator('.quick-find-snippet mark')).toHaveText(['虚频', '过渡态']);
		await page.keyboard.press('Escape');
	} finally {
		for (const folder of ['pinyin-parent', 'pinyin-weekly', 'pinyin-hf']) removeArticle(folder);
	}
});

test('a row’s ⋯ opens what can be done to it', async ({ page }) => {
	await openRetainNote(page);
	const item = row(page, TITLE);
	await item.hover();
	await item.locator('.page-more').click();
	await expect(page.getByRole('menuitem')).toHaveText(['在新标签页打开', '在旁边打开', '重命名F2', '在下面新建页面', '在侧栏新建子页面Insert', '在下面新建数据库', '加入常用', '移到…', '复制一份', '移到回收站']);
	await page.keyboard.press('Escape');
});

test('the trash lists deleted files and articles, puts them back, or deletes them for good', async ({ page }, info) => {
	rmSync(join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-trash'), { recursive: true, force: true });
	writeFixtureFile('img/plot.png', PLOT);
	await openRetainNote(page);
	page.on('dialog', (dialog) => void dialog.accept(dialog.defaultValue()));

	await page.locator('.file-row', { hasText: 'plot.png' }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	await expect.poll(() => fixtureHas('img/plot.png')).toBe(false);
	await row(page, TITLE).locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '复制一份' }).click();
	await expect(page).toHaveURL(new RegExp(`article=${COPY}`, 'u'));
	await row(page, `${TITLE}（副本）`).locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	await page.locator('#delete-page-all').click();
	await expect.poll(() => blogHasArticle(COPY)).toBe(false);

	await workspaceMenu(page, 'open-trash');
	const items = page.locator('#trash-list .trash-item');
	await expect(items.locator('.trash-name')).toHaveText([`${TITLE}（副本）`, 'img/plot.png']);
	await items.filter({ hasText: 'img/plot.png' }).getByRole('button', { name: '恢复' }).click();
	await expect(page.locator('#trash-status')).toHaveText(`已恢复 ${slug}/img/plot.png`);
	expect(fixtureHas('img/plot.png')).toBe(true);
	// Found by its name; nothing of that name says so.
	const search = page.locator('#trash-search');
	await expect(search).toBeFocused();
	await search.fill('没有这样的字');
	await expect(page.locator('#trash-list .trash-empty')).toContainText('没有找到');
	await search.fill('副本');
	await expect(items).toHaveCount(1);
	// Asked in a box over the list: the keys on 取消, Esc closes the box alone.
	const forGood = items.getByRole('button', { name: '彻底删除' });
	await forGood.click();
	const box = page.locator('#trash-purge');
	await expect(box).toContainText('删除后不能再恢复');
	await expect(box.getByRole('button', { name: '取消' })).toBeFocused();
	await page.screenshot({ path: info.outputPath('trash.png') });
	await page.keyboard.press('Escape');
	await expect(box).toHaveCount(0);
	await expect(items).toHaveCount(1);
	expect(readdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-trash', 'articles'))).toHaveLength(1);
	await forGood.click();
	await box.getByRole('button', { name: '彻底删除' }).click();
	await expect(page.locator('#trash-status')).toContainText('已彻底删除');
	await search.fill('');
	await expect(page.locator('#trash-list .trash-empty')).toBeVisible();
	expect(blogHasArticle(COPY)).toBe(false);
});

test('‹ and › in the bar go back to the page open before, and forward again', async ({ page }) => {
	writeArticle('nav-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	try {
		await openRetainNote(page);
		const title = page.locator('#breadcrumb-title');
		await expect(page.locator('#go-back')).toBeDisabled();
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(title).toHaveText('另一页');
		await page.locator('#go-back').click();
		await expect(title).toHaveText('RetainNote 测试夹具');
		await expect(page.locator('#go-back')).toBeDisabled();
		await page.locator('#go-forward').click();
		await expect(title).toHaveText('另一页');
		await expect(page.locator('#go-forward')).toBeDisabled();
	} finally {
		removeArticle('nav-other');
	}
});

test('an article gone back to is where it was read, not at its top (kept after a reload too); ⌘[ and ⌘] go back and forward', async ({ page }) => {
	const paragraphs = Array.from({ length: 80 }, (_, index) => `第 ${index + 1} 段。`).join('\n\n');
	writeArticle('nav-long', `---\ntitle: 长文\npubDate: 2026-10-01\ndraft: true\n---\n\n${paragraphs}\n`);
	writeArticle('nav-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n');
	try {
		await openRetainNote(page);
		const title = page.locator('#breadcrumb-title');
		const scroller = page.locator('.editor-scroll');
		const fifty = page.locator('.ProseMirror p', { hasText: /^第 50 段。$/u });
		/** How far the 50th paragraph is from the top of the editor. */
		const fromTop = async () => (await fifty.boundingBox())!.y - (await scroller.boundingBox())!.y;
		await page.locator('#article-list .page-row', { hasText: '长文' }).click();
		await expect(title).toHaveText('长文');
		await fifty.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		const left = await fromTop();
		// Kept a moment after the scrolling stops.
		await page.waitForTimeout(600);

		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(title).toHaveText('另一页');
		await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeLessThan(8);
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
		await page.keyboard.press('ControlOrMeta+]');
		await expect(title).toHaveText('另一页');
		// From inside a table too (the table's keys took them, as other ways to go from cell to cell).
		await page.locator('.ProseMirror td', { hasText: '二' }).click();
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
		await page.keyboard.press('ControlOrMeta+]');
		await expect(title).toHaveText('另一页');
		// Gone through quickly (back and on again before it is shown where it was): still kept where it was read, not
		// taken as read at its top (the keys that went are not the author moving in it).
		await page.locator('.ProseMirror p', { hasText: '另一页的正文' }).click();
		for (let time = 0; time < 3; time += 1) {
			await page.keyboard.press('ControlOrMeta+[');
			await page.keyboard.press('ControlOrMeta+]');
		}
		await expect(title).toHaveText('另一页');
		await page.waitForTimeout(600);
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);

		await page.goto('/retainnote?article=nav-long');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
	} finally {
		removeArticle('nav-long');
		removeArticle('nav-other');
	}
});
