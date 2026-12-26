import { expect, test, type Page } from '@playwright/test';

import { editor, openRetainNote, paste, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Writing as in Notion: Markdown typed at the start of a line turns the line into its block, marks typed
// around text apply them, and Enter, ⌫ and Tab on empty or listed lines do what one means.

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** The caret on a new empty line after the fixture's last paragraph. */
async function newLine(page: Page): Promise<void> {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

/** What was written after the fixture's last paragraph. */
async function written(page: Page): Promise<string> {
	const saved = await save(page);
	return saved.slice(saved.indexOf('结尾段落。') + '结尾段落。'.length).trim();
}

for (const [typed, markdown] of [
	['## 小节', '## 小节'],
	['### 小小节', '### 小小节'],
	['- 一项', '- 一项'],
	['1. 第一步', '1. 第一步'],
	['> 引一句', '> 引一句'],
] as const) {
	test(`\`${typed.split(' ')[0]} \` at the start of a line makes its block`, async ({ page }) => {
		await newLine(page);
		await page.keyboard.type(typed);
		expect(await written(page)).toBe(markdown);
	});
}

test('``` and Enter make a code block, --- a divider', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('```');
	await page.keyboard.press('Enter');
	await page.keyboard.type('x = 1');
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('---');
	expect(await written(page)).toMatch(/^---\n\n```\nx = 1\n```$/u);
});

test('marks typed around text apply: bold, italic, code, link', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('有 **粗** 和 *斜* 和 `码` 和 [链](https://example.com) 。');
	expect(await written(page)).toBe('有 **粗** 和 *斜* 和 `码` 和 [链](https://example.com) 。');
	await expect(editor(page).locator('strong', { hasText: '粗' })).toBeVisible();
	await expect(editor(page).locator('em', { hasText: '斜' })).toBeVisible();
	await expect(editor(page).locator('code', { hasText: '码' })).toBeVisible();
	await expect(editor(page).locator('a[href="https://example.com"]')).toHaveText('链');
});

test('Enter on an empty list item ends the list', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('- 一项');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');
	await page.keyboard.type('列表外');
	expect(await written(page)).toBe('- 一项\n\n列表外');
});

test('⌫ at the start of a list item makes it a line again, not part of the item above', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('- 一项');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('不是列表');
	await page.keyboard.press('Enter');
	await page.keyboard.type('- 二项');
	await page.keyboard.press('ControlOrMeta+ArrowLeft');
	await page.keyboard.press('Backspace');
	expect(await written(page)).toBe('- 一项\n\n不是列表\n\n二项');
});

test('⌫ at the start of a nested item takes it one level out', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('- 外');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Tab');
	await page.keyboard.type('里');
	await page.keyboard.press('ControlOrMeta+ArrowLeft');
	await page.keyboard.press('Backspace');
	expect(await written(page)).toBe('- 外\n- 里');
});

test('⌫ on an empty line removes it and the caret goes to the end of the line above', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('上一行');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('接上');
	expect(await written(page)).toBe('上一行接上');
});

test('Tab nests a list item, ⇧Tab takes it out again', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('- 外');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Tab');
	await page.keyboard.type('里');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.type('又外');
	expect(await written(page)).toBe('- 外\n  - 里\n- 又外');
});

test('⇧Enter in a list item breaks the line inside it', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('- 第一行');
	await page.keyboard.press('Shift+Enter');
	await page.keyboard.type('第二行');
	expect(await written(page)).toBe('- 第一行\\\n  第二行');
});

for (const [keys, markdown] of [
	['ControlOrMeta+Alt+2', '## 改'],
	['ControlOrMeta+Alt+3', '### 改'],
	['ControlOrMeta+Alt+5', '* 改'],
	['ControlOrMeta+Alt+6', '1. 改'],
	['ControlOrMeta+Alt+7', '<details>\n<summary></summary>\n\n改\n\n</details>'],
	['ControlOrMeta+Alt+8', '```\n改\n```'],
	['ControlOrMeta+Shift+b', '> 改'],
] as const) {
	test(`${keys} turns the line`, async ({ page }) => {
		await newLine(page);
		await page.keyboard.type('改');
		await page.keyboard.press(keys);
		expect(await written(page)).toBe(markdown);
	});
}

test('⌘A selects the text of the block first, then every block; ⌫ then clears the article', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('只选这段');
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('ControlOrMeta+a');
	await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('只选这段');
	await page.keyboard.press('ControlOrMeta+a');
	await expect(editor(page).locator('.pm-block-range').first()).toContainText('开头段落');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('全换掉');
	const saved = await save(page);
	expect(saved.slice(saved.indexOf('---', 3) + 3).trim()).toBe('全换掉');
});


test('⇧Enter in a heading starts the line after it, as Enter does: no line break in a heading', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('## 小节');
	await page.keyboard.press('Shift+Enter');
	await page.keyboard.type('正文');
	expect(await written(page)).toBe('## 小节\n\n正文');
	await expect(editor(page).locator('h2', { hasText: '小节' }).locator('br')).toHaveCount(0);
});

test('what is typed or pasted right after inline code is outside it, as after a link', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('用 `pip`');
	await page.keyboard.type(' 装');
	await paste(page, { text: '好' });
	expect(await written(page)).toBe('用 `pip` 装好');
	// Inside it, it is code still: from the end of the line, ← past 好, 装 and the space, then one into the code.
	await editor(page).locator('p', { hasText: '装好' }).click();
	await page.keyboard.press('End');
	for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowLeft');
	await page.keyboard.type('3');
	expect(await written(page)).toBe('用 `pi3p` 装好');
});

test('a table pasted into a table’s cell fills the cells from there; the table is not split, nor made larger', async ({ page }) => {
	await newLine(page);
	await paste(page, { text: '| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |' });
	await editor(page).locator('td', { hasText: '2' }).click();
	// The editor reads where the click put the caret a moment after it (a paste sent at once went where it was).
	await page.waitForTimeout(150);
	await paste(page, { html: '<table><tr><td>X</td><td>Y</td><td>Q</td></tr><tr><td>Z</td><td>W</td><td>R</td></tr><tr><td>S</td><td>T</td><td>U</td></tr></table>', text: 'X\tY\tQ\nZ\tW\tR\nS\tT\tU' });
	expect(await written(page)).toMatch(/^\| a +\| b +\| c +\|\n\| [-:]+ \| [-:]+ \| [-:]+ \|\n\| 1 +\| X +\| Y +\|\n\| 4 +\| Z +\| W +\|$/u);
	// Columns copied as plain text, too (from a spreadsheet).
	await editor(page).locator('td', { hasText: '4' }).click();
	await page.waitForTimeout(150);
	await paste(page, { text: '7\t8' });
	expect(await written(page)).toMatch(/^\| a +\| b +\| c +\|\n\| [-:]+ \| [-:]+ \| [-:]+ \|\n\| 1 +\| X +\| Y +\|\n\| 7 +\| 8 +\| W +\|$/u);
});

test('Tab and ⇧Tab in code indent by what the code already uses: four spaces in Python written so', async ({ page }) => {
	await newLine(page);
	await paste(page, { text: '```python\ndef f():\n    return 1\n```' });
	const code = editor(page).locator('.cm-content').last();
	await code.getByText('return 1').click();
	await page.keyboard.press('Home');
	await page.keyboard.press('Shift+Tab');
	expect(await written(page)).toBe('```python\ndef f():\nreturn 1\n```');
	await page.keyboard.press('Tab');
	expect(await written(page)).toBe('```python\ndef f():\n    return 1\n```');
});
