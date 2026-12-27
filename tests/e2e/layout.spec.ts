import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Reading and layout as in Notion: an outline at the edge, a page menu, when it was edited.

test.beforeEach(() => resetFixture());

test('the outline lists the headings and takes the editor to one', async ({ page }) => {
	appendToFixture(`\n## 第一节\n\n${'段落。\n\n'.repeat(30)}## 第二节\n\n${'更多段落。\n\n'.repeat(30)}### 小节\n\n结尾。\n`);
	await openRetainNote(page);
	const outline = page.locator('#editor-outline');
	await expect(outline.locator('.outline-marks i')).toHaveCount(3);
	await outline.locator('.outline-marks').hover();
	await expect(outline.locator('a.outline-item')).toHaveText(['第一节', '第二节', '小节']);
	await expect(outline.locator('a.outline-item').nth(2)).toHaveClass(/child/);
	await outline.locator('a.outline-item', { hasText: '第二节' }).click();
	await expect(editor(page).locator('h2', { hasText: '第二节' })).toBeInViewport();
	await expect(outline.locator('a.outline-item[aria-current]')).toHaveText('第二节');

	// Words typed in a paragraph: the outline is as it was, not drawn again (its entries the same elements).
	await outline.locator('a.outline-item').first().evaluate((item) => ((item as HTMLElement & { kept?: boolean }).kept = true));
	await editor(page).locator('p', { hasText: /^结尾。$/u }).click();
	await page.keyboard.type('又');
	await page.waitForTimeout(600);
	expect(await outline.locator('a.outline-item').first().evaluate((item) => Boolean((item as HTMLElement & { kept?: boolean }).kept))).toBe(true);

	// A heading typed in is in the outline a moment later.
	await editor(page).locator('p', { hasText: /^结尾。又$/u }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('## 新的一节');
	await expect(outline.locator('.outline-marks i')).toHaveCount(4);
});

test('the outline lists headings inside toggles and columns, and opens a folded toggle before navigating', async ({ page }) => {
	appendToFixture(`
<details>
<summary>推导过程</summary>

### 折叠内标题

折叠块正文。

</details>

<div class="columns">
<div>

## 左栏标题

左栏正文。

</div>
<div>

### 右栏标题

右栏正文。

</div>
</div>
`);
	await openRetainNote(page);
	const outline = page.locator('#editor-outline');
	await outline.locator('.outline-marks').hover();
	await expect(outline.locator('a.outline-item')).toHaveText(['折叠内标题', '左栏标题', '右栏标题']);
	await expect(outline.locator('a.outline-item').first()).toHaveAttribute('draggable', 'false');

	const toggle = editor(page).locator('.toggle-block').first();
	await toggle.locator('.toggle-arrow').click();
	await expect(toggle).toHaveClass(/is-folded/u);
	await outline.locator('a.outline-item', { hasText: '折叠内标题' }).evaluate((item) => (item as HTMLElement).click());
	await expect(toggle).not.toHaveClass(/is-folded/u);
	await expect(editor(page).locator('h3', { hasText: '折叠内标题' })).toBeInViewport();

	await outline.locator('a.outline-item', { hasText: '右栏标题' }).evaluate((item) => (item as HTMLElement).click());
	await expect(editor(page).locator('h3', { hasText: '右栏标题' })).toBeInViewport();
});

test('a long outline keeps its visible heading marks within a bounded rail', async ({ page }) => {
	appendToFixture(`\n${Array.from({ length: 100 }, (_, index) => `## 第 ${index + 1} 节\n\n正文。`).join('\n\n')}\n`);
	await openRetainNote(page);
	const rail = page.locator('#editor-outline .outline-marks');
	await expect(rail.locator('i')).toHaveCount(100);
	const dimensions = await rail.evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight, max: window.innerHeight * 0.68 }));
	expect(dimensions.client).toBeLessThanOrEqual(520);
	expect(dimensions.client).toBeLessThanOrEqual(dimensions.max);
	expect(dimensions.scroll).toBeGreaterThan(dimensions.client);
});

