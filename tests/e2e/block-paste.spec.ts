import { expect, test, type Page } from '@playwright/test';

import { blockSheet, caretAfter, displayFormulas, editor, openRetainNote, paste, resetFixture } from './retainnote.ts';

// Blocks copied and pasted, in the article and the AI's input: what they were, nothing opened over the page; and what
// other apps put on the clipboard (VS Code, Word, a chat app, columns) made what it is.

const aiInput = (page: Page) => page.locator('#side-ai .ai-input .ProseMirror');

test.beforeEach(async ({ context }) => {
	resetFixture();
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
});

/** The block under the pointer, selected by its handle (as one does to copy it), then copied. */
async function copyBlock(page: Page, block: string): Promise<void> {
	await editor(page).locator(block).first().hover();
	await page.locator('.milkdown-block-handle .operation-item').last().click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+c');
}

test('a formula and a molecule copied by their handle, pasted: in as they were, nothing opened; typing goes on after them', async ({ page }) => {
	await openRetainNote(page);
	const formulas = await displayFormulas(page).count();
	await copyBlock(page, '.pm-display-math');
	await caretAfter(page, '结尾段落。');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(displayFormulas(page)).toHaveCount(formulas + 1);
	await expect(editor(page).locator('.pm-display-math.is-open')).toHaveCount(0);
	// (Its editor opened over it, the caret in it, before.)
	await page.keyboard.type('公式之后');
	await expect(editor(page).locator('p', { hasText: '公式之后' })).toBeVisible();

	const molecules = await editor(page).locator('.science-block').count();
	await copyBlock(page, '.science-block');
	await editor(page).getByText('公式之后', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(editor(page).locator('.science-block')).toHaveCount(molecules + 1);
	await expect(blockSheet(page)).toHaveCount(0);
	await page.keyboard.type('分子之后');
	await expect(editor(page).locator('p', { hasText: '分子之后' })).toBeVisible();
});

test('code of several lines copied from VS Code: one code block, the line before it left as it was', async ({ page }) => {
	await openRetainNote(page);
	await caretAfter(page, '结尾段落。');
	await page.keyboard.press('Enter');
	await paste(page, { html: '<div><div>def f():</div><div>    return 1</div></div>', text: 'def f():\n    return 1', vscode: 'python' });
	const code = editor(page).locator('.milkdown-code-block').last();
	await expect(code.locator('.cm-content')).toHaveText(/def f\(\):\s*return 1/u);
	await expect(editor(page).getByText('结尾段落。', { exact: true })).toBeVisible();
	await expect(editor(page).locator('p', { hasText: 'return 1' })).toHaveCount(0);
});

const WORD =
	'<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>' +
	'<p class=MsoListParagraph style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">1.<span>&nbsp; </span></span>第一条</p>' +
	'<p class=MsoListParagraph style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">a.</span>子条</p>' +
	'<p class=MsoListParagraph style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">2.</span>第二条</p>' +
	'<p class=MsoNormal>正文</p></body></html>';

test('a numbered list copied from Word is a list, its levels too, its numbers not text', async ({ page }) => {
	await openRetainNote(page);
	await caretAfter(page, '结尾段落。');
	await page.keyboard.press('Enter');
	await paste(page, { html: WORD, text: '1.第一条\na.子条\n2.第二条\n正文' });
	// Each item's words alone: Word's number (`1.`) is the list's, drawn by it, not text in the item.
	await expect(editor(page).locator('ol li p', { hasText: '第一条' })).toHaveText('第一条');
	await expect(editor(page).locator('ol li p', { hasText: '第二条' })).toHaveText('第二条');
	await expect(editor(page).locator('ol ol li p')).toHaveText('子条');
	await expect(editor(page).locator('p', { hasText: '正文' })).toHaveText('正文');
});

/** Pasted, as a browser pastes, into the AI's input (empty), and said: what the AI is told. */
async function said(page: Page, data: { html?: string; text: string }): Promise<string> {
	await aiInput(page).click();
	await page.evaluate(({ html, text }) => {
		const clipboard = new DataTransfer();
		if (html) clipboard.setData('text/html', html);
		clipboard.setData('text/plain', text);
		document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	const told = page.waitForRequest((request) => request.url().endsWith('/prompt') && request.method() === 'POST');
	await page.locator('#side-ai').getByRole('button', { name: '发送' }).click();
	const text = (JSON.parse((await told).postData() ?? '{}') as { text: string }).text;
	// The next in a conversation of its own (the stand-in AI's answer waits on a question).
	await page.locator('#side-ai').getByRole('button', { name: '新对话' }).click();
	await expect(aiInput(page)).toHaveText('');
	return text;
}

test('pasted in the AI’s input as in an article: a formula, Markdown from a chat app, columns, a list from Word', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	// A formula block copied from an article (formula-copy.ts): its TeX, not the letters it is drawn with.
	const formula = '<div data-language="LaTeX" data-fence="$$" data-formula-block=""><math alttext="\\sum_i x_i" display="block"><mi>x</mi></math></div>';
	expect(await said(page, { html: formula, text: '\\sum_i x_i' })).toBe('$$\n\\sum_i x_i\n$$');
	// Nothing opened over it: the formula's editor is not up.
	await expect(page.locator('#side-ai .pm-display-math.is-open')).toHaveCount(0);
	// Markdown a chat app put on the clipboard as bare HTML: Markdown, not its marks escaped (`\##`).
	const chat = '<p>## 结论</p><p>- 一</p><p>- **二**</p>';
	expect(await said(page, { html: chat, text: '## 结论\n- 一\n- **二**' })).toBe('## 结论\n\n- 一\n- **二**');
	// Columns between tabs: a table.
	expect(await said(page, { text: '名称\t能量\nH2O\t-76.0' })).toBe('| 名称 | 能量 |\n| --- | --- |\n| H2O | -76.0 |');
	// A list from Word: a list.
	expect(await said(page, { html: WORD, text: '1.第一条\na.子条\n2.第二条\n正文' })).toBe('1. 第一条\n   1. 子条\n2. 第二条\n\n正文');
});
