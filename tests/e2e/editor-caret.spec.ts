import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, blockSheet, caretAfter, closeSheet, editor, openRetainNote, paste, resetFixture, savedMarkdown, sheetTab } from './retainnote.ts';

// Where the caret goes as one goes on writing: the arrow keys past a chemistry block (selected, not opened), and the
// caret after a table or code just pasted (not left in its last cell), in the article and the AI's input alike.

test.setTimeout(120_000);

const aiInput = (page: Page) => page.locator('#side-ai .ai-input .ProseMirror');

/** Pasted, as a browser pastes, into the AI's input. */
async function pasteInAi(page: Page, data: { html?: string; text: string }): Promise<void> {
	await page.evaluate(({ html, text }) => {
		const clipboard = new DataTransfer();
		if (html) clipboard.setData('text/html', html);
		clipboard.setData('text/plain', text);
		document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
}

test.beforeEach(async () => {
	resetFixture();
});

test.describe('arrow keys past a chemistry block', () => {
	test.beforeEach(async ({ page }) => {
		appendToFixture('\n上面一段。\n\n```smiles\nCCO\n```\n\n下面一段。\n');
		await openRetainNote(page);
	});

	const molecule = (page: Page) => editor(page).locator('.science-block').last();

	test('↓ and ↑ select it whole, its sheet not opened; on again to the line past it', async ({ page }) => {
		await caretAfter(page, '上面一段。');
		await page.keyboard.press('ArrowDown');
		await expect(molecule(page)).toHaveClass(/ProseMirror-selectednode/);
		// (Its sheet opened at once before, the keys gone into its drawing.)
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);
		await page.keyboard.press('ArrowDown');
		await expect(molecule(page)).not.toHaveClass(/ProseMirror-selectednode/);
		await page.keyboard.type('乙');
		await expect(editor(page).locator('p', { hasText: '乙下面一段。' })).toBeVisible();

		await page.keyboard.press('Home');
		await page.keyboard.press('ArrowUp');
		await expect(molecule(page)).toHaveClass(/ProseMirror-selectednode/);
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.type('甲');
		await expect(editor(page).locator('p', { hasText: '上面一段。甲' })).toBeVisible();
		await expect(blockSheet(page)).toHaveCount(0);
	});

	test('→ and ← select it whole too; Enter then opens it, ⌫ deletes it', async ({ page }) => {
		await caretAfter(page, '上面一段。');
		await page.keyboard.press('ArrowRight');
		await expect(molecule(page)).toHaveClass(/ProseMirror-selectednode/);
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowLeft');
		await expect(molecule(page)).toHaveClass(/ProseMirror-selectednode/);
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);

		// Enter on it, selected: its sheet, as before.
		await page.keyboard.press('Enter');
		await expect(sheetTab(page, '结构')).toHaveAttribute('aria-selected', 'true');
		await closeSheet(page);
		await expect(molecule(page)).toHaveClass(/ProseMirror-selectednode/);

		const blocks = await editor(page).locator('.science-block').count();
		await page.keyboard.press('Backspace');
		await expect(editor(page).locator('.science-block')).toHaveCount(blocks - 1);
		await expect(blockSheet(page)).toHaveCount(0);
	});

	test('in the AI’s input as in the article: ↑ onto a molecule selects it, ↓ goes on past it', async ({ page }) => {
		await page.locator('#side-tab-ai').click();
		const pane = page.locator('#side-ai');
		await aiInput(page).click();
		await page.keyboard.type('这个分子：');
		// The chemistry plugin's blocks, once it has started (input-experience.spec.ts).
		await page.locator('#crepe-editor .ProseMirror').click();
		const insert = pane.getByRole('button', { name: '插入' });
		await expect(insert).toBeVisible();
		await insert.click();
		await page.locator('.ai-menu [role="menuitem"]', { hasText: 'SMILES' }).first().click();
		await sheetTab(page, '源码').click();
		await blockSheet(page).locator('.science-sheet-source').fill('CCO');
		await closeSheet(page);
		const inputMolecule = aiInput(page).locator('.science-block');
		await expect(inputMolecule.locator('.science-block-preview svg')).toBeVisible();
		// Words typed with it selected go after it.
		await page.keyboard.type('是什么');
		await expect(inputMolecule).not.toHaveClass(/ProseMirror-selectednode/);

		await page.keyboard.press('Home');
		await page.keyboard.press('ArrowUp');
		await expect(inputMolecule).toHaveClass(/ProseMirror-selectednode/);
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);
		await page.keyboard.press('ArrowDown');
		await expect(inputMolecule).not.toHaveClass(/ProseMirror-selectednode/);
		await expect(blockSheet(page)).toHaveCount(0);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowUp');
		await page.waitForTimeout(300);
		await expect(blockSheet(page)).toHaveCount(0);
		await expect(aiInput(page)).toContainText('这个分子：');
	});
});

