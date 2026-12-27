import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// A heading's section folded away (its arrow, or the block menu), kept folded when the article is opened again, never
// written in it; 只看这一节 shows one section alone, a bar (or Esc) back to all of it. As SiYuan's 折叠 and 聚焦.

const menu = (page: Page) => page.locator('.milkdown-block-menu');
const item = (page: Page, key: string) => menu(page).locator(`[data-key="${key}"]`);
const heading = (page: Page, text: string) => editor(page).locator('h2', { hasText: text });

test.beforeEach(() => {
	resetFixture();
	appendToFixture('\n## 第一节\n\n第一节的正文。\n\n### 小节\n\n小节正文。\n\n## 第二节\n\n第二节正文。\n');
});

async function pressArrow(page: Page, text: string): Promise<void> {
	const shown = heading(page, text);
	await shown.scrollIntoViewIfNeeded();
	await shown.hover();
	const box = (await shown.boundingBox())!;
	await page.mouse.click(box.x - 12, box.y + box.height / 2);
}

async function openMenuOf(page: Page, text: string): Promise<void> {
	await heading(page, text).hover();
	const handle = page.locator('.milkdown-block-handle .operation-item').last();
	await expect(handle).toBeVisible();
	await handle.click();
	await expect(menu(page)).toBeVisible();
}

test('the arrow folds a heading’s section and unfolds it; folded, it stays so when the article is opened again, the file as it was', async ({ page }) => {
	await openRetainNote(page);
	await pressArrow(page, '第一节');
	await expect(heading(page, '第一节')).toHaveClass(/is-folded/);
	await expect(editor(page).getByText('第一节的正文。')).toBeHidden();
	await expect(editor(page).getByText('小节正文。')).toBeHidden();
	await expect(editor(page).getByText('第二节正文。')).toBeVisible();
	// Only looked at so: nothing to save.
	await expect(saveStatus(page)).not.toHaveText('未保存');

	await page.reload();
	await expect(heading(page, '第一节')).toHaveClass(/is-folded/);
	await expect(editor(page).getByText('第一节的正文。')).toBeHidden();

	await openMenuOf(page, '第一节');
	await expect(item(page, 'fold')).toHaveText(/展开这一节/u);
	await item(page, 'fold').click();
	await expect(editor(page).getByText('第一节的正文。')).toBeVisible();
	await expect(editor(page).getByText('小节正文。')).toBeVisible();
});

test('⌘F finds what is folded and unfolds it', async ({ page }) => {
	await openRetainNote(page);
	await pressArrow(page, '第一节');
	await expect(editor(page).getByText('第一节的正文。')).toBeHidden();
	await page.keyboard.press('ControlOrMeta+f');
	await page.locator('#find-query').fill('小节正文');
	await expect(editor(page).getByText('小节正文。')).toBeVisible();
	await expect(heading(page, '第一节')).not.toHaveClass(/is-folded/);
});

test('只看这一节: that heading and its section alone, the bar or Esc back to all of the article', async ({ page }) => {
	await openRetainNote(page);
	await openMenuOf(page, '第一节');
	await item(page, 'focus-section').click();
	const bar = page.locator('.fold-focus-bar');
	await expect(bar).toBeVisible();
	await expect(bar.locator('.fold-focus-title')).toHaveText('第一节');
	await expect(editor(page).getByText('小节正文。')).toBeVisible();
	await expect(editor(page).getByText('第二节正文。')).toBeHidden();
	await expect(editor(page).getByText('结尾段落。')).toBeHidden();
	// Written in as ever.
	await editor(page).getByText('小节正文。').click();
	await page.keyboard.press('ControlOrMeta+ArrowRight');
	await page.keyboard.type('加一句');
	await expect(editor(page).getByText('小节正文。加一句')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(bar).toBeHidden();
	await expect(editor(page).getByText('第二节正文。')).toBeVisible();

	await openMenuOf(page, '第二节');
	await item(page, 'focus-section').click();
	await expect(editor(page).getByText('第一节的正文。')).toBeHidden();
	await bar.locator('.fold-focus-back').click();
	await expect(editor(page).getByText('第一节的正文。')).toBeVisible();
});

test('标题编号 in the page menu numbers the headings as shown, from the highest used, written only as numbered: true', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	await page.getByRole('menuitemcheckbox', { name: '标题编号' }).click();
	await page.keyboard.press('Escape');
	await expect(heading(page, '第一节')).toHaveAttribute('data-number', '1');
	await expect(editor(page).locator('h3', { hasText: '小节' })).toHaveAttribute('data-number', '1.1');
	await expect(heading(page, '第二节')).toHaveAttribute('data-number', '2');
	// A heading put in renumbers those after it.
	await editor(page).getByText('第一节的正文。').click();
	await page.keyboard.press('ControlOrMeta+ArrowRight');
	await page.keyboard.press('Enter');
	await page.keyboard.type('## 插进来的一节');
	await expect(heading(page, '插进来的一节')).toHaveAttribute('data-number', '2');
	await expect(heading(page, '第二节')).toHaveAttribute('data-number', '3');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const markdown = savedMarkdown();
	expect(markdown).toMatch(/^numbered: true$/mu);
	expect(markdown).toContain('\n## 第一节\n');
	expect(markdown).toContain('\n## 插进来的一节\n');

	await page.reload();
	await expect(heading(page, '第二节')).toHaveAttribute('data-number', '3');
	await page.locator('#page-menu').click();
	const numbered = page.getByRole('menuitemcheckbox', { name: '标题编号' });
	await expect(numbered).toHaveAttribute('aria-checked', 'true');
	await numbered.click();
	await page.keyboard.press('Escape');
	await expect(heading(page, '第二节')).not.toHaveAttribute('data-number');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).not.toMatch(/^numbered:/mu);
});
