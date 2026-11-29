import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, saveStatus, savedMarkdown, writeArticle } from './retainnote.ts';

test.beforeEach(() => resetFixture());

test('⌘K selects an async body result after it arrives and Enter opens it', async ({ page }) => {
	await openRetainNote(page);
	await page.keyboard.press('ControlOrMeta+k');
	const input = page.locator('#quick-find-input');
	await input.fill('结尾段落');
	const match = page.locator('.quick-find-item', { hasText: '结尾段落' });
	await expect(match).toHaveAttribute('data-selected', 'true', { timeout: 20_000 });
	await input.press('Enter');
	await expect(page.locator('#breadcrumb-title')).toHaveText('RetainNote 测试夹具');
});

test('duplicate article titles show their parent paths', async ({ page }) => {
	writeArticle('find-parent', '---\ntitle: 搜索父级\npubDate: 2026-10-01\ndraft: true\n---\n\n父级内容。\n');
	writeArticle('find-child', '---\ntitle: 重名页面\nparent: find-parent\npubDate: 2026-10-01\ndraft: true\n---\n\nUNIQUE_BODY_RESULT 查找目标。\n');
	writeArticle('find-duplicate', '---\ntitle: 重名页面\npubDate: 2026-10-01\ndraft: true\n---\n\n另一个页面。\n');
	try {
		await openRetainNote(page);
		await page.keyboard.press('ControlOrMeta+k');
		const input = page.locator('#quick-find-input');
		await input.fill('重名页面');
		const matches = page.locator('.quick-find-item', { has: page.locator('.quick-find-title', { hasText: '重名页面' }) });
		await expect(matches).toHaveCount(2);
		await expect(matches.nth(0).locator('.quick-find-where')).toHaveText(/搜索父级|find-duplicate/u);
		await expect(matches.nth(1).locator('.quick-find-where')).toHaveText(/搜索父级|find-duplicate/u);
		const paths = await matches.locator('.quick-find-where').allTextContents();
		expect(paths).toContain('搜索父级');
		expect(paths).toContain('find-duplicate');
	} finally {
		removeArticle('find-parent');
		removeArticle('find-child');
		removeArticle('find-duplicate');
	}
});

test('⌘F locates code and formula source without allowing replacement, and opens folded toggles', async ({ page }) => {
	appendToFixture('\n```text\nCODE_ONLY_FIND\n```\n\n普通文字 CODE_ONLY_FIND。\n\n$FORMULA_ONLY_FIND$\n\n<details><summary>折叠结果</summary>\n\nTOGGLE_ONLY_FIND\n\n</details>\n');
	await openRetainNote(page);
	await page.keyboard.press('ControlOrMeta+f');
	const bar = page.locator('.find-bar');
	const query = page.locator('#find-query');
	const replaceOne = bar.getByRole('button', { name: '替换这一处' });
	const replaceAll = bar.getByRole('button', { name: '替换这篇里的每一处' });
	const toggleArrow = editor(page).locator('.toggle-arrow');
	if (await toggleArrow.getAttribute('aria-expanded') === 'true') await toggleArrow.click();
	await expect(toggleArrow).toHaveAttribute('aria-expanded', 'false');

	await query.fill('CODE_ONLY_FIND');
	await expect(bar.locator('.find-count')).toHaveText('1/2');
	await expect(replaceOne).toBeDisabled();
	await expect(replaceAll).toBeEnabled();
	await page.locator('#find-replacement').fill('changed');
	await replaceAll.click();
	await expect(bar.locator('.find-count')).toHaveText('1/1');
	await expect(replaceOne).toBeDisabled();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	await expect.poll(savedMarkdown).toContain('```text\nCODE_ONLY_FIND\n```');
	await expect.poll(savedMarkdown).toContain('普通文字 changed。');

	await query.fill('FORMULA_ONLY_FIND');
	await expect(bar.locator('.find-count')).toHaveText('1/1');
	await expect(replaceOne).toBeDisabled();

	await query.fill('TOGGLE_ONLY_FIND');
	await expect(bar.locator('.find-count')).toHaveText('1/1');
	await expect(editor(page).locator('.toggle-block.is-folded')).toHaveCount(0);
	await expect(toggleArrow).toHaveAttribute('aria-expanded', 'true');
});
