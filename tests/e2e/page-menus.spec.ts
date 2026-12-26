import { expect, test, type Page } from '@playwright/test';

import { editor, openRetainNote, removeArticle, resetFixture, saveStatus, sectionMenu, slug, writeArticle } from './retainnote.ts';

// One menu for a page wherever it is asked for (pages/page-menu.ts): its row in the tree, in 常用, its tab, its name in
// the bar's path; the menus of the left column's headings; the names of the buttons that are only icons (shell/Tips.tsx).

const child = 'menus-child';
const menu = (page: Page) => page.locator('.context-menu');
const labels = async (page: Page) => (await menu(page).locator('[role="menuitem"]').allTextContents()).map((text) => text.replace(/(F2|⌫|⌥.*|⌘.*|Ctrl.*)$/u, ''));
const shot = async (page: Page, name: string) => {
	if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, animations: 'disabled' });
};

test.beforeEach(() => {
	resetFixture();
	writeArticle(child, `---\ntitle: 子页\npubDate: 2026-10-01\ndraft: true\nparent: ${slug}\n---\n\n子页的正文。\n`);
});
test.afterEach(() => removeArticle(child));

async function starred(page: Page): Promise<void> {
	await page.addInitScript((slugs) => localStorage.setItem('retainnote.favorites', JSON.stringify(slugs)), [slug, child]);
	await openRetainNote(page);
}

test('the same names in the same order in the tree, 常用, the path and the tabs', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await starred(page);
	const own = ['移出常用', '复制链接', '复制一份', '重命名', '移到…', '移到回收站'];
	const opening = ['在新标签页打开', '在旁边打开'];

	await page.locator(`#article-list [data-slug="${slug}"] .page-row`).click({ button: 'right' });
	const tree = await labels(page);
	expect(tree.slice(0, 6)).toEqual(own);
	expect(tree.slice(-2)).toEqual(opening);
	await shot(page, 'menu-tree');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);

	await page.locator(`#favorites [data-slug="${child}"]`).click({ button: 'right' });
	expect(await labels(page)).toEqual([...own, ...opening]);
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);

	// The page open's name in the path.
	await page.locator('.page-path-current').click({ button: 'right' });
	const path = await labels(page);
	expect(path.filter((label) => own.includes(label))).toEqual(own.filter((label) => path.includes(label)));
	expect(path).toContain('复制链接');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);

	await page.locator('.strip-page').first().click({ button: 'right' });
	const tab = await labels(page);
	// 在旁边打开: not for the one open.
	expect(tab.slice(0, 3)).toEqual(['固定标签页', '移出常用', '复制链接']);
	await shot(page, 'menu-tab');
	await page.keyboard.press('Escape');
});

test('复制链接 copies the page’s address, which opens it', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await starred(page);
	await page.locator(`#favorites [data-slug="${child}"]`).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '复制链接' }).click();
	await expect(page.locator('.retainnote-toast')).toContainText('已复制链接');
	const link = await page.evaluate(() => navigator.clipboard.readText());
	expect(new URL(link).origin).toBe(new URL(page.url()).origin);
	// Pasted in a page: a link to it by its title, not an address.
	await editor(page).getByText('结尾段落').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(editor(page).locator(`a[href="/blog/${child}/"]`)).toHaveText('子页');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	await page.goto(link);
	await expect(page.locator('#breadcrumb-title')).toHaveText('子页');
});

test('常用: F2 names a page where it is, Esc leaves it; ⇧F10 has its menu, and gives the keys back', async ({ page }) => {
	await starred(page);
	const row = page.locator(`#favorites [data-slug="${child}"] .favorite-row`);
	await row.focus();
	await page.keyboard.press('F2');
	const field = page.locator('.favorite-rename');
	await expect(field).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(field).toHaveCount(0);
	await expect(row).toHaveText('子页');

	await row.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名' }).click();
	await expect(field).toBeFocused();
	await field.fill('改过的名字');
	await shot(page, 'favorite-rename');
	await page.keyboard.press('Enter');
	await expect(row).toHaveText('改过的名字');
	await expect(page.locator(`#article-list [data-slug="${child}"] .page-title`)).toHaveText('改过的名字');

	await row.focus();
	await page.keyboard.press('Shift+F10');
	await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await expect(row).toBeFocused();
});

test('a heading’s ⋯ (and its right button) makes a page, folds the section; the button stays shown while its menu is open', async ({ page }) => {
	await openRetainNote(page);
	const heading = page.locator('button[aria-controls="article-list"]');
	await heading.click({ button: 'right' });
	await expect(menu(page).getByRole('menuitem')).toHaveText([/^新建页面/u, '从模板新建…', /^全部页面/u, '收起这一组', '自定义侧栏…']);
	await shot(page, 'menu-heading');
	await page.keyboard.press('Escape');
	await heading.hover();
	const more = page.getByRole('button', { name: '工作区 的更多操作' });
	await more.click();
	await page.mouse.move(900, 500);
	await expect(more).toHaveAttribute('data-menu-open', '');
	await expect(page.locator('.workspace-section-tools').last()).toHaveCSS('opacity', '1');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await heading.hover();
	await sectionMenu(page, '工作区', '收起这一组');
	await expect(heading).toHaveAttribute('aria-expanded', 'false');
});

test('a button that is only an icon is named beside it, with its key; not by touch, gone at a press', async ({ page }) => {
	await openRetainNote(page);
	const tip = page.locator('[data-slot="tip"]');
	await expect(tip).toHaveCount(0);
	await page.locator('#page-menu').hover();
	await expect(tip).toBeVisible();
	const button = (await page.locator('#page-menu').boundingBox())!;
	const bubble = (await tip.boundingBox())!;
	expect(bubble.y).toBeGreaterThanOrEqual(button.y + button.height);
	expect(bubble.x + bubble.width).toBeLessThanOrEqual(page.viewportSize()!.width);
	await shot(page, 'tip');
	await page.locator('#page-menu').click();
	await expect(tip).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await page.mouse.move(700, 500);
	await page.locator(`#article-list [data-slug="${slug}"]`).hover();
	await page.locator(`#article-list [data-slug="${slug}"] .page-add`).hover();
	await expect(tip).toContainText('在下面新建页面');
	// The row's own words do not come up over it.
	await expect(page.locator(`#article-list [data-slug="${slug}"] .page-add`)).toHaveAttribute('title', '');
});
