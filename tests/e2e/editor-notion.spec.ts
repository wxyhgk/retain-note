import { expect, test, type Page } from '@playwright/test';

import { editor, resetFixture, savedMarkdown, saveStatus, slug, writeArticle } from './retainnote.ts';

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
	const body = '第一段。\n\n第二段。\n\n## 二级\n\n标题下面。\n\n- 甲\n- 乙\n  - 丙\n- 丁\n\n<details>\n<summary>折叠</summary>\n\n里面。\n\n</details>\n\n线上面。\n\n---\n\n线下面。\n\n##### 五级\n\n完。\n';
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
	// A list's items, a nested one and the one after it: the same step.
	expect([gap('甲', '乙'), gap('乙', '丙'), gap('丙', '丁'), gap('折叠', '里面。')]).toEqual([11, 11, 11, 11]);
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
	await expect(page.locator('.milkdown-block-menu [data-key="turn-h2"] .hint')).toHaveText(mac ? '⌥⌘2' : 'Ctrl+Shift+2');
});
