import { expect, test } from '@playwright/test';
import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

test.beforeEach(() => resetFixture());

test('the two sidebar sections remember independent states, including after AI and reload', async ({ page }) => {
	await openRetainNote(page);
	const pages = page.locator('button[aria-controls="article-list"]');
	const stars = page.locator('button[aria-controls="favorites"]');
	await page.locator('#page-favorite').click();
	await expect(stars).toHaveAttribute('aria-expanded', 'true');
	await stars.press('ArrowLeft');
	await expect(page.locator('#favorites')).toBeHidden();
	await expect(page.locator('#article-list .page-row').first()).toBeVisible();
	await pages.press('Enter');
	await expect(page.locator('#article-list')).toBeHidden();
	await stars.press('ArrowRight');
	await workspaceMenu(page, 'sidebar-chats');
	await workspaceMenu(page, 'sidebar-pages');
	await expect(page.locator('#favorites button').first()).toBeVisible();
	await expect(pages).toHaveAttribute('aria-expanded', 'false');
	await page.reload();
	await expect(pages).toHaveAttribute('aria-expanded', 'false');
	await expect(stars).toHaveAttribute('aria-expanded', 'true');
	await pages.press('ArrowRight');
	await expect(page.locator('#article-list .page-row').first()).toBeVisible();
});

test('mouse and keyboard uncover secondary controls without shifting content', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#crepe-editor .ProseMirror').first().hover();
	const tools = page.locator('.workspace-section-tools');
	const article = page.locator('#article-list');
	const before = await article.boundingBox();
	await expect(tools).toHaveCSS('opacity', '0');
	await page.locator('button[aria-controls="article-list"]').hover();
	await expect(tools).toHaveCSS('opacity', '1');
	expect(await article.boundingBox()).toEqual(before);
	await page.locator('#workspace-menu').hover();
	await expect(tools).toHaveCSS('opacity', '0');
	await page.getByRole('button', { name: '工作区 的更多操作' }).focus();
	await expect(tools).toHaveCSS('opacity', '1');
	await page.locator('#page-favorite').focus();
	await expect(page.locator('#page-favorite')).toHaveCSS('opacity', '1');
	await page.keyboard.press('Enter');
	await page.locator('#workspace-menu').focus();
	await expect(page.locator('#page-favorite')).toHaveCSS('opacity', '1');
});

test('menus and dialogs share the type scale, elevated surface and reduced-motion behavior', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openRetainNote(page);
	await page.locator('#workspace-menu').click();
	const menu = page.getByRole('menu').last();
	await expect(menu).toBeVisible();
	await expect(menu).toHaveCSS('border-radius', '10px');
	await expect(menu.getByRole('menuitem').first()).toHaveCSS('font-size', '14px');
	await expect(menu.getByRole('menuitem').first()).toHaveCSS('min-height', '28px');
	await page.keyboard.press('Escape');
	await page.locator('#open-search').click();
	const dialog = page.locator('#quick-find-dialog');
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveCSS('border-radius', '16px');
	await expect(page.locator('[data-slot="dialog-overlay"]').last()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test.describe('touch navigation', () => {
	test.use({ hasTouch: true, viewport: { width: 1024, height: 860 } });
	test('secondary actions remain visible and menu items have a touch target', async ({ page }) => {
		await openRetainNote(page);
		await expect(page.locator('.workspace-section-tools')).toHaveCSS('opacity', '1');
		await expect(page.locator('#page-favorite')).toHaveCSS('opacity', '1');
		await page.locator('#workspace-menu').tap();
		await expect(page.locator('#open-follow-ups')).toBeVisible();
		await expect(page.getByRole('menuitem').first()).toHaveCSS('min-height', '44px');
	});
});
