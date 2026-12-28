import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Callouts as Obsidian writes them too (callout-block.ts, @blog/markdown/callouts/): its kinds and their aliases, a title
// on the marker's line typed in place, `+` / `-` for one that folds; folded on this screen kept in this browser only.

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** Something typed at the end of the article, so that it is saved: the callouts are written as the editor has them. */
async function touchEnd(page: Page): Promise<void> {
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('改');
}

const OBSIDIAN = [
	'> [!TIP]',
	'> GitHub 的写法，不动。',
	'',
	'> [!faq]- 为什么不收敛？',
	'> 先看初猜结构。',
	'',
	'> [!Example]+ 例子 *带斜体*',
	'> 例子的内容。',
	'',
	'> [!hint] 小写的别名',
	'> 提示的内容。',
	'',
	'> [!bug]',
	'>',
	'> 标记后空一行。',
	'',
].join('\n');

test('Obsidian’s callouts: kinds and aliases with their icon and colour, a title, folded as `-` says; written back exactly', async ({ page }) => {
	appendToFixture(`\n${OBSIDIAN}`);
	await openRetainNote(page);
	const callouts = editor(page).locator('aside.callout');
	await expect(callouts).toHaveCount(5);
	await expect(callouts.nth(0)).toHaveClass(/callout-tip/);
	await expect(callouts.nth(0).locator('.callout-head')).toBeHidden();
	const faq = callouts.nth(1);
	await expect(faq).toHaveClass(/callout-question/);
	await expect(faq.locator('.callout-icon')).toHaveText('❓');
	await expect(faq.locator('.callout-title')).toHaveValue('为什么不收敛？');
	await expect(faq).toHaveClass(/is-folded/);
	await expect(faq.locator('.callout-body')).toBeHidden();
	await expect(callouts.nth(2)).toHaveClass(/callout-example/);
	await expect(callouts.nth(2).locator('.callout-body')).toBeVisible();
	await expect(callouts.nth(3)).toHaveClass(/callout-tip/);
	await expect(callouts.nth(3).locator('.callout-title')).toHaveValue('小写的别名');
	await expect(callouts.nth(4)).toHaveClass(/callout-bug/);
	// Each kind its own colour: a question's wash is not a tip's.
	const wash = (index: number) => callouts.nth(index).evaluate((box) => getComputedStyle(box).backgroundColor);
	expect(await wash(1)).not.toBe(await wash(0));

	// Unfolded on this screen: nothing in the file changes.
	await faq.locator('.callout-fold').click();
	await expect(faq.locator('.callout-body')).toBeVisible();
	await touchEnd(page);
	expect(await save(page)).toContain(OBSIDIAN);
});

test('the title is typed in place; the icon’s menu changes the kind, adds a title, and says whether it folds', async ({ page }) => {
	appendToFixture('\n> [!NOTE]\n> 说明的内容。\n\n> [!faq] 旧标题\n> 问题的内容。\n');
	await openRetainNote(page);
	const note = editor(page).locator('aside.callout').first();
	const faq = editor(page).locator('aside.callout').nth(1);

	await faq.locator('.callout-title').fill('新标题');
	await faq.locator('.callout-title').press('Enter');
	await page.keyboard.type('接着写');
	await expect(faq.locator('.callout-body p').first()).toHaveText('接着写问题的内容。');

	await note.locator('.callout-icon').click();
	const menu = page.locator('.callout-menu');
	await expect(menu).toBeVisible();
	await expect(menu.locator('.callout-menu-item[data-kind]')).toHaveCount(15);
	await menu.locator('.callout-menu-item[data-kind="warning"]').click();
	await expect(menu).toBeHidden();
	await expect(note).toHaveClass(/callout-warning/);
	await note.locator('.callout-icon').click();
	await menu.locator('.callout-menu-item[data-fold="-"]').click();
	await expect(note).toHaveClass(/is-folded/);
	await note.locator('.callout-icon').click();
	await menu.locator('.callout-menu-title').click();
	await expect(note.locator('.callout-title')).toBeFocused();
	await page.keyboard.type('加的标题');
	await page.keyboard.press('Enter');
	await expect(note).not.toHaveClass(/is-folded/);

	const saved = await save(page);
	expect(saved).toContain('> [!WARNING]- 加的标题\n> 说明的内容。\n');
	expect(saved).toContain('> [!faq] 新标题\n> 接着写问题的内容。\n');
});

test('folded or opened on this screen is kept in this browser, not in the article', async ({ page }) => {
	appendToFixture('\n> [!TIP]+ 会折起来\n> 折起来的内容。\n\n> [!NOTE]- 会打开\n> 打开的内容。\n');
	await openRetainNote(page);
	const tip = editor(page).locator('aside.callout').first();
	const note = editor(page).locator('aside.callout').nth(1);
	await tip.locator('.callout-fold').click();
	await note.locator('.callout-fold').click();
	await expect(tip).toHaveClass(/is-folded/);
	await expect(note).not.toHaveClass(/is-folded/);

	await page.reload();
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await expect(editor(page).locator('aside.callout').first()).toHaveClass(/is-folded/);
	await expect(editor(page).locator('aside.callout').nth(1)).not.toHaveClass(/is-folded/);
	expect(savedMarkdown()).toContain('> [!TIP]+ 会折起来\n> 折起来的内容。\n\n> [!NOTE]- 会打开\n> 打开的内容。\n');
});

