import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, openSettings, paste, resetFixture, savedMarkdown, saveStatus, workIn } from './retainnote.ts';

// Four of Ramet's editor's things, in the RetainNote: words in a colour or on one (color-marks.ts), 目录 in the page
// (`[TOC]`, toc-block.ts), any page or audio and video file embedded (plugins/embed), and every key listed in 设置.

test.beforeEach(async ({ page }) => {
	resetFixture();
	// Another site's page in a frame: answered here, not fetched.
	await page.route(/^https:\/\/(example\.com|www\.figma\.com)\//u, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>别的网站</p>' }));
});

async function save(page: Page): Promise<string> {
	await page.waitForTimeout(500);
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

/** A block from the slash menu, on a new line after the last paragraph. */
async function fromSlashMenu(page: Page, typed: string, label: string): Promise<void> {
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type(typed);
	await expect(page.locator('.milkdown-slash-menu .menu-groups [data-index] .menu-item-label').first()).toHaveText(label);
	await page.waitForTimeout(100);
	await page.keyboard.press('Enter');
}

const color = (page: Page, selector: string, property: 'color' | 'backgroundColor') => editor(page).locator(selector).first().evaluate((element, name) => getComputedStyle(element)[name], property);

test('colours: read from the file in the page’s colours (a dark page’s too), chosen in the toolbar, written with their names', async ({ page }) => {
	appendToFixture('\n颜色：<span data-color="red" style="color: #d44c47">红字</span>和<mark data-color="blue" style="background: #e7f3f8">蓝底</mark>，还有 ==重点==\n\n要上色的几个字\n');
	await openRetainNote(page);
	await expect(editor(page).locator('span[data-color="red"]')).toHaveText('红字');
	await expect(editor(page).locator('mark[data-color="blue"]')).toHaveText('蓝底');
	// Obsidian's ==…== is a highlight.
	await expect(editor(page).locator('p', { hasText: '颜色：' }).locator('mark:not([data-color])')).toHaveText('重点');
	expect(await color(page, 'span[data-color="red"]', 'color')).toBe('rgb(207, 81, 72)');
	expect(await color(page, 'mark[data-color="blue"]', 'backgroundColor')).toBe('rgb(229, 242, 252)');
	await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	expect(await color(page, 'span[data-color="red"]', 'color')).toBe('rgb(223, 84, 82)');
	expect(await color(page, 'mark[data-color="blue"]', 'backgroundColor')).toBe('rgb(35, 56, 80)');
	await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));

	await selectEnd(page, '要上色', 3);
	await page.locator('.milkdown-toolbar [aria-label="颜色"]').click();
	const panel = page.locator('.note-color-panel');
	await expect(panel).toBeVisible();
	await expect(panel.locator('[data-color-mark="text_color"] .note-color-swatch')).toHaveCount(10);
	await panel.locator('[data-color-mark="text_color"] [data-color="green"]').click();
	await panel.locator('[data-color-mark="highlight"] [data-color="yellow"]').click();
	await expect(panel.locator('[data-color-mark="text_color"] [data-color="green"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(editor(page).locator('span[data-color="green"]')).toHaveText('几个字');
	await expect(editor(page).locator('mark[data-color="yellow"]')).toHaveText('几个字');
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);
	const saved = await save(page);
	expect(saved).toContain('<span data-color="green" style="color: #448361">');
	expect(saved).toContain('<mark data-color="yellow" style="background: #fbf3db">');
	// What was read and not touched is written as it was.
	expect(saved).toContain('颜色：<span data-color="red" style="color: #d44c47">红字</span>和<mark data-color="blue" style="background: #e7f3f8">蓝底</mark>，还有 ==重点==\n');

	// 清除格式 takes the colours off too.
	await selectEnd(page, '要上色', 3);
	await page.locator('.milkdown-toolbar [aria-label="清除格式"]').click();
	await expect(editor(page).locator('p', { hasText: '要上色' }).locator('span[data-color], mark')).toHaveCount(0);
	expect(await save(page)).toContain('\n要上色的几个字\n');

	// Typed: ==重点== is a highlight as soon as it is closed.
	await editor(page).locator('p', { hasText: '要上色' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('，==新的==');
	await expect(editor(page).locator('p', { hasText: '要上色' }).locator('mark')).toHaveText('新的');
	// Written as it was typed.
	expect(await save(page)).toContain('\n要上色的几个字，==新的==\n');
});

test('目录: [TOC] in the file is a list of the headings; from the slash menu; a row clicked goes to its heading', async ({ page }) => {
	appendToFixture('\n[TOC]\n\n## 第一节\n\n正文一。\n\n### 小节\n\n正文二。\n');
	await openRetainNote(page);
	const toc = editor(page).locator('.toc-block').first();
	await expect(toc.locator('.toc-row')).toHaveText(['第一节', '小节']);
	await expect(toc.locator('.toc-row').nth(1)).toHaveAttribute('data-level', '1');

	// It follows the headings as they are written.
	await editor(page).locator('h2', { hasText: '第一节' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('（改）');
	await expect(toc.locator('.toc-row').first()).toHaveText('第一节（改）');

	await fromSlashMenu(page, '/目录', '目录');
	await expect(editor(page).locator('.toc-block')).toHaveCount(2);
	const saved = await save(page);
	expect(saved).toContain('\n[TOC]\n\n## 第一节（改）\n');
	expect(saved).toMatch(/结尾段落。\n\n\[TOC\]\n/u);

	// Clicked, a row takes the editor to its heading.
	await editor(page).locator('.toc-block').first().scrollIntoViewIfNeeded();
	await editor(page).locator('.toc-block').last().locator('.toc-row', { hasText: '小节' }).click();
	const heading = editor(page).locator('h3', { hasText: '小节' });
	await expect(heading).toBeInViewport();
});

test('嵌入: any page in a sandboxed frame, an audio file in its player; never a page of this machine', async ({ page }) => {
	await openRetainNote(page);
	await fromSlashMenu(page, '/嵌入', '嵌入');
	const block = editor(page).locator('.embed-block').last();
	const input = block.locator('input[type="url"]');
	await expect(input).toBeFocused();
	// This machine's pages are never put in a frame.
	await page.keyboard.type('http://127.0.0.1:4321/retainnote');
	await page.keyboard.press('Enter');
	await expect(page.getByText(/不嵌入本机和内网的地址/u)).toBeVisible();
	await expect(block.locator('iframe')).toHaveCount(0);
	await input.fill('https://example.com/board');
	await page.keyboard.press('Enter');
	const frame = block.locator('iframe');
	await expect(frame).toHaveAttribute('src', 'https://example.com/board');
	await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation');
	await expect(page.frameLocator('.embed-block iframe').locator('p')).toHaveText('别的网站');
	// Taller, without the page loaded again.
	await block.hover();
	await block.locator('.block-stage-handle.is-bottom').focus();
	for (let press = 0; press < 5; press += 1) await page.keyboard.press('ArrowDown');
	await expect(block.locator('.note-embed-frame')).toHaveCSS('height', '500px');
	expect(await save(page)).toContain('结尾段落。\n\n```embed\nhttps://example.com/board\nheight: 500\n```\n');

	// An audio file's address pasted alone on its line: 嵌入 first.
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await paste(page, { text: 'https://example.com/talk.mp3' });
	await expect(page.locator('.link-paste-menu').getByRole('menuitem')).toHaveText(['嵌入', '网页书签', '提及', '保持链接']);
	await page.keyboard.press('Enter');
	await expect(editor(page).locator('.embed-block audio')).toHaveAttribute('src', 'https://example.com/talk.mp3');
	expect(await save(page)).toContain('```embed\nhttps://example.com/talk.mp3\n```');
});

test('快捷键 in 设置: every key, from the names they are bound by; a plugin’s command’s too', async ({ page }) => {
	await openRetainNote(page);
	const general = await openSettings(page, 'general');
	await general.locator('[data-fold-trigger="general-keys"]').click();
	const list = page.locator('#shortcut-settings');
	await expect(list).toBeVisible();
	const mac = await page.evaluate(() => /Mac/u.test(navigator.platform));
	const row = (label: string) => list.locator('[data-shortcut-row]', { hasText: label });
	await expect(row('高亮').locator('kbd')).toHaveText([mac ? '⇧⌘H' : 'Ctrl+Shift+H']);
	await expect(row('在全部页面里查找替换').locator('kbd')).toHaveText([mac ? '⇧⌘F' : 'Ctrl+Shift+F']);
	await expect(row('创建副本').locator('kbd')).toHaveText([mac ? '⌘D' : 'Ctrl+D']);
	await expect(row('专注模式').locator('kbd')).toHaveText([mac ? '⌥⌘F' : 'Ctrl+Alt+F']);
	// The word count plugin's command (plugins/word-count: keys Mod-Alt-w).
	await expect(list.locator('[data-shortcut-group="plugins"] [data-shortcut-row]').locator('kbd', { hasText: mac ? '⌥⌘W' : 'Ctrl+Alt+W' })).toHaveCount(1);

	// Found by 设置's search.
	await page.locator('#settings-search').fill('快捷键');
	await expect(page.locator('[data-settings-result="shortcuts"]')).toBeVisible();
});
