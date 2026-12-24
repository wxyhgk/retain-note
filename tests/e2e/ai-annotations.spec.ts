import { expect, test, type Page } from '@playwright/test';
import { appendToFixture, blockSheet, editor, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

async function open(page: Page) {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function exchange(page: Page, text: string) {
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-user .ai-bubble').last()).toContainText(text);
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
}

test.beforeEach(() => resetFixture());

test('filter prompts, with exact jumps and a reset', async ({ page }) => {
	await open(page);
	await exchange(page, '你好 配体');
	await exchange(page, '你好 核磁');
	await exchange(page, '你好 配体 关于核磁');
	await pane(page).locator('.ai-rail-ticks').click();
	const filter = page.getByRole('searchbox', { name: '筛选我的提问' });
	await filter.fill('配体 核磁');
	const rows = pane(page).locator('.ai-rail-mark');
	await expect(rows).toHaveCount(1);
	await expect(rows).toHaveAttribute('data-prompt-index', '2');
	await filter.fill('不存在');
	await expect(page.getByText('没有匹配的提问')).toBeVisible();
	await filter.fill('');
	await expect(rows).toHaveCount(3);
	await filter.fill('配体 核磁');
	await filter.press('Enter');
	await expect(pane(page).locator('.ai-user.is-flashed')).toContainText('关于核磁');
});

test('table formulas, expanded search and original scroll', async ({ page, browserName }) => {
	if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page);
	await exchange(page, '公式宽表');
	const table = pane(page).locator('.ai-answer .ai-table');
	await expect(table.locator('th')).toHaveCount(4);
	await expect(table.locator('td')).toHaveCount(8);
	await expect(table.locator('tbody [data-tex]').first()).toHaveAttribute('data-tex', '|x|');
	await table.locator('.ai-table-scroll').evaluate(el => el.scrollLeft = 64);
	await table.hover();
	await table.getByRole('button', { name: '展开表格' }).click();
	const dialog = page.locator('.ai-expanded-table');
	await expect(dialog.locator('.ai-table-scroll')).toHaveAttribute('data-pin', '');
	const filter = dialog.getByRole('searchbox');
	await filter.fill('A 绝对值');
	await expect(dialog.locator('tbody tr:visible')).toHaveCount(1);
	await filter.fill('绝对值 条件概率');
	await expect(dialog.getByText('没有匹配的行')).toBeVisible();
	await filter.fill('条件概率');
	await expect(dialog.locator('tbody tr:visible')).toHaveCount(1);
	if (browserName === 'chromium') {
		await dialog.getByRole('button', { name: '复制全表' }).click();
		await page.getByRole('menuitem', { name: '复制为 Markdown' }).click();
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('$|x|$ | 绝对值');
		await expect(page.getByRole('menu')).toHaveCount(0);
	}
	await filter.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect.poll(() => table.locator('.ai-table-scroll').evaluate(el => el.scrollLeft)).toBe(64);
});

test('answer and note annotations, jump to second occurrence, merge without sending', async ({ page }) => {
	await open(page);
	await exchange(page, '公式宽表');
	const evidence = pane(page).locator('.ai-message p', { hasText: '证据乙' }).first();
	await expect(evidence).toBeVisible();
	await evidence.evaluate(element => {
		const node = element.firstChild!;
		const offset = node.textContent!.lastIndexOf('重复原句');
		window.getSelection()!.setBaseAndExtent(node, offset, node, offset + 4);
		element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	await page.locator('.ai-annotation-button').click();
	const notes = pane(page).locator('.ai-annotation');
	await notes.first().locator('textarea').fill('这里指什么？');
	await notes.first().locator('.ai-annotation-jump').click();
	await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorOffset)).toBe('证据甲。重复原句。证据乙。'.length);
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await page.getByRole('button', { name: '批注选中的正文' }).click();
	await expect(notes).toHaveCount(2);
	await notes.last().locator('textarea').fill('能否再具体些？');
	await notes.last().locator('.ai-annotation-jump').click();
	await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('结尾段落');
	await input(page).fill('你好 分别回答');
	await page.getByRole('button', { name: '合并到草稿' }).click();
	await expect(input(page)).toContainText('这里指什么？');
	await expect(input(page)).toContainText('能否再具体些？');
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-user').last()).toContainText('分别回答');
	await expect(pane(page).locator('.ai-annotations')).toHaveCount(0);
});

test('attachment annotation jumps back to the right lines and can be deleted', async ({ page }) => {
	writeFixtureFile('assets/opt.py', 'print(1)\r\nprint(2)\r\n');
	appendToFixture('\n[opt.py](./assets/opt.py)\n');
	await openRetainNote(page);
	await editor(page).getByRole('link', { name: 'opt.py' }).click();
	const code = blockSheet(page).locator('.file-editor .cm-content');
	await expect(code).toContainText('print(2)');
	await code.press('ControlOrMeta+a');
	await blockSheet(page).getByRole('button', { name: '批注', exact: true }).click();
	const note = pane(page).locator('.ai-annotation');
	await expect(note).toContainText('blog/retainnote-fixture/assets/opt.py');
	await note.locator('.ai-annotation-jump').click();
	await expect(page.locator('.ai-file-line.is-marked')).toHaveCount(2);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: '删除批注 1' }).click();
	await expect(note).toHaveCount(0);
});
