import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openStudio, editFixture, removeArticle, resetFixture, savedMarkdown, saveStatus, writeArticle } from './studio.ts';

// Reading and layout as in Notion: an outline at the edge, a page menu, when it was edited. The window as ArcMD's: a gray
// chrome, the page a card on it, the address above it, the left column folded and slid out, 今天, AI 问答, 专注模式.

test.beforeEach(() => resetFixture());

test('the outline lists the headings and takes the editor to one', async ({ page }) => {
	appendToFixture(`\n## 第一节\n\n${'段落。\n\n'.repeat(30)}## 第二节\n\n${'更多段落。\n\n'.repeat(30)}### 小节\n\n结尾。\n`);
	await openStudio(page);
	const outline = page.locator('#editor-outline');
	await expect(outline.locator('.outline-marks i')).toHaveCount(3);
	await outline.locator('.outline-marks').hover();
	await expect(outline.locator('ol a')).toHaveText(['第一节', '第二节', '小节']);
	await expect(outline.locator('ol li').nth(2)).toHaveClass(/child/);
	await outline.locator('ol a', { hasText: '第二节' }).click();
	await expect(editor(page).locator('h2', { hasText: '第二节' })).toBeInViewport();
	await expect(outline.locator('ol a[aria-current]')).toHaveText('第二节');

	// Words typed in a paragraph: the outline is as it was, not drawn again (its entries the same elements).
	await outline.locator('ol li').first().evaluate((item) => ((item as HTMLElement & { kept?: boolean }).kept = true));
	await editor(page).locator('p', { hasText: /^结尾。$/u }).click();
	await page.keyboard.type('又');
	await page.waitForTimeout(600);
	expect(await outline.locator('ol li').first().evaluate((item) => Boolean((item as HTMLElement & { kept?: boolean }).kept))).toBe(true);

	// A heading typed in is in the outline a moment later.
	await editor(page).locator('p', { hasText: /^结尾。又$/u }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('## 新的一节');
	await expect(outline.locator('.outline-marks i')).toHaveCount(4);
});

test('the page menu makes the page full width, on the blog too, and says when it was edited', async ({ page }) => {
	await openStudio(page);
	await expect(page.locator('#edited-at')).toHaveText(/^编辑于/u);
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '全宽' }).click();
	await expect(page.locator('.editor-panel')).toHaveClass(/is-wide/);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toMatch(/^wide: true$/mu);
	await expect(page.locator('#edited-at')).toHaveText('编辑于刚刚');

	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '全宽 ✓' }).click();
	await expect(page.locator('.editor-panel')).not.toHaveClass(/is-wide/);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).not.toMatch(/^wide:/mu);
});

test.describe('the right panel, never opened before', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('starts closed, as Notion’s page is the page alone; opened, it stays open', async ({ page }) => {
		await openStudio(page);
		await expect(page.locator('.studio-shell')).toHaveClass(/panel-collapsed/);
		await page.locator('#toggle-side-panel').click();
		await expect(page.locator('.studio-shell')).not.toHaveClass(/panel-collapsed/);
		await page.reload();
		await expect(page.locator('#crepe-editor .milkdown .ProseMirror')).toBeVisible();
		await expect(page.locator('.studio-shell')).not.toHaveClass(/panel-collapsed/);
	});

	test('one kept open before (an older layout) starts closed once', async ({ page }) => {
		await page.addInitScript(() => {
			if (!sessionStorage.getItem('seeded')) {
				localStorage.setItem('studio.side-panel', JSON.stringify({ open: true, tab: 'files', width: 400 }));
				sessionStorage.setItem('seeded', '1');
			}
		});
		await openStudio(page);
		await expect(page.locator('.studio-shell')).toHaveClass(/panel-collapsed/);
		expect(JSON.parse((await page.evaluate(() => localStorage.getItem('studio.side-panel'))) ?? '{}')).toMatchObject({ width: 400 });
	});
});

