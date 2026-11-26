import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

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
	await openRetainNote(page);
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
	await openRetainNote(page);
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

test('a row’s handle inserts a row above or below it, a column’s left or right of it; its buttons say so', async ({ page }) => {
	appendToFixture('\n| 方法 | 说明 |\n| --- | --- |\n| B3LYP | 杂化泛函 |\n| PBE0 | 一句话 |\n');
	await openRetainNote(page);
	const table = editor(page).locator('table').last();
	const cell = table.locator('td', { hasText: 'B3LYP' });
	await cell.scrollIntoViewIfNeeded();
	await cell.hover();
	const rowHandle = page.locator('[data-role="row-drag-handle"]').last();
	await expect(rowHandle).toHaveAttribute('data-show', 'true');
	await rowHandle.click();
	const below = rowHandle.locator('[data-action="insert-row-below"]');
	await expect(below).toBeVisible();
	await expect(below).toHaveAttribute('title', '下方插入行');
	await below.click();
	await expect(table.locator('tr')).toHaveCount(4);
	await expect(table.locator('tr').nth(2).locator('td').first()).toHaveText('');
	await expect(table.locator('tr').nth(3)).toContainText('PBE0');

	await table.locator('th', { hasText: '说明' }).hover();
	const colHandle = page.locator('[data-role="col-drag-handle"]').last();
	await expect(colHandle).toHaveAttribute('data-show', 'true');
	await colHandle.click();
	await colHandle.locator('[data-action="insert-col-left"]').click();
	await expect(table.locator('tr').first().locator('th')).toHaveCount(3);
	await expect(table.locator('tr').first().locator('th').nth(2)).toHaveText('说明');
});

test('the table’s block menu turns it over its diagonal (行列互换)', async ({ page }) => {
	appendToFixture('\n| 方法 | 能量 |\n| --- | --- |\n| B3LYP | -76.4 |\n| PBE0 | -76.3 |\n');
	await openRetainNote(page);
	const table = editor(page).locator('table').last();
	await table.scrollIntoViewIfNeeded();
	await table.locator('td', { hasText: 'B3LYP' }).hover();
	const handle = page.locator('.milkdown-block-handle .operation-item').last();
	await expect(handle).toBeVisible();
	await handle.click();
	await page.locator('.milkdown-block-menu [data-key="transpose"]').click();
	await expect(table.locator('tr').first().locator('th')).toHaveText(['方法', 'B3LYP', 'PBE0']);
	expect(await save(page)).toMatch(/\| 方法 +\| B3LYP +\| PBE0 +\|\n\| -+ \| -+ \| -+ \|\n\| 能量 +\| -76\.4 +\| -76\.3 +\|\n$/u);
});
