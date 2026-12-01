import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// What is copied of an AI's answer (docs/features/ai-panel.md): a block by its handle (its menu: 复制, 插入到页面; picked,
// ⌘C copies it), a formula by the button over it, and what is selected, however it was selected (a paragraph
// triple-clicked, from the question into the answer): Markdown, its formulas as their TeX, the RetainNote's own kind
// with it (pasted in an article, blocks again).

test.beforeEach(() => resetFixture());

const pane = (page: Page) => page.locator('#side-ai');
const answer = (page: Page) => pane(page).locator('.ai-answer').last();

/** Asked (the stand-in AI answers as fake-acp.mjs says), its answer whole. */
export async function ask(page: Page, words: string, ends: string): Promise<void> {
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill(words);
	await input.press('Enter');
	await expect(answer(page)).toContainText(ends);
	await expect(pane(page).getByRole('button', { name: '发送' })).toBeVisible();
}

/**
 * What a copy put on the clipboard (every kind it wrote), however it was made: `act` makes it. Read as it is written
 * (the clipboard of an event is not to be read once the event is over, and a copy of its own is not seen by others).
 */
export async function copiedBy(page: Page, act: () => Promise<void>): Promise<Record<string, string>> {
	await page.evaluate(() => {
		const holder = window as { taken?: Record<string, string> | null; taking?: boolean };
		holder.taken = null;
		if (!holder.taking) {
			holder.taking = true;
			const set = DataTransfer.prototype.setData;
			DataTransfer.prototype.setData = function (type: string, value: string) {
				if (holder.taken) holder.taken[type] = value;
				return set.call(this, type, value);
			};
		}
		window.addEventListener('copy', () => (holder.taken = {}), { capture: true, once: true });
	});
	await act();
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	await page.waitForTimeout(100);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

const OWN = 'application/x-retainnote-blocks+json';

test('a paragraph triple-clicked (its selection running on past the answer): its Markdown, nothing after it', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '公式', '第二段');
	await answer(page).getByText('第二段').click({ clickCount: 3 });
	// (The browser's own copy, before: 第二段。 and empty lines after it, nothing of the RetainNote's own.)
	const data = await copiedBy(page, () => page.keyboard.press('ControlOrMeta+c'));
	expect(data['text/plain']).toBe('第二段。');
	expect(JSON.parse(data[OWN]!).markdown).toBe('第二段。');
});

test('selected from the question on into the answer: the question’s words and the answer as Markdown, formulas as TeX', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '公式', '第二段');
	await page.evaluate(() => {
		const question = [...document.querySelectorAll('#side-ai .ai-user .ai-bubble')].at(-1)!;
		const said = [...document.querySelectorAll('#side-ai .ai-answer .ai-message')].at(-1)!;
		const range = document.createRange();
		range.setStart(question.firstChild!, 0);
		range.setEnd(said, said.childNodes.length);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
	});
	const data = await copiedBy(page, () => page.keyboard.press('ControlOrMeta+c'));
	expect(data['text/plain']).toBe('公式\n\n质能关系 $E = mc^2$ 说明质量就是能量。\n\n第二段。');
	expect(data['text/plain']).not.toContain('𝐸');
});

test('a block’s handle: a menu (复制, 插入到页面); picked, the block is selected and ⌘C copies it; pasted in the article, a code block in its language', async ({ page }) => {
	appendToFixture('\n目标结尾。\n');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '代码', 'E = mc');
	const block = answer(page).locator('.ai-block').first();
	await block.hover();
	await block.locator('.ai-block-handle').click();
	const menu = page.getByRole('menu');
	await expect(menu.getByRole('menuitem', { name: '复制' })).toBeVisible();
	await expect(menu.getByRole('menuitem', { name: '插入到页面' })).toBeVisible();
	await expect(block).toHaveClass(/is-picked/u);
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	// Still picked: ⌘C copies it.
	await expect(block).toHaveClass(/is-picked/u);
	let data = await copiedBy(page, () => page.keyboard.press('ControlOrMeta+c'));
	expect(data['text/plain']).toBe('```python\nprint(1)\n```');
	expect(JSON.parse(data[OWN]!).markdown).toBe('```python\nprint(1)\n```');
	// 复制 from its menu: the same.
	await block.hover();
	await block.locator('.ai-block-handle').click();
	data = await copiedBy(page, () => page.getByRole('menuitem', { name: '复制' }).click());
	expect(data['text/plain']).toBe('```python\nprint(1)\n```');
	// Pasted in the article: a code block in its language.
	await editor(page).getByText('目标结尾。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
		document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	// 插入到页面 from the menu: put where the caret is, as a click on the handle did.
	await block.hover();
	await block.locator('.ai-block-handle').click();
	await page.getByRole('menuitem', { name: '插入到页面' }).click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown().match(/```python\nprint\(1\)\n```/gu)).toHaveLength(2);
});

