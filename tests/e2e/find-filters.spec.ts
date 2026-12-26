import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// ⌘K as Notion's search (shell/dialogs/QuickFindDialog.tsx, FindFilters.tsx): the pages opened last by day, the page
// above after the title, the day at the line's end, ↵ on the line chosen; 只搜标题, 排序, 编辑日期; ⌘-click in a new tab.

const DAY = 24 * 60 * 60_000;
const PAGES = ['find-new', 'find-week', 'find-old', 'find-child', 'find-said'];
const page = (folder: string, title: string, days: number, more = '', body = '正文。') => {
	writeArticle(folder, `---\ntitle: ${title}\ndescription: ''\npubDate: 2026-10-01\ndraft: true\n${more}---\n\n${body}\n`);
	const when = new Date(Date.now() - days * DAY);
	utimesSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), when, when);
};
const finder = (p: Page) => p.locator('#quick-find-dialog');
const titles = (p: Page) => finder(p).locator('.quick-find-title');
const field = (p: Page) => p.locator('#quick-find-input');

test.beforeEach(() => {
	resetFixture();
	page('find-new', '散步路线', 0);
	page('find-week', '散步天气', 3);
	page('find-old', '散步旧稿', 90);
	page('find-child', '河边', 2, 'parent: find-new\n');
	page('find-said', '水声', 1, '', '散步时听见的。');
});
test.afterEach(() => PAGES.forEach(removeArticle));

test('the pages opened last are listed by day, each with the page above it, its day and ↵ on the one chosen', async ({ page: p }, info) => {
	await p.addInitScript((day) => {
		localStorage.setItem('retainnote.recentPages', JSON.stringify(['find-new', 'find-week', 'find-child', 'find-old']));
		localStorage.setItem('retainnote.recentTimes', JSON.stringify({ 'find-new': Date.now(), 'find-week': Date.now() - day, 'find-child': Date.now() - 4 * day }));
	}, DAY);
	await openRetainNote(p);
	await p.keyboard.press('ControlOrMeta+k');
	await expect(finder(p).locator('.quick-find-group')).toHaveText(['今天', '昨天', '过去 7 天', '最近打开', '页面']);
	const child = finder(p).locator('.quick-find-item', { hasText: '河边' });
	await expect(child.locator('.quick-find-where')).toHaveText('散步路线');
	await expect(child.locator('.quick-find-when')).toHaveText(/\d+月\d+日/u);
	await expect(child.locator('.quick-find-enter')).toBeHidden();
	await child.hover();
	await expect(child.locator('.quick-find-enter')).toBeVisible();
	await expect(child.locator('.quick-find-when')).toBeHidden();
	await finder(p).screenshot({ path: info.outputPath('find.png') });
});

test('只搜标题, 编辑日期 and 排序 narrow and order what is found; cleared, all of it again; the keys stay in the field', async ({ page: p }, info) => {
	await openRetainNote(p);
	await p.keyboard.press('ControlOrMeta+k');
	await field(p).fill('散步');
	await expect(titles(p).filter({ hasText: '水声' })).toHaveCount(1);
	await p.locator('#quick-find-titles').click();
	await expect(p.locator('#quick-find-titles')).toHaveAttribute('aria-pressed', 'true');
	await expect(field(p)).toBeFocused();
	await expect(titles(p).filter({ hasText: '水声' })).toHaveCount(0);

	await p.locator('#quick-find-sort').press('Enter');
	await p.getByRole('menuitemradio', { name: '最早编辑的在前' }).press('Enter');
	await expect(field(p)).toBeFocused();
	await expect(titles(p)).toHaveText(['散步旧稿', '散步天气', '河边散步路线', '散步路线']);
	await expect(finder(p).locator('.quick-find-item[data-selected=true]')).toContainText('散步旧稿');

	await p.locator('#quick-find-days').click();
	await p.getByRole('menuitemradio', { name: '过去 7 天' }).click();
	await expect(titles(p)).toHaveText(['散步天气', '河边散步路线', '散步路线']);
	await finder(p).screenshot({ path: info.outputPath('filters.png') });
	await p.locator('#quick-find-days').click();
	await p.getByRole('menuitemradio', { name: '今天' }).click();
	await field(p).fill('旧稿');
	await expect(finder(p).locator('.quick-find-empty')).toHaveText('没有符合筛选的页面');
	await p.locator('#quick-find-clear').click();
	await expect(titles(p)).toHaveText(['散步旧稿']);
	await expect(p.locator('#quick-find-clear')).toHaveCount(0);

	// Not over the commands, nor what is found by meaning.
	await field(p).fill('>快捷键');
	await expect(p.locator('.quick-find-filters')).toHaveCount(0);
	await field(p).fill('散步');
	await p.setViewportSize({ width: 340, height: 640 });
	expect(await finder(p).evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
	await p.screenshot({ path: info.outputPath('narrow.png') });
});

test('⌘-click on a page found opens it in a tab of its own', async ({ page: p }) => {
	await openRetainNote(p);
	const tabs = p.locator('.strip-item');
	const before = await tabs.count();
	await p.keyboard.press('ControlOrMeta+k');
	await field(p).fill('散步天气');
	await titles(p).first().click({ modifiers: ['ControlOrMeta'] });
	await expect(finder(p)).toBeHidden();
	await expect(p.locator('#article-title-input')).toHaveValue('散步天气');
	await expect(tabs).toHaveCount(before + 1);
});