test('the page menu makes the page full width, on the blog too, and says when it was edited', async ({ page }) => {
	await openRetainNote(page);
	await expect(page.locator('#edited-at')).toHaveText(/^编辑于/u);
	await page.locator('#page-menu').click();
	const wide = page.getByRole('menuitemcheckbox', { name: '全宽' });
	await expect(wide).toHaveAttribute('aria-checked', 'false');
	await wide.click();
	await expect(page.locator('.editor-panel')).toHaveClass(/is-wide/);
	// A switch: the menu stays, turned on in it.
	await expect(wide).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toMatch(/^wide: true$/mu);
	await expect(page.locator('#edited-at')).toHaveText('编辑于刚刚');

	await page.locator('#page-menu').click();
	await expect(wide).toHaveAttribute('aria-checked', 'true');
	await wide.click();
	await expect(page.locator('.editor-panel')).not.toHaveClass(/is-wide/);
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).not.toMatch(/^wide:/mu);
});

test.describe('the right panel, never opened before', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('starts closed, as Notion’s page is the page alone; opened, it stays open', async ({ page }) => {
		await openRetainNote(page);
		await expect(page.locator('.retainnote-shell')).toHaveClass(/panel-collapsed/);
		await page.locator('#toggle-side-panel').click();
		await expect(page.locator('.retainnote-shell')).not.toHaveClass(/panel-collapsed/);
		await page.reload();
		await expect(page.locator('#crepe-editor .milkdown .ProseMirror')).toBeVisible();
		await expect(page.locator('.retainnote-shell')).not.toHaveClass(/panel-collapsed/);
	});

	test('one kept open before (an older layout) starts closed once', async ({ page }) => {
		await page.addInitScript(() => {
			if (!sessionStorage.getItem('seeded')) {
				localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: true, tab: 'files', width: 400 }));
				sessionStorage.setItem('seeded', '1');
			}
		});
		await openRetainNote(page);
		await expect(page.locator('.retainnote-shell')).toHaveClass(/panel-collapsed/);
		expect(JSON.parse((await page.evaluate(() => localStorage.getItem('retainnote.side-panel'))) ?? '{}')).toMatchObject({ width: 400 });
	});
});

test('the right column’s tabs: the one shown has its name beside its icon, the others their icons; a narrow column cuts the name, not the buttons', async ({ page }) => {
	await openRetainNote(page);
	const tabs = page.locator('.side-tabs [role="tab"]');
	const words = () => tabs.evaluateAll((all) => all.filter((tab) => tab.textContent?.trim()).map((tab) => tab.textContent));
	expect(await words()).toEqual(['文件']);
	await page.locator('#side-tab-terminal').click();
	await expect.poll(words).toEqual(['终端']);
	await page.locator('#side-tab-terminal').press('ArrowRight');
	await expect(page.locator('#side-tab-drive')).toBeFocused();
	await expect.poll(words).toEqual(['资料库']);
	await page.locator('.side-tabs').evaluate((bar) => (bar.style.width = '230px'));
	expect(await page.locator('.side-tabs').evaluate((bar) => bar.scrollWidth <= bar.clientWidth)).toBe(true);
	await expect(page.locator('#close-side-panel')).toHaveJSProperty('offsetWidth', 28);
});

test('the bar as Notion’s: 共享 is a word where there is room, its icon where there is none; a page starred has a gold ★', async ({ page }) => {
	await openRetainNote(page);
	const share = page.locator('#share-page');
	const star = page.locator('#page-favorite');
	await expect(share.locator('svg')).toBeHidden();
	await expect(share).toHaveText('共享');
	const rest = await star.evaluate((node) => getComputedStyle(node).color);
	await star.click();
	await page.mouse.move(600, 500);
	const gold = await page.evaluate(() => {
		const probe = document.body.appendChild(document.createElement('i'));
		probe.style.color = 'var(--warning)';
		const { color } = getComputedStyle(probe);
		probe.remove();
		return color;
	});
	expect(gold).not.toBe(rest);
	await expect(star).toHaveCSS('color', gold);
	await star.click();
	await page.setViewportSize({ width: 600, height: 800 });
	await expect(share.locator('svg')).toBeVisible();
	await expect(share.locator('span')).toBeHidden();
	await expect(share).toHaveAccessibleName('共享页面');
});