test('a formula, in a block or in a line: a copy button over it on hover; its TeX, MathML for Word, 已复制 a moment', async ({ page }) => {
	appendToFixture('\n目标结尾。\n');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '代码', 'E = mc');
	const display = answer(page).locator('.ai-math-display').first();
	await display.hover();
	const button = page.locator('.ai-math-copy');
	await expect(button).toBeVisible();
	let data = await copiedBy(page, () => button.click());
	expect(data['text/plain']).toBe('$$\nE = mc^2\n$$');
	expect(data['text/html']).toMatch(/data-formula-block=""[^>]*><math[^>]*display="block"/u);
	expect(JSON.parse(data[OWN]!).markdown).toBe('$$\nE = mc^2\n$$');
	await expect(button).toHaveAttribute('aria-label', '已复制');
	await expect(page.locator('.retainnote-toast', { hasText: '已复制' })).toHaveCount(0);
	// Pasted in the article: a formula block.
	await editor(page).getByText('目标结尾。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
		document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('目标结尾。\n\n$$\nE = mc^2\n$$');
	// In a line.
	const inline = answer(page).locator('.ai-math .katex-html').first();
	await inline.hover();
	await expect(button).toBeVisible();
	data = await copiedBy(page, () => button.click());
	expect(data['text/plain']).toBe('$a+b$');
	expect(data['text/html']).toMatch(/data-type="math_inline" data-value="a\+b"><math/u);
});

test('the bar over words selected in an answer: 复制 first, as ⌘C copies (Markdown, formulas as TeX, MathML for Word), 已复制 a moment', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '公式', '第二段');
	// Both paragraphs selected, the pointer let go (the bar is offered then).
	await page.evaluate(() => {
		const said = [...document.querySelectorAll('#side-ai .ai-answer .ai-message')].at(-1)!;
		const paragraphs = said.querySelectorAll('p');
		const range = document.createRange();
		range.setStart(paragraphs[0]!, 0);
		range.setEnd(paragraphs[1]!, paragraphs[1]!.childNodes.length);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		paragraphs[1]!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	const bar = page.locator('.ai-selection-bar');
	await expect(bar.locator('button').first()).toHaveText('复制');
	const data = await copiedBy(page, () => bar.getByRole('button', { name: '复制' }).click());
	expect(data['text/plain']).toBe('质能关系 $E = mc^2$ 说明质量就是能量。\n\n第二段。');
	expect(data['text/html']).toContain('<math');
	expect(JSON.parse(data[OWN]!).markdown).toBe('质能关系 $E = mc^2$ 说明质量就是能量。\n\n第二段。');
	await expect(bar.locator('.ai-selection-copy')).toHaveText('已复制');
	await expect(page.locator('.retainnote-toast', { hasText: '已复制' })).toHaveCount(0);
});

test('the toolbar over words selected in an article: 复制, as ⌘C copies, 已复制 a moment', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).getByText(/^开头段落/u).click();
	await page.keyboard.press('Home');
	for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+ArrowRight');
	const copy = page.locator('.milkdown-toolbar [data-toolbar-item="copy"]');
	await expect(copy).toBeVisible();
	const data = await copiedBy(page, () => copy.click());
	expect(data['text/plain']).toBe('开头段落，行内公式');
	expect(JSON.parse(data[OWN]!).markdown.trim()).toBe('开头段落，行内公式');
	await expect(copy).toHaveAttribute('aria-label', '已复制');
});
