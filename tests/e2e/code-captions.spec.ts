import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// The words under a code block or a diagram (code-captions.ts): `caption="…"` on the fence's line.

test.beforeEach(() => resetFixture());

const field = (page: Page) => editor(page).locator('.code-caption-field');

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

test('写图注 puts a line under the block; typed, undone in one step, emptied, it is as it was', async ({ page }) => {
	appendToFixture('\n```\n图注的代码\n```\n\n后面一段。\n');
	await openRetainNote(page);
	const block = editor(page).locator('.milkdown-code-block', { hasText: '图注的代码' });
	await expect(field(page)).toHaveCount(0);
	const write = async () => {
		await block.locator('.cm-line').first().click({ button: 'right' });
		await page.locator('.milkdown-block-menu [data-key="code-caption"]').click();
		await expect(field(page)).toBeFocused();
	};
	// Left empty, it goes.
	await write();
	await page.keyboard.press('Escape');
	await expect(field(page)).toHaveCount(0);

	await write();
	await page.keyboard.type('收敛 "曲线"');
	await page.keyboard.press('Enter');
	await expect(editor(page)).toBeFocused();
	await expect(field(page)).toHaveValue('收敛 "曲线"');
	expect(await save(page)).toContain("```text caption='收敛 \"曲线\"'\n图注的代码\n```\n");
	await page.keyboard.press('ControlOrMeta+z');
	await expect(field(page)).toHaveCount(0);
	expect(await save(page)).toContain('\n```\n图注的代码\n```\n');
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(field(page)).toHaveValue('收敛 "曲线"');

	await field(page).fill('');
	await field(page).press('Enter');
	await expect(field(page)).toHaveCount(0);
	expect(await save(page)).toContain('\n```text\n图注的代码\n```\n');
});

test('a diagram’s caption is read from its fence, changed in place, and folded away with it', async ({ page }) => {
	appendToFixture('\n## 图注一节\n\n```mermaid view=both caption="旧图注"\nflowchart LR\n  A --> B\n```\n\n```smiles caption="不算"\nCCO\n```\n\n后面一段。\n');
	await openRetainNote(page);
	await expect(field(page)).toHaveCount(1);
	await expect(field(page)).toHaveValue('旧图注');
	await field(page).fill('新图注');
	expect(await save(page)).toContain('```mermaid view=both caption="新图注"\n');
	await field(page).press('ArrowUp');
	await expect(editor(page)).toBeFocused();
	await editor(page).locator('h2', { hasText: '图注一节' }).click({ button: 'right' });
	await page.locator('.milkdown-block-menu [data-key="fold"]').click();
	await expect(field(page)).toBeHidden();
});
