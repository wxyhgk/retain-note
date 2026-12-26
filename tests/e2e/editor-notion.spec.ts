import { expect, test, type Page } from '@playwright/test';

import { editor, resetFixture, savedMarkdown, saveStatus, slug, writeArticle, submenuItem } from './retainnote.ts';

// How the writing looks and answers as Notion's: the space between blocks, code, empty blocks' words, the keys and menus
// that turn and colour a block, the ＋. Sizes as measured on a page Notion publishes (docs/features/editor.md).

/** Opens an article of `body` alone (nothing else drawn in it); saved only when asked. */
async function open(page: Page, body: string): Promise<void> {
	writeArticle(slug, `---\ntitle: 样子\ndescription: ""\ndraft: true\npubDate: "2026-12-26"\n---\n\n${body}`);
	await page.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 600_000;
	});
	await page.goto(`/retainnote?article=${slug}`);
	await expect(editor(page)).toBeVisible();
	await expect(saveStatus(page)).toHaveText('已载入');
	await page.evaluate(() => document.fonts.ready);
}

/** What is written in the file after the front matter, once saved. */
async function saved(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n').split('\n---\n').slice(1).join('\n---\n').trim();
}

test.beforeEach(() => resetFixture());
test.afterAll(() => resetFixture());

test('the space between blocks is even, and the text of lists and toggles starts on one line', async ({ page }) => {
	const body = '第一段。\n\n第二段。\n\n## 二级\n\n标题下面。\n\n- 甲\n- 乙\n  - 丙\n- 丁\n\n1. 一\n2. 二\n\n接着。\n\n> 引一。\n\n<details>\n<summary>折叠</summary>\n\n里面。\n\n</details>\n\n线上面。\n\n---\n\n线下面。\n\n##### 五级\n\n完。\n';
	await open(page, body);
	/** Each line of text by its words: where its line box starts and ends (without the padding), and its left. */
	const lines = await editor(page).evaluate((root) =>
		Object.fromEntries(
			[...root.querySelectorAll<HTMLElement>('p, h2, h5, hr, .toggle-summary')].map((element) => {
				const box = element.getBoundingClientRect();
				const style = getComputedStyle(element);
				const name = element instanceof HTMLInputElement ? element.value : element.textContent || element.tagName;
				return [name, { top: box.top + parseFloat(style.paddingTop), bottom: box.bottom - parseFloat(style.paddingBottom), left: box.left + parseFloat(style.paddingLeft), size: parseFloat(style.fontSize) }];
			}),
		),
	);
	const gap = (above: string, below: string) => Math.round(lines[below]!.top - lines[above]!.bottom);
	expect(gap('第一段。', '第二段。')).toBe(16);
	expect(gap('第二段。', '二级')).toBe(36);
	expect(gap('二级', '标题下面。')).toBe(16);
	// A list's items, a nested one, the one after it, another kind of list right after: the same step.
	expect([gap('甲', '乙'), gap('乙', '丙'), gap('丙', '丁'), gap('丁', '一'), gap('一', '二')]).toEqual([6, 6, 6, 6, 6]);
	expect(gap('折叠', '里面。')).toBe(10);
	expect(gap('二', '接着。')).toBe(16);
	expect([gap('接着。', '引一。'), gap('引一。', '折叠')]).toEqual([16, 16]);
	// A divider in the middle of what it parts.
	expect(gap('线上面。', 'HR')).toBe(gap('HR', '线下面。'));
	const indent = (name: string) => Math.round(lines[name]!.left - lines['第一段。']!.left);
	expect([indent('甲'), indent('折叠'), indent('里面。'), indent('丙')]).toEqual([30, 30, 30, 60]);
	expect(lines['五级']!.size).toBe(lines['第一段。']!.size);
	// How it looks is not in the file.
	await editor(page).getByText('完。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('了');
	expect(await saved(page)).toBe(body.replace('完。', '完。了').trim());
});

test('code is 14px in colours that read on the page, light and dark', async ({ page }) => {
	await open(page, '```js\nconst word = 1; // 说明\n```\n\n完。\n');
	const code = editor(page).locator('.milkdown-code-block');
	await expect(code.locator('.cm-line')).toHaveText('const word = 1; // 说明');
	await expect(code.locator('.cm-scroller')).toHaveCSS('font-size', '14px');
	/** The least contrast of any of the line's words against the page (the block's own fill is all but that). */
	const contrast = () =>
		code.locator('.cm-line').evaluate((line) => {
			const luminance = (colour: string) => {
				const [r, g, b] = colour.match(/[\d.]+/gu)!.slice(0, 3).map((part) => {
					const value = Number(part) / 255;
					return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
				});
				return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
			};
			const ground = luminance(getComputedStyle(line.closest('.editor-scroll')!).backgroundColor);
			return Math.min(...[line, ...line.querySelectorAll('span')].map((element) => {
				const ink = luminance(getComputedStyle(element).color);
				return (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05);
			}));
		});
	const keyword = code.locator('.tok-keyword');
	const light = await keyword.evaluate((element) => getComputedStyle(element).color);
	expect(await contrast()).toBeGreaterThan(4.5);
	await page.evaluate(() => {
		document.documentElement.dataset.theme = 'dark';
	});
	await expect.poll(() => keyword.evaluate((element) => getComputedStyle(element).color)).not.toBe(light);
	expect(await contrast()).toBeGreaterThan(4.5);
});

test('an empty heading, to-do or quote says what it is; the words are only shown', async ({ page }) => {
	await open(page, '开头。\n');
	const word = (text: string) => editor(page).locator(`.pm-empty-word[data-word="${text}"]`);
	const shown = (text: string) => word(text).evaluate((element) => getComputedStyle(element, '::before').content);
	await editor(page).getByText('开头。').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('## ');
	expect(await shown('标题 2')).toBe('"标题 2"');
	await page.keyboard.type('路线');
	await expect(word('标题 2')).toHaveCount(0);
	for (let i = 0; i < 2; i += 1) await page.keyboard.press('Backspace');
	await expect(word('标题 2')).toHaveCount(1);
	await page.keyboard.press('Enter');
	// Left empty, the heading goes on saying so; an empty line of the page still says how to write there.
	await expect(word('标题 2')).toHaveCount(1);
	await expect(editor(page).locator('.crepe-placeholder')).toHaveAttribute('data-placeholder', '按空格让 AI 写，输入 / 插入块');
	await page.keyboard.type('[] ');
	expect(await shown('待办')).toBe('"待办"');
	// ⌫ right after takes the to-do back to what was typed, the caret where it was.
	await page.keyboard.press('Backspace');
	await expect(word('待办')).toHaveCount(0);
	await expect(editor(page).locator('> p').last()).toHaveText('[] ');
	for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
	await page.keyboard.type('- ');
	expect(await shown('列表')).toBe('"列表"');
	await page.keyboard.type('一项');
	await expect(word('列表')).toHaveCount(0);
	await page.keyboard.press('Enter');
	await expect(word('列表')).toHaveCount(1);
	await page.keyboard.press('Enter');
	await expect(word('列表')).toHaveCount(0);
	await page.keyboard.type('> ');
	expect(await shown('引用')).toBe('"引用"');
	await page.keyboard.type('一句');
	await expect(word('引用')).toHaveCount(0);
	expect(await saved(page)).toBe('开头。\n\n##\n\n- 一项\n\n> 一句');
});

test('the keys that turn a block: ⌥⌘0–8, the caret kept where it was', async ({ page }) => {
	await open(page, '一二三四。\n\n- 甲\n- 乙乙\n\n> [!TIP]\n> 提示里。\n>\n> 第二行。\n\n| 名 | 值 |\n| --- | --- |\n| 格子 | 1 |\n');
	const mac = await page.evaluate(() => navigator.platform.includes('Mac'));
	const turn = (digit: number) => page.keyboard.press(`${mac ? 'Meta+Alt' : 'Control+Shift'}+Digit${digit}`);
	/** Puts the caret `characters` into the line that says `text`. */
	const caretIn = async (text: string, characters: number) => {
		await editor(page).getByText(text, { exact: true }).click();
		await page.keyboard.press('Home');
		for (let i = 0; i < characters; i += 1) await page.keyboard.press('ArrowRight');
	};
	await caretIn('一二三四。', 2);
	await turn(2);
	await page.keyboard.type('，');
	await expect(editor(page).locator('h2')).toHaveText('一二，三四。');
	await turn(4);
	await expect(editor(page).locator('.label.unchecked')).toHaveCount(1);
	await turn(0);
	await page.keyboard.type('！');
	await expect(editor(page).locator('> p').first()).toHaveText('一二，！三四。');
	await turn(7);
	await expect(editor(page).locator('.toggle-body > p')).toHaveText('一二，！三四。');
	// Inside it, the line alone.
	await turn(3);
	await expect(editor(page).locator('.toggle-body > h3')).toHaveText('一二，！三四。');
	// One item of a list; one line of a callout; nothing in a table.
	await caretIn('乙乙', 1);
	await turn(1);
	await page.keyboard.type('-');
	await expect(editor(page).locator('h1')).toHaveText('乙-乙');
	await caretIn('第二行。', 0);
	await turn(5);
	await expect(editor(page).locator('.callout-body > ul')).toHaveText('第二行。');
	await caretIn('格子', 0);
	await turn(1);
	await expect(editor(page).locator('h1')).toHaveCount(1);
	const file = await saved(page);
	expect(file).toContain('- 甲\n\n# 乙-乙\n');
	expect(file).toMatch(/> 提示里。\n>\n> [-*] 第二行。/u);
	// The block menu says the key.
	await editor(page).locator('h1').hover();
	const grip = page.locator('.milkdown-block-handle .operation-item').last();
	await grip.click();
	await expect((await submenuItem(page, 'turn-into', 'turn-h2')).locator('.hint')).toHaveText(mac ? '⌥⌘2' : 'Ctrl+Shift+2');
});

test('颜色 in the block menu colours the whole block; ⇧⌘H gives the colour last used', async ({ page }) => {
	await open(page, '第一段 **粗体** 字。\n\n第二段。\n\n```js\nlet a;\n```\n');
	const colours = page.locator('.block-submenu');
	const menuOf = async (block: ReturnType<typeof editor>) => {
		await block.hover();
		await page.locator('.milkdown-block-handle[data-show="true"] .operation-item').last().click();
		await expect(page.locator('.milkdown-block-menu')).toBeVisible();
	};
	const first = editor(page).locator('> p').first();
	// The caret in the block or not, its menu is for all of it.
	await first.click();
	await menuOf(first);
	await expect(page.locator('.pm-block-range').first()).toBeVisible();
	await submenuItem(page, 'color', 'text_color-red');
	// Esc closes the menu when the keys are in it, not in the list; the editor has them again.
	await page.keyboard.press('Escape');
	await expect(colours).toHaveCount(0);
	await expect(editor(page)).toBeFocused();
	await menuOf(first);
	await (await submenuItem(page, 'color', 'text_color-red')).click();
	await expect(colours).toHaveCount(0);
	await expect(first.locator('[data-color="red"]').first()).toBeVisible();
	expect(await first.evaluate((line) => [...line.querySelectorAll('[data-color="red"]')].map((part) => part.textContent).join(''))).toBe('第一段 粗体 字。');
	// The same again, on words selected.
	await editor(page).getByText('第二段。').click({ clickCount: 3 });
	await page.keyboard.press('ControlOrMeta+Shift+h');
	await expect(editor(page).locator('> p').nth(1).locator('[data-color="red"]')).toHaveText('第二段。');
	await page.keyboard.press('ControlOrMeta+Shift+h');
	await expect(editor(page).locator('> p').nth(1).locator('[data-color="red"]')).toHaveCount(0);
	// Code has no colours to give.
	await menuOf(editor(page).locator('.milkdown-code-block'));
	await expect(page.locator('.milkdown-block-menu [data-key="color"]')).toHaveCount(0);
	await page.keyboard.press('Escape');
	const text = await saved(page);
	expect(text).toContain('data-color="red"');
	expect(text.split('\n\n').slice(1).join('\n\n')).toBe('第二段。\n\n```js\nlet a;\n```');
});

test('a whole block coloured: spans round its words in the file, and the file as it was once the colour is off', async ({ page }) => {
	const plain = '旧的 <span data-color="blue" style="color: #337ea9">蓝字</span>、 *斜* 不动。\n\n字 **粗体** 和 $a_1+b$，[链接](https://example.com/a_b)。\n\n- 甲\n- 乙 `code` 尾\n\n> 引 **一** 句。\n\n完。';
	await open(page, `${plain}\n`);
	const blocks = { 段落: editor(page).locator('> p').nth(1), 列表项: editor(page).getByText('乙', { exact: false }).first(), 引用: editor(page).locator('blockquote') };
	const colour = async (block: ReturnType<typeof editor>, mark: 'text_color' | 'highlight', name: string) => {
		await block.hover();
		await page.locator('.milkdown-block-handle[data-show="true"] .operation-item').last().click();
		await (await submenuItem(page, 'color', `${mark}-${name}`)).click();
		await expect(page.locator('.milkdown-block-menu')).toBeHidden();
	};
	for (const block of Object.values(blocks)) await colour(block, 'text_color', 'red');
	await colour(blocks.段落, 'highlight', 'yellow');
	const red = (words: string) => `<span data-color="red" style="color: #d44c47">${words}</span>`;
	expect(await saved(page)).toBe(
		plain
			.replace(/字 \*\*粗体.*。/u, (line) => `<mark data-color="yellow" style="background: #fbf3db">${red(line)}</mark>`)
			.replace(/乙.*尾/u, red)
			.replace(/引 .*句。/u, red),
	);
	for (const block of Object.values(blocks)) await colour(block, 'text_color', 'none');
	await colour(blocks.段落, 'highlight', 'none');
	expect(await saved(page)).toBe(plain);
});

test('/红色, /蓝色背景, /默认颜色, /创建副本: what the line itself is given', async ({ page }) => {
	await open(page, '写字。\n\n下一段。\n');
	const lines = editor(page).locator('> p');
	const pick = async (typed: string, label: string) => {
		await page.keyboard.type(`/${typed}`);
		const item = page.locator('.milkdown-slash-menu[data-show="true"] li').filter({ hasText: label }).first();
		await expect(item).toBeVisible();
		await item.click();
		await expect(page.locator('.milkdown-slash-menu[data-show="true"]')).toHaveCount(0);
	};
	await lines.first().click();
	await page.keyboard.press('End');
	// Each of the menu's on a line of its own height: the icon, the name, what it is for beside it.
	await page.keyboard.type('/h1');
	const row = page.locator('.milkdown-slash-menu[data-show="true"] li').first();
	await expect(row).toBeVisible();
	expect((await row.boundingBox())!.height).toBeLessThanOrEqual(32);
	for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
	await pick('red', '红色');
	await expect(lines.first().locator('span[data-color="red"]')).toHaveText('写字。');
	await pick('蓝色背景', '蓝色背景');
	await expect(lines.first().locator('mark[data-color="blue"]')).toHaveText('写字。');
	await pick('默认颜色', '默认颜色');
	await expect(lines.first().locator('[data-color]')).toHaveCount(0);
	await expect(lines.first()).toHaveText('写字。');
	await pick('duplicate', '创建副本');
	await expect(lines).toHaveText(['写字。', '写字。', '下一段。']);
	// An empty line: what is typed in it next.
	await lines.last().click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await pick('hongse', '红色');
	await page.keyboard.type('红的');
	await expect(lines.last().locator('span[data-color="red"]')).toHaveText('红的');
	expect(await saved(page)).toContain('写字。\n\n写字。\n\n下一段。\n\n<span data-color="red"');
});

test('the ＋: under the block, over it with ⌥, in an empty line that line itself', async ({ page }) => {
	await open(page, '甲。\n\n乙。\n\n- 一\n- 二\n\n丙。\n');
	const lines = editor(page).locator('p');
	const menu = page.locator('.milkdown-slash-menu[data-show="true"]');
	const add = async (block: ReturnType<typeof editor>, modifiers: 'Alt'[] = []) => {
		await block.hover();
		const plus = page.locator('.milkdown-block-handle[data-show="true"] .operation-item').first();
		await plus.hover();
		await expect(plus).toHaveAttribute('title', /加在上面/u);
		await plus.click({ modifiers });
		await expect(menu).toBeVisible();
	};
	await add(lines.first());
	await expect(lines).toHaveText(['甲。', '', '乙。', '一', '二', '丙。']);
	// Beside the empty line now: the menu is for it, no line more.
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await add(lines.nth(1));
	await expect(lines).toHaveText(['甲。', '', '乙。', '一', '二', '丙。']);
	await page.keyboard.type('h2');
	await expect(menu.locator('li').first()).toContainText('标题 2');
	await page.keyboard.press('Enter');
	await page.keyboard.type('小标题');
	await expect(editor(page).locator('h2')).toHaveText('小标题');
	await add(editor(page).getByText('乙。'), ['Alt']);
	await page.keyboard.press('Escape');
	await page.keyboard.type('乙的上面。');
	// (Changes within half a second of each other are undone as one.)
	await page.waitForTimeout(700);
	await add(editor(page).getByText('二', { exact: true }), ['Alt']);
	await page.keyboard.press('Escape');
	await page.keyboard.type('夹在中间');
	expect(await saved(page)).toBe('甲。\n\n## 小标题\n\n乙的上面。\n\n乙。\n\n- 一\n\n夹在中间\n\n- 二\n\n丙。');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(lines).toHaveText(['甲。', '乙的上面。', '乙。', '一', '二', '丙。']);
	// Over a list's first item: over the list.
	await add(editor(page).getByText('一', { exact: true }), ['Alt']);
	await expect(lines).toHaveText(['甲。', '乙的上面。', '乙。', '', '一', '二', '丙。']);
	await expect(editor(page).locator('ul')).toHaveCount(1);
});

test('the toolbar over selected words: its buttons in Notion’s order, all of them there', async ({ page }) => {
	await open(page, '一二三四。\n');
	await editor(page).locator('> p').first().selectText();
	const toolbar = page.locator('.milkdown-toolbar[data-show="true"]');
	await expect(toolbar).toBeVisible();
	const keys = await toolbar.locator('[data-toolbar-item]').evaluateAll((buttons) => buttons.map((button) => (button as HTMLElement).dataset.toolbarItem));
	expect(keys).toEqual(['turn-into', 'bold', 'italic', 'underline', 'strikethrough', 'code', 'latex', 'link', 'highlight', 'color', 'annotate', 'superscript', 'subscript', 'keyboard', 'copy', 'clear-format', 'ask-ai']);
	// The panels still find their buttons.
	await toolbar.locator('[data-toolbar-item="color"]').click();
	await expect(page.locator('.note-color-panel')).toBeVisible();
	await page.locator('.note-color-panel [data-color-mark="text_color"] [data-color="blue"]').click();
	await expect(editor(page).locator('[data-color="blue"]')).toHaveText('一二三四。');
});
