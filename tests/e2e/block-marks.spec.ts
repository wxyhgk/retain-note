import { expect, test } from '@playwright/test';

import { editor, removeArticle, writeArticle } from './retainnote.ts';
import { cleanPages, openPage, PAGE, save } from './writing/page.ts';

/** How blocks are shown, as Notion shows them: lists by level, a picture large with a space, what an empty toggle says. */
const put = (body: string) => {
	removeArticle(PAGE);
	writeArticle(PAGE, `---\ntitle: '写作测试'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n---\n\n${body}\n`);
};

test.afterEach(() => cleanPages());

test('lists are marked by level: • ◦ ▪ and 1. a. i., round again from the fourth; the file keeps numbers', async ({ page }) => {
	const body = ['- 甲', '  - 乙', '    - 丙', '      - 丁', '', '正文。', '', '1. 一', '   1. 二', '   2. 三', '      1. 四', '      2. 五', '         1. 六'].join('\n');
	put(body);
	await openPage(page);
	const discs = await editor(page).locator('.label.bullet').evaluateAll((all) => all.map((each) => { const mark = getComputedStyle(each, '::before'); return [mark.borderRadius, mark.backgroundColor === 'rgba(0, 0, 0, 0)']; }));
	expect(discs).toEqual([['50%', false], ['50%', true], ['0px', false], ['50%', false]]);
	const numbers = await editor(page).locator('.list-number').evaluateAll((all) => all.map((each) => { const { content } = getComputedStyle(each, '::before'); return content === 'none' ? each.textContent : JSON.parse(content); }));
	expect(numbers).toEqual(['1.', 'a.', 'b.', 'i.', 'ii.', '1.']);
	// Seen, each: as wide as its letters.
	for (const box of await editor(page).locator('.list-number').all()) expect((await box.boundingBox())!.width).toBeGreaterThan(5);
	await editor(page).getByText('正文。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('改');
	expect(await save(page)).toContain(body.replace('正文。', '正文。改'));
});

test('a picture selected, a space shows it large, another puts it away; the article is as it was', async ({ page }) => {
	const picture = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='300'%20height='200'%3E%3Crect%20width='300'%20height='200'%20fill='gray'/%3E%3C/svg%3E";
	put(`前文。\n\n![图](${picture})\n\n后文。`);
	await openPage(page);
	await editor(page).locator('.pm-figure img').click();
	await page.keyboard.press(' ');
	await expect(page.locator('.pm-figure-large')).toBeVisible();
	await page.keyboard.press(' ');
	await expect(page.locator('.pm-figure-large')).toHaveCount(0);
	await expect(editor(page).locator('.pm-figure')).toHaveCount(1);
	await expect(editor(page).locator('> p')).toHaveText(['前文。', '后文。']);
});

test('an empty toggle says so; 标题 4 is in the slash menu', async ({ page }) => {
	put('<details>\n<summary>题</summary>\n\n<br />\n\n</details>\n\n后文。');
	await openPage(page);
	await expect(editor(page).locator('.toggle-body .pm-empty-word')).toHaveAttribute('data-word', '空的折叠块，在这里写');
	await editor(page).getByText('后文。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/标题');
	await expect(page.locator('.milkdown-slash-menu')).toContainText('标题 4');
	await page.keyboard.type('4');
	await expect(page.locator('.milkdown-slash-menu')).not.toContainText('标题 1');
	await page.keyboard.press('Enter');
	await page.keyboard.type('小节');
	await expect(editor(page).locator('h4')).toHaveText('小节');
});
