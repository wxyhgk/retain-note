import { expect, test, type Locator, type Page } from '@playwright/test';
import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, scienceBlock, slug } from './retainnote.ts';

const menu = (page: Page) => page.locator('.milkdown-block-menu[data-show=true]');
const copy = (page: Page) => menu(page).locator('[data-key=copy-block]');
const fence = '```';
type Taken = { text: string; html: string; own: string };

async function openMenu(page: Page, block: Locator, position?: { x: number; y: number }) {
	await block.scrollIntoViewIfNeeded();
	await block.hover({ position });
	const grip = page.locator('.milkdown-block-handle .operation-item').last();
	await expect(grip).toBeVisible();
	await grip.click();
	await expect(copy(page)).toBeVisible();
}

async function copied(page: Page, trigger = () => copy(page).click()) {
	await page.evaluate(() => {
		const store = window as Window & { taken?: Taken };
		delete store.taken;
		window.addEventListener('copy', (event) => {
			const data = event.clipboardData!;
			store.taken = { text: data.getData('text/plain'), html: data.getData('text/html'), own: data.getData('application/x-retainnote-blocks+json') };
		}, { once: true });
	});
	await trigger();
	await expect(menu(page)).toHaveCount(0);
	const result = await page.evaluate(() => (window as Window & { taken?: Taken }).taken);
	expect(result?.own).toBeTruthy();
	const meta = JSON.parse(result!.own);
	expect(meta.from).toBe(slug);
	expect(meta.markdown).toBe(result!.text);
	expect(result!.html).toContain('data-retainnote-blocks=');
	return { ...result!, meta };
}

test.beforeEach(() => resetFixture());

test('block copy keeps a whole heading from a caret, a quote, a linked file and a table', async ({ page }) => {
	appendToFixture('\n## 复制标题\n\n> 引用第一行\n>\n> 引用第二行\n\n[本地文档](./assets/doc.pdf)\n\n| 表头 | 类型 |\n| --- | --- |\n| 单元格 | 文本 |\n');
	await openRetainNote(page);
	const before = savedMarkdown();
	const heading = editor(page).getByText('复制标题', { exact: true });
	await heading.click();
	await openMenu(page, heading);
	await expect(copy(page).locator('.hint')).toHaveText(/C$/u);
	// 复制块 by the arrows, after what a heading has of its own.
	const byKeys = async () => {
		while (!(await copy(page).getAttribute('class'))?.includes('hover')) await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
	};
	expect((await copied(page, byKeys)).text).toBe('## 复制标题\n');
	await expect(editor(page)).toBeFocused();
	await openMenu(page, editor(page).getByText('引用第一行', { exact: true }));
	expect((await copied(page)).text).toBe('> 引用第一行\n>\n> 引用第二行\n');
	await openMenu(page, editor(page).locator('p', { hasText: '本地文档' }));
	expect((await copied(page)).meta.files).toEqual(['assets/doc.pdf']);
	await openMenu(page, editor(page).getByText('单元格', { exact: true }));
	const table = await copied(page);
	expect(table.text).toContain('| 表头');
	expect(table.text).toContain('单元格');
	expect(table.html).toContain('<table');
	await expect(saveStatus(page)).toHaveText('已载入');
	expect(savedMarkdown()).toBe(before);
});

test('one nested list item keeps its own children but no siblings, via handle and keyboard', async ({ page }) => {
	appendToFixture('\n- 父项\n  - 邻项\n  - 目标项\n    - 后代项\n- 另一项\n\n列表后文。\n');
	await openRetainNote(page);
	const line = editor(page).getByText('目标项', { exact: true });
	await openMenu(page, line);
	const selected = await copied(page);
	expect(selected.text.trim()).toBe('- 目标项\n  - 后代项');
	await line.click();
	expect((await copied(page, () => page.keyboard.press('ControlOrMeta+c'))).text).toBe(selected.text);
	await editor(page).getByText('列表后文。').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(line).toHaveCount(2);
	await expect(editor(page).getByText('后代项', { exact: true })).toHaveCount(2);
	await expect(editor(page).getByText('父项', { exact: true })).toHaveCount(1);
});

test('right-clicking a range copies all selected blocks and leaves the document alone', async ({ page }) => {
	appendToFixture('\n甲段落。\n\n乙段落。\n\n丙段落。\n');
	await openRetainNote(page);
	await editor(page).getByText('甲段落。').click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+ArrowDown');
	await editor(page).getByText('乙段落。').click({ button: 'right' });
	expect((await copied(page)).text).toBe('甲段落。\n\n乙段落。\n');
	await expect(editor(page).locator('.pm-block-range')).toHaveText(['甲段落。', '乙段落。']);
	await expect(saveStatus(page)).toHaveText('已载入');
});

test('code, widget and plugin-specific menus copy the source, including its fence', async ({ page }) => {
	appendToFixture('\n' + fence + 'python\nprint(42)\n' + fence + '\n\n' + fence + 'widget\n<p>图文预览</p>\n' + fence + '\n');
	await openRetainNote(page);
	const molecule = scienceBlock(page, 'SMILES');
	await molecule.hover();
	await molecule.locator('.science-block-menu-button').click();
	const chemistry = await copied(page);
	expect(chemistry.text).toContain(fence + 'smiles\n');
	expect(chemistry.html).toContain('data-retainnote-for-others');
	await openMenu(page, editor(page).locator('.milkdown-code-block').filter({ hasText: 'print(42)' }));
	expect((await copied(page)).text).toBe(fence + 'python\nprint(42)\n' + fence + '\n');
	await openMenu(page, editor(page).locator('figure.note-widget').last(), { x: 2, y: 6 });
	expect((await copied(page)).text).toContain(fence + 'widget\n<p>图文预览</p>');
});

test('the shortcut works in an open block menu, with dark theme, less motion and a narrow viewport', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await openRetainNote(page);
	await page.getByRole('button', { name: '收起右侧面板' }).first().click();
	await page.getByRole('button', { name: '收起侧边栏' }).click();
	await page.setViewportSize({ width: 520, height: 680 });
	const line = editor(page).getByText('结尾段落。', { exact: true });
	await line.scrollIntoViewIfNeeded();
	const box = (await line.boundingBox())!;
	await line.click();
	await page.keyboard.press('Escape');
	await line.click({ button: 'right' });
	await expect(copy(page)).toBeVisible();
	expect((await copied(page, () => page.keyboard.press('ControlOrMeta+c'))).text.trim()).toBe('结尾段落。');
	await expect(editor(page)).toBeFocused();
	expect((await line.boundingBox())!.height).toBe(box.height);
});

test('the alternate clipboard path includes structure and reports denied writes', async ({ page }) => {
	await openRetainNote(page);
	await page.evaluate(() => {
		document.execCommand = () => false;
		Object.defineProperty(navigator, 'clipboard', { value: {
			write: async ([item]: ClipboardItem[]) => {
				const store = window as Window & { fallback?: string };
				if (store.fallback) throw new DOMException('Denied', 'NotAllowedError');
				store.fallback = await (await item!.getType('text/html')).text();
			},
		} });
	});
	const line = editor(page).getByText('结尾段落。', { exact: true });
	await openMenu(page, line);
	await copy(page).click();
	await expect(page.getByText('已复制块', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => (window as Window & { fallback?: string }).fallback)).toContain('data-retainnote-blocks=');
	await openMenu(page, line);
	await copy(page).click();
	await expect(page.getByRole('alert')).toContainText('无法复制块');
	await expect(saveStatus(page)).toHaveText('已载入');
});
