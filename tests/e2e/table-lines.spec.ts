import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openStudio, resetFixture, savedMarkdown, saveStatus } from './studio.ts';

// A table's cells as Notion's: a press puts the caret where it was pressed (the cell's words not chosen whole, to be
// typed over); ↩ and ⇧↩ make another line in the cell, written `<br>`; one written so read back as a line.

test.beforeEach(() => resetFixture());

async function save(page: import('@playwright/test').Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** The caret at the end of the cell's words, pressed there as the author would. */
async function caretAtEnd(page: import('@playwright/test').Page, words: string): Promise<void> {
	const paragraph = editor(page).locator('td p', { hasText: words });
	await paragraph.scrollIntoViewIfNeeded();
	const at = await paragraph.evaluate((element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const box = range.getBoundingClientRect();
		return { x: box.right - 2, y: box.top + box.height / 2 };
	});
	await page.mouse.click(at.x, at.y);
}

test('a cell pressed takes the caret there: what is typed goes in with its words, not over them', async ({ page }) => {
	appendToFixture('\n| 方法 | 说明 |\n| --- | --- |\n| B3LYP | 杂化泛函 |\n| PBE0 | 一句话 |\n');
	await openStudio(page);
	await caretAtEnd(page, '一句话');
	await page.keyboard.type('，再一句');
	await expect(editor(page).locator('td p', { hasText: '一句话' })).toHaveText('一句话，再一句');
	// Another cell pressed: the same.
	await caretAtEnd(page, '杂化泛函');
	await page.keyboard.type('（25%）');
	// Written as the table was (its pipes not lined up), only the words changed.
	expect(await save(page)).toContain('| B3LYP | 杂化泛函（25%） |\n| PBE0 | 一句话，再一句 |\n');
});

test('↩ and ⇧↩ in a cell: another line in it, written <br>; one written so shown as a line and kept as written', async ({ page }) => {
	appendToFixture('\n| 方法 | 说明 |\n| --- | --- |\n| B3LYP | 第一行<br>第二行 |\n| PBE0 | 一句话 |\n');
	await openStudio(page);
	await expect(editor(page).locator('td p', { hasText: '第一行' }).locator('br')).toHaveCount(1);

	await caretAtEnd(page, '一句话');
	await page.keyboard.press('Enter');
	await page.keyboard.type('两行');
	await page.keyboard.press('Shift+Enter');
	await page.keyboard.type('三行');
	await expect(editor(page).locator('td p', { hasText: '一句话' }).locator('br')).toHaveCount(2);
	// Still in the table: nothing put after it.
	const markdown = await save(page);
	expect(markdown).toMatch(/\| B3LYP \| 第一行<br>第二行 \|\n\| PBE0 \| 一句话<br>两行<br>三行 \|\n$/u);

	// ⌘↩ leaves the table: a line after it.
	await caretAtEnd(page, '三行');
	await page.keyboard.press('ControlOrMeta+Enter');
	await page.keyboard.type('表格之后');
	expect(await save(page)).toMatch(/三行 \|\n\n表格之后\n$/u);
});
