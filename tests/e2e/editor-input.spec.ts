import { expect, test, type Page } from '@playwright/test';

import { editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, workspaceMenu } from './retainnote.ts';

// Typing as ArcMD has it (@blog/editor-kit/typing/smart-typing.ts): Markdown's inline delimiters taken as soon as they
// close, `--` a dash, `...` an ellipsis, `---` a divider, a pipe row and ↩ a table, and ⌫ right after any of these (or
// an input rule's) giving back what was typed; brackets and quotes paired, Chinese ones too, not while an input method
// writes; Tab out of a pair; `@今天`.

test.beforeEach(() => resetFixture());
// Sharp screenshots of the capsule and the table (looked at by eye).
test.use({ deviceScaleFactor: 2 });

/** The caret on a new empty line after the fixture's last paragraph. */
async function newLine(page: Page): Promise<void> {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

/** What was written after the fixture's last paragraph, once saved. */
async function written(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const saved = savedMarkdown();
	return saved.slice(saved.indexOf('结尾段落。') + '结尾段落。'.length).trim();
}

/** The block the caret is in (its text, as shown). */
const caretBlock = (page: Page) => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p, li, h1, h2, h3, td, th')?.textContent ?? '');

test('marks typed are taken as their closer is: bold, italic, both, strikethrough, code; the next words plain', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('有 **粗**后 *斜*后 ***都***后 ~~删~~后 `码`后。');
	const line = editor(page).locator('p', { hasText: '有 粗后' });
	await expect(line.locator('strong', { hasText: /^粗$/u })).toBeVisible();
	await expect(line.locator('em', { hasText: /^斜$/u })).toBeVisible();
	await expect(line.locator('strong em, em strong').filter({ hasText: /^都$/u })).toHaveCount(1);
	await expect(line.locator('del, s', { hasText: /^删$/u })).toBeVisible();
	await expect(line.locator('code', { hasText: /^码$/u })).toBeVisible();
	expect(await written(page)).toMatch(/^有 \*\*粗\*\*后 \*斜\*后 (?:\*\*\*都\*\*\*|\*\*\*都\*\*\*|_\*\*都\*\*_|\*\*_都_\*\*)后 ~~删~~后 `码`后。$/u);
});

test('what is not taken: an escaped star, a space inside, a C--H bond, an option --gfn, a web address', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('\\*不斜* 和 ** 不粗** 和 C--H 和 xtb --gfn 2 和 https://a.org/x--y...');
	const line = editor(page).locator('p', { hasText: '不斜' });
	await expect(line.locator('em, strong')).toHaveCount(0);
	await expect(line).toHaveText('\\*不斜* 和 ** 不粗** 和 C--H 和 xtb --gfn 2 和 https://a.org/x--y...');
});

test('`--` a dash, `...` an ellipsis, `---` on its own line a divider; ⌫ right after each gives back what was typed', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('甲 -- 乙...');
	await expect(editor(page).locator('p', { hasText: '甲' })).toHaveText('甲 — 乙…');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('!');
	await expect(editor(page).locator('p', { hasText: '甲' })).toHaveText('甲 — 乙...!');
	await page.keyboard.type(' --');
	await page.keyboard.press('Backspace');
	await expect(editor(page).locator('p', { hasText: '甲' })).toHaveText('甲 — 乙...! --');
	await page.keyboard.press('Enter');
	const rules = await editor(page).locator('hr').count();
	await page.keyboard.type('---');
	await expect(editor(page).locator('hr')).toHaveCount(rules + 1);
	await page.keyboard.press('Backspace');
	await expect(editor(page).locator('hr')).toHaveCount(rules);
	await expect(editor(page).locator('p', { hasText: /^---$/u })).toHaveCount(1);
	await page.keyboard.press('Enter');
	await page.keyboard.type('---');
	await page.keyboard.type('下一行');
	await expect(editor(page).locator('hr')).toHaveCount(rules + 1);
	expect(await written(page)).toMatch(/^甲 — 乙\.\.\.! --\n\n\\?---\n\n---\n\n下一行$/u);
});

test('⌫ right after a mark is taken gives back the delimiters and the caret after them; so after `# ` and `- `', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('看 **粗**');
	await expect(editor(page).locator('strong', { hasText: /^粗$/u })).toBeVisible();
	await page.keyboard.press('Backspace');
	await page.keyboard.type('！');
	const line = editor(page).locator('p', { hasText: '看' });
	await expect(line).toHaveText('看 **粗**！');
	await expect(line.locator('strong')).toHaveCount(0);
	await page.keyboard.press('Enter');
	await page.keyboard.type('# ');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('号');
	await expect(editor(page).locator('p', { hasText: /^# 号$/u })).toHaveCount(1);
	await page.keyboard.press('Enter');
	await page.keyboard.type('- ');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('减');
	await expect(editor(page).locator('p', { hasText: /^- 减$/u })).toHaveCount(1);
});

test('brackets and quotes pair, Chinese ones too; the closer typed steps over; ⌫ in an empty pair takes both', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('见(图1) 和 ');
	await page.keyboard.insertText('「');
	await page.keyboard.insertText('引');
	await page.keyboard.insertText('」');
	await page.keyboard.insertText('（');
	await page.keyboard.insertText('注');
	await page.keyboard.insertText('）');
	await page.keyboard.type(' 他说 "好" 和 [');
	const line = editor(page).locator('p', { hasText: '见(图1)' });
	await expect(line).toHaveText('见(图1) 和 「引」（注） 他说 “好” 和 []');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('完');
	await expect(line).toHaveText('见(图1) 和 「引」（注） 他说 “好” 和 完');
	await page.keyboard.type(" don't");
	await expect(line).toHaveText("见(图1) 和 「引」（注） 他说 “好” 和 完 don't");
});

test('a pair the caret is in is shown as a capsule with ⇥; Tab jumps out of it; selected words typed over are wrapped', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('算 (B3LYP');
	await expect(editor(page).locator('.pm-pair-capsule')).toHaveText('(B3LYP)');
	await expect(editor(page).locator('.pm-tab-out-badge')).toBeVisible();
	await editor(page).locator('p', { hasText: '算 (B3LYP)' }).screenshot({ path: test.info().outputPath('pair-capsule.png') });
	await page.keyboard.press('Tab');
	await expect(editor(page).locator('.pm-pair-capsule')).toHaveCount(0);
	await page.keyboard.type(' 泛函');
	await expect(editor(page).locator('p', { hasText: '算 (B3LYP)' })).toHaveText('算 (B3LYP) 泛函');
	for (let step = 0; step < 2; step += 1) await page.keyboard.press('Shift+ArrowLeft');
	await page.keyboard.type('"');
	await expect(editor(page).locator('p', { hasText: '算 (B3LYP)' })).toHaveText('算 (B3LYP) “泛函”');
	expect(await written(page)).toBe('算 (B3LYP) “泛函”');
});