test('a titled callout with nothing under its title shows the title only; a press below it, or ↩ in the title, writes in it', async ({ page }) => {
	appendToFixture('\n> [!danger] 危险\n\n> [!success] 成功\n> 下一行就是正文。\n');
	await openRetainNote(page);
	const danger = editor(page).locator('aside.callout').first();
	const success = editor(page).locator('aside.callout').nth(1);
	await expect(success.locator('.callout-title')).toHaveValue('成功');
	await expect(success.locator('.callout-body')).toHaveText('下一行就是正文。');
	await expect(danger).toHaveClass(/is-empty-body/);
	expect((await danger.locator('.callout-body').boundingBox())?.height ?? 0).toBeLessThan(2);
	// Only the title's line and the box round it.
	expect((await danger.boundingBox())!.height).toBeLessThan((await success.boundingBox())!.height - 10);

	await danger.evaluate((element) => element.scrollIntoView({ block: 'center' }));
	const box = (await danger.boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height - 4);
	await expect(danger).toHaveClass(/has-caret/);
	await page.keyboard.type('别碰。');
	await expect(danger.locator('.callout-body')).toHaveText('别碰。');
	await expect(danger).not.toHaveClass(/is-empty-body/);
	expect(await save(page)).toContain('> [!danger] 危险\n> 别碰。\n\n> [!success] 成功\n> 下一行就是正文。\n');
});

test('its own icon and colour: from the icon’s menu, the page’s emoji picker for the icon; one step to undo; a kind picked, that kind’s look again', async ({ page }) => {
	appendToFixture('\n> [!TIP]\n> 提示的内容。\n\n> [!NOTE] 有标题\n> <!-- callout: icon 🧪, color pink -->\n> 文件里写好的。\n');
	await openRetainNote(page);
	const tip = editor(page).locator('aside.callout').first();
	const note = editor(page).locator('aside.callout').nth(1);
	const menu = page.locator('.callout-menu');
	await expect(note.locator('.callout-icon')).toHaveText('🧪');
	await expect(note).toHaveAttribute('data-color', 'pink');
	await expect(note.locator('.callout-body')).toHaveText('文件里写好的。');

	// The colour, seen as it is tried: the menu stays.
	await tip.locator('.callout-icon').click();
	await menu.locator('.note-color-swatch[data-color="purple"]').click();
	await expect(tip).toHaveAttribute('data-color', 'purple');
	await expect(menu.locator('.note-color-swatch[data-color="purple"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(tip).toHaveCSS('background-color', 'rgb(243, 235, 249)');
	await menu.locator('[data-icon="pick"]').click();
	await expect(menu).toBeHidden();
	const picker = page.locator('.icon-picker');
	await picker.locator('input').first().fill('🚀');
	await page.keyboard.press('Enter');
	await expect(picker).toHaveCount(0);
	await expect(tip.locator('.callout-icon')).toHaveText('🚀');
	await touchEnd(page);
	expect(await save(page)).toContain('> [!TIP]\n> <!-- callout: icon 🚀, color purple -->\n> 提示的内容。\n\n> [!NOTE] 有标题\n> <!-- callout: icon 🧪, color pink -->\n> 文件里写好的。\n');

	// No icon: its words at the edge; what opens the menu in the corner, over the box.
	await tip.locator('.callout-icon').click();
	await menu.locator('[data-icon="none"]').click();
	await expect(tip).toHaveClass(/no-icon/);
	const box = (await tip.boundingBox())!;
	expect((await tip.locator('.callout-body p').boundingBox())!.x - box.x).toBeLessThan(20);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(tip.locator('.callout-icon')).toHaveText('🚀');
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(tip).toHaveClass(/no-icon/);
	await tip.hover();
	await tip.locator('.callout-icon').click();
	await expect(menu.locator('[data-icon="none"]')).toHaveCount(0);
	await menu.locator('.callout-menu-item[data-kind="warning"]').click();
	await expect(tip.locator('.callout-icon')).toHaveText('⚠️');
	await expect(tip).not.toHaveAttribute('data-color');
	expect(await save(page)).toContain('> [!WARNING]\n> 提示的内容。\n');
});

test('its own look goes with it copied; the block menu opens the icon’s menu for the keys', async ({ page }) => {
	const own = '> [!TIP] 标题\n> <!-- callout: icon 🧪, color blue -->\n> 样子要带走。\n';
	appendToFixture(`\n${own}`);
	await openRetainNote(page);
	const callouts = editor(page).locator('aside.callout');
	await callouts.first().locator('.callout-body p').click();
	// Nothing selected: the block the caret is in, whole.
	await page.keyboard.press('ControlOrMeta+c');
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(callouts).toHaveCount(2);
	for (const at of [0, 1]) {
		await expect(callouts.nth(at).locator('.callout-icon')).toHaveText('🧪');
		await expect(callouts.nth(at)).toHaveAttribute('data-color', 'blue');
	}
	expect((await save(page)).split(own.trimEnd()).length).toBe(3);

	await callouts.first().locator('.callout-body p').click();
	await page.keyboard.press('Shift+F10');
	await page.locator('.milkdown-block-menu [data-key="callout-look"]').click();
	const menu = page.locator('.callout-menu');
	await expect(menu.locator('[data-kind="note"]')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(menu.locator('[data-kind="tip"]')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu.locator('[data-kind="caution"]')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await expect(editor(page)).toBeFocused();
});