test.describe('the caret after a table or code pasted', () => {
	const TABLE_TEXT = '溶剂\t沸点/°C\n乙醇\t78\n水\t100';
	const TABLE_HTML = '<table><tbody><tr><td>溶剂</td><td>沸点/°C</td></tr><tr><td>乙醇</td><td>78</td></tr><tr><td>水</td><td>100</td></tr></tbody></table>';

	test.beforeEach(async ({ page }) => {
		await openRetainNote(page);
	});

	test('columns pasted in the article: typing goes on after the table, a second table pasted after the first', async ({ page }) => {
		const tables = editor(page).locator('.milkdown-table-block');
		const before = await tables.count();
		await caretAfter(page, '结尾段落。');
		await page.keyboard.press('Enter');
		await paste(page, { text: TABLE_TEXT });
		await expect(tables).toHaveCount(before + 1);
		// (In the table's last cell before: 100接着写.)
		await page.keyboard.type('接着写');
		await expect(editor(page).locator('p', { hasText: /^接着写$/u })).toBeVisible();
		await expect(tables.last()).not.toContainText('接着写');
		await expect(tables.last().locator('td', { hasText: /^100$/u })).toHaveCount(1);

		// Another table pasted on: a table of its own, the first left as it was (it went over its cells from the last).
		await page.keyboard.press('Enter');
		await paste(page, { text: '方法\t能量\nHF\t-1' });
		await expect(tables).toHaveCount(before + 2);
		await expect(tables.nth(before).locator('td', { hasText: /^乙醇$/u })).toHaveCount(1);
		await expect(tables.last().locator('td', { hasText: /^HF$/u })).toHaveCount(1);
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(() => savedMarkdown()).toMatch(/\| 水 +\| 100 +\|\n\n接着写\n\n\| 方法/u);
	});

	test('a table pasted between two paragraphs: typing goes on in a line of its own, the paragraph after it as it was', async ({ page }) => {
		const tables = editor(page).locator('.milkdown-table-block');
		const before = await tables.count();
		// 下一段。 written after the last paragraph, an empty line made above it, the caret there.
		await caretAfter(page, '结尾段落。');
		await page.keyboard.press('Enter');
		await page.keyboard.type('下一段。');
		for (let at = 0; at < '下一段。'.length; at++) await page.keyboard.press('ArrowLeft');
		await page.keyboard.press('Enter');
		await page.keyboard.press('ArrowUp');
		await paste(page, { text: TABLE_TEXT });
		await expect(tables).toHaveCount(before + 1);
		await page.keyboard.type('接着写');
		// A line of its own (before: in front of the paragraph after the table, 接着写 joined to it).
		await expect(editor(page).locator('p', { hasText: /^接着写$/u })).toBeVisible();
		await expect(editor(page).locator('p', { hasText: /^下一段。$/u })).toBeVisible();
	});

	test('an HTML table pasted in the article (a page, a sheet): typing goes on after it', async ({ page }) => {
		const tables = editor(page).locator('.milkdown-table-block');
		const before = await tables.count();
		await caretAfter(page, '结尾段落。');
		await page.keyboard.press('Enter');
		await paste(page, { html: TABLE_HTML, text: TABLE_TEXT });
		await expect(tables).toHaveCount(before + 1);
		await page.keyboard.type('接着写');
		await expect(editor(page).locator('p', { hasText: /^接着写$/u })).toBeVisible();
		await expect(tables.last()).not.toContainText('接着写');
	});

	test('Markdown pasted that ends in code: typing goes on after the code block', async ({ page }) => {
		await caretAfter(page, '结尾段落。');
		await page.keyboard.press('Enter');
		await paste(page, { text: '步骤如下：\n\n```python\nprint(1)\n```' });
		const code = editor(page).locator('.milkdown-code-block').last();
		await expect(code.locator('.cm-content')).toHaveText('print(1)');
		await page.keyboard.type('接着写');
		await expect(editor(page).locator('p', { hasText: /^接着写$/u })).toBeVisible();
		await expect(code.locator('.cm-content')).toHaveText('print(1)');
	});

	test('cells pasted into a table still go into its cells, the caret left in the cell it pasted from', async ({ page }) => {
		await caretAfter(page, '结尾段落。');
		await page.keyboard.press('Enter');
		await paste(page, { text: TABLE_TEXT });
		const table = editor(page).locator('.milkdown-table-block').last();
		await table.locator('td', { hasText: /^乙醇$/u }).click();
		await page.keyboard.press('End');
		await paste(page, { text: '甲醇\t65' });
		await expect(table.locator('td', { hasText: /^甲醇$/u })).toHaveCount(1);
		await expect(table.locator('td', { hasText: /^65$/u })).toHaveCount(1);
		await page.keyboard.type('丙');
		await expect(table.locator('td', { hasText: /^甲醇丙$/u })).toHaveCount(1);
	});

	test('in the AI’s input, columns and an HTML table: typing goes on after the table', async ({ page }) => {
		await page.locator('#side-tab-ai').click();
		await aiInput(page).click();
		await pasteInAi(page, { text: TABLE_TEXT });
		await expect(aiInput(page).locator('table')).toHaveCount(1);
		await page.keyboard.type('接着写');
		await expect(aiInput(page).locator('p', { hasText: /^接着写$/u })).toBeVisible();
		await expect(aiInput(page).locator('table')).not.toContainText('接着写');

		await pasteInAi(page, { html: TABLE_HTML, text: TABLE_TEXT });
		await expect(aiInput(page).locator('table')).toHaveCount(2);
		await page.keyboard.type('再写');
		await expect(aiInput(page).locator('p', { hasText: /再写/u })).toBeVisible();
		await expect(aiInput(page).locator('table').last()).not.toContainText('再写');
	});
});
