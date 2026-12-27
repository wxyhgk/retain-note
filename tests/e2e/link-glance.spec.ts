import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, saveStatus, savedMarkdown, writeArticle } from './retainnote.ts';

// As SiYuan and Notion have it: a link to another page pointed at shows a card with the page's first words, or the
// words under the heading it goes to; links go to a page's heading (`/blog/<slug>/#<id>`, the blog's id), written
// with `[[` and `页面#标题`, and a click opens the page there.

const TARGET = [
	'---',
	'title: 目标页',
	'pubDate: 2026-01-01',
	'---',
	'',
	'目标页开头讲 $E = mc^2$ 的意思。',
	'',
	'## 背景',
	'',
	'背景这一节。',
	'',
	...Array.from({ length: 40 }, (_, index) => `填充第 ${index + 1} 段。`).flatMap((line) => [line, '']),
	'## 计算方法',
	'',
	'方法一节的字。',
	'',
].join('\n');

test.beforeEach(() => {
	resetFixture();
	writeArticle('target-page', TARGET);
});
test.afterAll(() => removeArticle('target-page'));

test('a link to a page, pointed at, shows its first words; one to a heading, the words under it; a click opens it there', async ({ page }) => {
	appendToFixture('\n见 [目标页](/blog/target-page/) 和 [方法那节](/blog/target-page/#计算方法)。\n');
	await openRetainNote(page);
	const glance = page.locator('.link-glance');

	const whole = editor(page).locator('a', { hasText: '目标页' });
	await whole.scrollIntoViewIfNeeded();
	await whole.hover();
	await expect(glance.locator('.link-glance-title')).toHaveText('目标页');
	await expect(glance.locator('.link-glance-words')).toContainText('目标页开头讲');
	// The formula drawn, not its TeX.
	await expect(glance.locator('.link-glance-words .katex')).toHaveCount(1);
	// Above the link, Crepe's card (where it goes) still under it.
	expect((await glance.boundingBox())!.y + (await glance.boundingBox())!.height).toBeLessThanOrEqual((await whole.boundingBox())!.y);

	const section = editor(page).locator('a', { hasText: '方法那节' });
	await section.hover();
	await expect(glance.locator('.link-glance-title')).toHaveText('目标页 › 计算方法');
	await expect(glance.locator('.link-glance-words')).toHaveText('方法一节的字。');
	await page.mouse.move(5, 500);
	await expect(glance).toHaveCount(0);

	await section.click();
	await expect(page).toHaveURL(/article=target-page/u);
	const heading = editor(page).locator('h2', { hasText: '计算方法' });
	await expect(heading).toBeInViewport();
	await expect(page.locator('.search-flash')).toHaveCount(1);
});

test('[[ then 页面#: the page’s headings offered; the one chosen linked by the blog’s id, its words after the page’s', async ({ page }) => {
	appendToFixture('\n## 本页小节\n\n小节的字。\n');
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type(' 参见 [[');
	const finder = page.locator('#quick-find-dialog');
	await page.locator('#quick-find-input').fill('目标#方法');
	await expect(finder.locator('.quick-find-item').first()).toContainText('计算方法');
	await expect(finder.locator('.quick-find-item')).toHaveCount(1);
	await page.keyboard.press('Enter');
	await expect(finder).toBeHidden();
	const link = editor(page).locator('a', { hasText: '目标页 › 计算方法' });
	await expect(link).toHaveAttribute('href', '/blog/target-page/#计算方法');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('[目标页 › 计算方法](/blog/target-page/#计算方法)');

	// `#` alone: this page's own headings, linked by their words alone.
	await page.keyboard.type(' [[');
	await page.locator('#quick-find-input').fill('#');
	await expect(finder.locator('.quick-find-item')).toHaveCount(1);
	await expect(finder.locator('.quick-find-item')).toContainText('本页小节');
	await page.keyboard.press('Enter');
	await expect(editor(page).locator('a', { hasText: /^本页小节$/u })).toHaveAttribute('href', /\/retainnote-fixture\/#本页小节$/u);
});
