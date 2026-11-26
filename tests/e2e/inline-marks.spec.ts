import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Highlight, underline, superscript, subscript and keys (SiYuan's, Notion's): marks in the editor, their HTML tags in
// the file (`H<sub>2</sub>O`), so the blog, GitHub and Typora show them too.

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** The last `count` characters of the paragraph with these words selected, as with ⇧← from its end. */
async function selectEnd(page: Page, words: string, count: number): Promise<void> {
	const paragraph = editor(page).locator('p', { hasText: words }).last();
	await paragraph.scrollIntoViewIfNeeded();
	await paragraph.click();
	await page.keyboard.press('ControlOrMeta+ArrowRight');
	for (let index = 0; index < count; index++) await page.keyboard.press('Shift+ArrowLeft');
}

test('the tags written in the file are shown as marks, and kept as written when the paragraph is typed in', async ({ page }) => {
	appendToFixture('\n水是 H<sub>2</sub>O，<mark>重点</mark>，10<sup>-6</sup>，按 <kbd>⌘</kbd> <u>下划线</u>为止，<kbd>⌘</kbd>\n');
	await openRetainNote(page);
	const line = editor(page).locator('p', { hasText: '水是' });
	await expect(line.locator('sub')).toHaveText('2');
	await expect(line.locator('mark')).toHaveText('重点');
	await expect(line.locator('sup')).toHaveText('-6');
	await expect(line.locator('kbd')).toHaveText(['⌘', '⌘']);
	await expect(line.locator('u')).toHaveText('下划线');
	await selectEnd(page, '水是', 0);
	await page.keyboard.type('。');
	// After a key (as after a superscript, a subscript), what is typed is not in it.
	expect(await save(page)).toContain('\n水是 H<sub>2</sub>O，<mark>重点</mark>，10<sup>-6</sup>，按 <kbd>⌘</kbd> <u>下划线</u>为止，<kbd>⌘</kbd>。\n');
});

test('keys and the toolbar’s buttons put the marks on, 清除格式 takes them off', async ({ page }) => {
	appendToFixture('\n单位 kcal mol-1\n');
	await openRetainNote(page);
	await selectEnd(page, '单位', 2);
	await page.keyboard.press('ControlOrMeta+Shift+.');
	await expect(editor(page).locator('p sup')).toHaveText('-1');

	await selectEnd(page, '单位', 10);
	await page.keyboard.press('ControlOrMeta+Shift+h');
	await expect(editor(page).locator('p mark')).toHaveText('kcal mol-1');

	// The toolbar's buttons say their keys.
	await expect(page.locator('.milkdown-toolbar [aria-label="上标"]')).toHaveAttribute('title', /⇧⌘\.|Ctrl\+Shift\+\./u);
	await page.locator('.milkdown-toolbar [aria-label="下划线"]').click();
	await expect(editor(page).locator('p u')).toHaveText('kcal mol-1');
	expect(await save(page)).toContain('\n单位 <u><mark>kcal mol<sup>-1</sup></mark></u>\n');

	await selectEnd(page, '单位', 10);
	await page.locator('.milkdown-toolbar [aria-label="清除格式"]').click();
	await expect(editor(page).locator('p', { hasText: '单位' }).locator('mark, u, sup')).toHaveCount(0);
	expect(await save(page)).toContain('\n单位 kcal mol-1\n');
});
