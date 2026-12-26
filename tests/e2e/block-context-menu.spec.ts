import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

// A right click on a block opens its handle's menu at the pointer (editor/block-context-menu.ts); the system's menu
// stays on selected words, links, pictures and fields, and with ⇧ held. ⇧F10: the menu of the block written in.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const menu = (page: Page) => page.locator('.milkdown-block-menu[data-show="true"]');

/** Right-clicks `target`: whether the system's menu was left to open (Chromium's own is not seen by a test). */
async function systems(page: Page, target: Locator, options: Parameters<Locator['click']>[0] = {}): Promise<boolean> {
	await page.evaluate(() => {
		(window as never as { asked: boolean | null }).asked = null;
		// Asked of the event once everything has heard it, or been kept from it.
		window.addEventListener('contextmenu', (event) => setTimeout(() => ((window as never as { asked: boolean | null }).asked = !event.defaultPrevented)), { capture: true, once: true });
	});
	await target.click({ button: 'right', ...options });
	await expect.poll(() => page.evaluate(() => (window as never as { asked: boolean | null }).asked)).not.toBeNull();
	return page.evaluate(() => Boolean((window as never as { asked: boolean | null }).asked));
}

test.beforeEach(async ({ page }) => {
	resetFixture();
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n甲段落，见[链接](https://example.com/a)。\n\n- 子一\n- 子二\n\n> [!TIP]\n> 提示里。\n>\n> 第二行。\n\n| 表头 | 值 |\n| --- | --- |\n| 格子 | 1 |\n\n![图注](./img/plot.png){width=60%}\n\n```js\nlet a = 1;\n```\n\n末段。\n');
	await openRetainNote(page);
});

test('a right click on a block opens its menu at the pointer: a line, an item, a line in a callout, a table, code', async ({ page }) => {
	const cases: [Locator, string, string][] = [
		[editor(page).locator('p', { hasText: '甲段落' }), '正文', '甲段落，见链接。'],
		[editor(page).getByText('子二', { exact: true }), '无序列表', '子二'],
		[editor(page).getByText('第二行。', { exact: true }), '正文', '第二行。'],
		[editor(page).getByText('格子', { exact: true }), '表格', ''],
		[editor(page).locator('.milkdown-code-block', { hasText: 'let a' }), '代码', ''],
	];
	for (const [target, name, words] of cases) {
		await target.scrollIntoViewIfNeeded();
		const box = (await target.boundingBox())!;
		expect(await systems(page, target, { position: { x: 12, y: 8 } })).toBe(false);
		await expect(menu(page).locator('h6').first()).toHaveText(name);
		const at = (await menu(page).boundingBox())!;
		expect(Math.abs(at.x - box.x - 12)).toBeLessThan(16);
		// The block is selected, as from its handle.
		await expect(editor(page).locator('.pm-block-range')).toHaveCount(1);
		if (words) await expect(editor(page).locator('.pm-block-range')).toHaveText(words);
		// The button let go over the menu took nothing.
		await page.keyboard.press('Escape');
		await expect(menu(page)).toHaveCount(0);
		await expect(editor(page)).toBeFocused();
	}
});

test('it does what it says to the block it was opened on', async ({ page }) => {
	await editor(page).getByText('甲段落').click();
	await editor(page).getByText('子二', { exact: true }).click({ button: 'right' });
	await menu(page).locator('[data-key="delete"]').click();
	await expect(editor(page).getByText('子二', { exact: true })).toHaveCount(0);
	await expect(editor(page).getByText('子一', { exact: true })).toBeVisible();
	await expect(editor(page).getByText('甲段落')).toBeVisible();
});

test('the system’s menu stays on selected words, a link, a picture, a field, and with ⇧ held', async ({ page }) => {
	const line = editor(page).locator('p', { hasText: '甲段落' });
	await line.scrollIntoViewIfNeeded();
	expect(await systems(page, line.locator('a'))).toBe(true);
	expect(await systems(page, line, { modifiers: ['Shift'], position: { x: 12, y: 8 } })).toBe(true);
	await expect(menu(page)).toHaveCount(0);

	const last = editor(page).getByText('末段。', { exact: true });
	await last.selectText();
	await expect(page.locator('.milkdown-toolbar[data-show="true"]')).toBeVisible();
	expect(await systems(page, last)).toBe(true);
	await expect(menu(page)).toHaveCount(0);
	// Beside them, another block's menu.
	expect(await systems(page, line, { position: { x: 12, y: 8 } })).toBe(false);
	await expect(menu(page)).toBeVisible();
	await page.keyboard.press('Escape');

	const figure = editor(page).locator('.pm-figure');
	expect(await systems(page, figure.locator('img'))).toBe(true);
	expect(await systems(page, figure.locator('.pm-figure-caption'))).toBe(true);
	await expect(menu(page)).toHaveCount(0);
});

test('⇧F10 opens the menu of the block the caret is in, by the caret', async ({ page }) => {
	await editor(page).getByText('子二', { exact: true }).click();
	await page.keyboard.press('Shift+F10');
	await expect(menu(page).locator('h6').first()).toHaveText('无序列表');
	await expect(editor(page).locator('.pm-block-range')).toHaveText('子二');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await expect(editor(page)).toBeFocused();
});