test.describe('the window, as ArcMD’s', () => {
	const shell = (page: Page) => page.locator('.studio-shell');
	const sidebar = (page: Page) => page.locator('.article-sidebar');

	test('the page is a card on the gray chrome; the address says where the page is and whether it is saved', async ({ page }) => {
		writeArticle('layout-parent', `---\ntitle: 上一层\n---\n\n正文。\n`);
		editFixtureParent('layout-parent');
		try {
			await openStudio(page);
			const card = page.locator('.studio-card');
			await expect(card).toBeVisible();
			const look = await card.evaluate((element) => {
				const style = getComputedStyle(element);
				return { radius: style.borderTopLeftRadius, card: style.backgroundColor, chrome: getComputedStyle(document.body).backgroundColor };
			});
			expect(look.radius).toBe('10px');
			expect(look.card).not.toBe(look.chrome);
			// The bar and the right column's tabs on the chrome, level; the card under the bar.
			const bar = (await page.locator('.studio-bar').boundingBox())!;
			expect(bar.height).toBe(46);
			expect(Math.abs((await page.locator('.side-tabs').boundingBox())!.y - bar.y)).toBeLessThan(1);
			expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);

			// The address: the page above, then the title; a click on it opens ⌘K.
			const address = page.locator('.address-field');
			await expect(address.locator('.page-path-link')).toHaveText(['上一层']);
			await expect(address.locator('#breadcrumb-title')).toHaveText('Studio 测试夹具');
			await expect(address.locator('.address-state')).toHaveCount(0);
			await editor(page).locator('p').first().click();
			await page.keyboard.type('改');
			await expect(address.locator('.address-state')).toHaveText('已修改');
			await page.keyboard.press('ControlOrMeta+s');
			await expect(saveStatus(page)).toHaveText('已保存');
			await expect(address.locator('.address-state')).toHaveCount(0);
			await address.locator('.address-open').click();
			await expect(page.locator('#quick-find-input')).toBeVisible();
			await page.keyboard.press('Escape');
			// How many words: in the bar.
			await expect(page.locator('#word-count')).toHaveText(/^[\d,]+ 字$/u);
		} finally {
			removeArticle('layout-parent');
		}
	});

	test('⌘\\ folds the left column; at the window’s edge it slides out over the card, and goes', async ({ page }) => {
		await openStudio(page);
		await page.keyboard.press('ControlOrMeta+Backslash');
		await expect(shell(page)).toHaveClass(/sidebar-collapsed/u);
		await expect(sidebar(page)).toBeHidden();
		await expect(page.locator('#show-sidebar')).toBeVisible();
		expect((await page.locator('.studio-card').boundingBox())!.x).toBeLessThan(12);
		// Kept after a reload.
		await page.reload();
		await expect(editor(page)).toBeVisible();
		await expect(shell(page)).toHaveClass(/sidebar-collapsed/u);

		await page.mouse.move(600, 300);
		await page.mouse.move(2, 300);
		await expect(shell(page)).toHaveClass(/sidebar-peek/u);
		await expect(page.locator('#article-list')).toBeVisible();
		await page.mouse.move(800, 300);
		await expect(shell(page)).not.toHaveClass(/sidebar-peek/u);
		await expect(sidebar(page)).toBeHidden();

		await page.locator('#show-sidebar').click();
		await expect(shell(page)).not.toHaveClass(/sidebar-collapsed/u);
		await expect(page.locator('#article-list')).toBeVisible();
	});

	test('a narrow window folds the left column by itself; it comes back once the window is wide again', async ({ page }) => {
		await openStudio(page);
		await page.setViewportSize({ width: 860, height: 760 });
		await expect(shell(page)).toHaveClass(/sidebar-collapsed/u);
		// Not back at once (it would leave the page narrower than it was): only past 1140px.
		await page.setViewportSize({ width: 1000, height: 760 });
		await expect(shell(page)).toHaveClass(/sidebar-collapsed/u);
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(shell(page)).not.toHaveClass(/sidebar-collapsed/u);
	});

	test('the 「AI 问答」 tile lists the conversations in the left column; ← or Esc back to the pages', async ({ page }) => {
		await openStudio(page);
		const tile = page.getByRole('tab', { name: 'AI 问答' });
		await tile.click();
		await expect(tile).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('#chat-list')).toBeVisible();
		await expect(page.locator('#article-list')).toBeHidden();
		await expect(page.locator('#chat-view')).toBeVisible();
		await expect(page.locator('.address-field')).toContainText('AI 问答');
		await page.locator('#sidebar-pages').click();
		await expect(page.locator('#article-list')).toBeVisible();
		await expect(page.locator('#chat-view')).toBeHidden();
		await expect(editor(page)).toBeVisible();

		await tile.click();
		await page.locator('#search-chats').focus();
		await page.keyboard.press('Escape');
		await expect(page.locator('#article-list')).toBeVisible();
		await expect(tile).toHaveAttribute('aria-selected', 'false');
	});

	test('the 「今天」 tile shows 今天 in the card, there again once reloaded; a page opens from the tree', async ({ page }) => {
		await openStudio(page);
		await page.locator('#sidebar-today').click();
		await expect(page.locator('#sidebar-today')).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('#today-view')).toBeVisible();
		await expect(page.locator('.editor-panel')).toBeHidden();
		await expect(page.locator('.address-field')).toContainText('今天');
		expect(new URL(page.url()).searchParams.has('today')).toBe(true);
		await page.reload();
		await expect(page.locator('#today-view')).toBeVisible();
		await page.locator('#article-list').getByText('Studio 测试夹具').first().click();
		await expect(page.locator('#today-view')).toBeHidden();
		await expect(editor(page)).toBeVisible();
		expect(new URL(page.url()).searchParams.has('today')).toBe(false);
	});

	test('⇧⌘J shows the right column and hides it, its tabs over its card', async ({ page }) => {
		await openStudio(page);
		await expect(shell(page)).not.toHaveClass(/panel-collapsed/u);
		await expect(page.locator('#side-files')).toBeVisible();
		await page.keyboard.press('ControlOrMeta+Shift+KeyJ');
		await expect(shell(page)).toHaveClass(/panel-collapsed/u);
		await page.keyboard.press('ControlOrMeta+Shift+KeyJ');
		await expect(shell(page)).not.toHaveClass(/panel-collapsed/u);
		const radius = await page.locator('#side-files').evaluate((element) => getComputedStyle(element).borderTopLeftRadius);
		expect(radius).toBe('10px');
	});

	test('专注模式 leaves the card alone, 8px in from the window; Esc brings the rest back', async ({ page }) => {
		await openStudio(page);
		await editor(page).locator('p').first().click();
		await page.keyboard.press('ControlOrMeta+Alt+KeyF');
		await expect(shell(page)).toHaveClass(/is-focus/u);
		await expect(sidebar(page)).toBeHidden();
		await expect(page.locator('#side-panel')).toBeHidden();
		await expect(page.locator('.studio-status')).toBeHidden();
		await expect(page.locator('.address-field')).toHaveCount(0);
		// Once the columns have gone (240ms).
		const size = page.viewportSize()!;
		const margins = async () => {
			const box = (await page.locator('.studio-card').boundingBox())!;
			return [box.x, size.width - box.x - box.width, size.height - box.y - box.height].map(Math.round);
		};
		await expect.poll(margins).toEqual([8, 8, 8]);
		await page.keyboard.press('Escape');
		await expect(shell(page)).not.toHaveClass(/is-focus/u);
		await expect(sidebar(page)).toBeVisible();
		await expect(page.locator('.address-field')).toBeVisible();
	});

	test('a page of the tree pointed at for a moment: a card of it beside the row; gone once the pointer leaves', async ({ page }) => {
		writeArticle('layout-peek', `---\ntitle: 悬停的页面\ndescription: 一句简介。\n---\n\n正文。\n`);
		try {
			await openStudio(page);
			await page.locator('#article-list .page-item[data-slug="layout-peek"] .page-row').hover();
			const peek = page.locator('.tree-peek');
			await expect(peek).toBeVisible();
			await expect(peek).toContainText('悬停的页面');
			await expect(peek).toContainText('一句简介。');
			expect((await peek.boundingBox())!.x).toBeGreaterThan((await sidebar(page).boundingBox())!.x + 200);
			await page.mouse.move(700, 400);
			await expect(peek).toHaveCount(0);
		} finally {
			removeArticle('layout-peek');
		}
	});

	test('dark: the chrome darker than the card', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
		await openStudio(page);
		const [chrome, card] = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('.studio-card')!).backgroundColor]);
		expect(chrome).toBe('rgb(19, 19, 21)');
		expect(card).toBe('rgb(28, 28, 30)');
	});
});

/** The fixture put under `parent` (its path in the address). */
function editFixtureParent(parent: string): void {
	editFixture((markdown) => markdown.replace(/^---\n/u, `---\nparent: ${parent}\n`));
}