test('nothing is paired while an input method writes; what it writes in a pair stays in it', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'an input method is played through Chromium’s own (CDP)');
	await newLine(page);
	const cdp = await page.context().newCDPSession(page);
	await page.keyboard.type('甲');
	await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 });
	await cdp.send('Input.insertText', { text: '（' });
	const line = editor(page).locator('p', { hasText: '甲' });
	await expect(line).toHaveText('甲（');
	await page.keyboard.type(' (');
	await cdp.send('Input.imeSetComposition', { text: 'n', selectionStart: 1, selectionEnd: 1 });
	await cdp.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 });
	await cdp.send('Input.insertText', { text: '你好' });
	await expect(line).toHaveText('甲（ (你好)');
	await expect(editor(page).locator('.pm-pair-capsule')).toHaveText('(你好)');
	await page.keyboard.press('Tab');
	await page.keyboard.type('!');
	await expect(line).toHaveText('甲（ (你好)!');
});

test('links, to-dos and `[[` still come of what is typed with the brackets paired', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('有 [链](https://example.com) 。');
	await expect(editor(page).locator('a[href="https://example.com"]')).toHaveText('链');
	await page.keyboard.press('Enter');
	await page.keyboard.type('[] 要做');
	await expect(editor(page).locator('li', { hasText: '要做' }).getByRole('img')).toBeVisible();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');
	await page.keyboard.type('参见 [[');
	await expect(page.locator('#quick-find-dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(editor(page).locator('p', { hasText: '参见' })).toHaveText('参见 [[');
});

test('a pipe row and ↩: a table, the caret in its first empty cell; ⌫ right after gives the row back', async ({ page }) => {
	await newLine(page);
	const tableBlocks = () => editor(page).locator('.milkdown-table-block table.children');
	const tables = await tableBlocks().count();
	await page.keyboard.type('| 交互路径 | 单帧构建 (P50) |');
	await page.keyboard.press('Enter');
	await expect(tableBlocks()).toHaveCount(tables + 1);
	await page.keyboard.press('Backspace');
	await expect(tableBlocks()).toHaveCount(tables);
	await expect(editor(page).locator('p', { hasText: '交互路径' })).toHaveText('| 交互路径 | 单帧构建 (P50) |');
	await page.keyboard.press('Enter');
	await expect(tableBlocks()).toHaveCount(tables + 1);
	const table = tableBlocks().last();
	await expect(table.locator('th')).toHaveText(['交互路径', '单帧构建 (P50)']);
	await page.keyboard.type('12 ms');
	expect(await caretBlock(page)).toBe('12 ms');
	await editor(page).locator('.milkdown-table-block').last().screenshot({ path: test.info().outputPath('pipe-table.png') });
	expect(await written(page)).toMatch(/^\| 交互路径 +\| 单帧构建 \(P50\) +\|\n\| -+ +\| -+ +\|\n\| 12 ms +\| +\|$/u);
});

test('@ offers today, tomorrow, yesterday by pinyin or English; the date goes in as words', async ({ page }) => {
	await newLine(page);
	await page.keyboard.type('截止 ');
	await page.keyboard.type('@');
	await page.locator('#quick-find-input').fill('mt');
	const tomorrow = new Date();
	tomorrow.setDate(tomorrow.getDate() + 1);
	const day = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
	await expect(page.locator('#quick-find-dialog .quick-find-item').first()).toContainText('明天');
	await page.keyboard.press('Enter');
	await page.keyboard.type(' 交');
	expect(await written(page)).toBe(`截止 ${day} 交`);
});

test('设置 › 编辑: a space between Chinese and Latin as typed, once asked; pairs turned off', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	await page.locator('#settings-dialog nav [data-section="editing"]').click();
	await page.locator('#editing-auto-space [role="switch"]').click();
	await page.locator('#editing-pairs [role="switch"]').click();
	await page.keyboard.press('Escape');
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.insertText('用');
	await page.keyboard.type('B3LYP');
	await page.keyboard.insertText('算');
	await page.keyboard.type('(');
	expect(await written(page)).toBe('用 B3LYP 算(');
});
