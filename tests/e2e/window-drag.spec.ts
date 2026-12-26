import { expect, test, type Page } from '@playwright/test';

import { removeArticle, resetFixture, slug, workspaceMenu, writeArticle } from './retainnote.ts';

// RetainNote.app on macOS: the bar drags the window. The system takes a press there before the page has it, so a click
// made by a test always works; what is looked at here is the drag area itself, as Chromium makes it: the boxes with
// `app-region` in the document's order, each over those before, whatever is painted above.

const child = 'drag-row';
test.beforeEach(() => {
	resetFixture();
	writeArticle(slug, '---\ntitle: 数据页\ndescription: ""\npubDate: 2026-12-26\ndraft: true\ntype: database\n---\n\n```database\n{"columns":[{"name":"下一步","type":"text"}],"view":"table"}\n```\n');
	writeArticle(child, `---\ntitle: 第一行\ndescription: ""\npubDate: 2026-12-26\ndraft: true\nparent: ${slug}\n---\n\n正文\n`);
});
test.afterEach(() => {
	removeArticle(child);
	resetFixture();
});

/** The controls in `surface` with a point (of nine) in the drag area; and whether the bar still drags anywhere. */
function dead(page: Page, surface: string) {
	return page.evaluate((selector) => {
		const boxes = [...document.querySelectorAll<HTMLElement>('*')].flatMap((node) => {
			const region = getComputedStyle(node).getPropertyValue('-webkit-app-region');
			const box = node.getBoundingClientRect();
			return (region === 'drag' || region === 'no-drag') && box.width && box.height ? [{ region, box }] : [];
		});
		const drags = (x: number, y: number) => {
			let on = false;
			for (const { region, box } of boxes) if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) on = region === 'drag';
			return on;
		};
		const controls = [...document.querySelectorAll<HTMLElement>(selector)].flatMap((root) => [...root.querySelectorAll<HTMLElement>('button, [role="menuitem"], [role="tab"], input')])
			.filter((node) => node.checkVisibility({ visibilityProperty: true }) && node.getBoundingClientRect().width > 0);
		const caught = controls.filter((node) => {
			const box = node.getBoundingClientRect();
			return [0.1, 0.5, 0.9].some((x) => [0.1, 0.5, 0.9].some((y) => drags(box.left + box.width * x, box.top + box.height * y)));
		});
		let bar = 0;
		for (let x = 5; x < innerWidth; x += 10) for (const y of [4, 22]) if (drags(x, y)) bar += 1;
		return { controls: controls.length, caught: caught.map((node) => node.getAttribute('aria-label') || node.title || node.textContent?.trim()), bar };
	}, surface);
}

async function open(page: Page, width: number, height: number): Promise<void> {
	await page.setViewportSize({ width, height });
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#crepe-editor .database-row')).toHaveCount(1);
	await page.evaluate(() => document.documentElement.classList.add('is-electron-mac'));
}

async function usable(page: Page, surface: string): Promise<void> {
	const found = await dead(page, surface);
	expect(found.controls).toBeGreaterThan(0);
	expect(found.caught).toEqual([]);
}

test('a row beside the table: its buttons over the bar can be pressed', async ({ page }) => {
	await open(page, 1500, 1000);
	const before = await dead(page, '.retainnote-bar');
	expect(before.caught).toEqual([]);
	expect(before.bar).toBeGreaterThan(20);
	// With the tabs, the bar reaches past the top of the peek: what this test is about.
	expect((await page.locator('.retainnote-bar').boundingBox())!.height).toBeGreaterThan(60);
	const row = page.locator(`#crepe-editor [data-row="${child}"]`);
	await row.hover();
	await row.locator('[data-database-open]').click();
	await expect(page.locator('[data-database-peek-close]')).toBeVisible();
	await usable(page, '.db-peek');
	expect((await dead(page, '.db-peek')).bar).toBeGreaterThan(5);
	await page.locator('[data-database-peek-view-trigger]').click();
	await page.locator('[data-database-peek-mode="center"]').click();
	await expect(page.locator('.db-peek-backdrop')).toBeVisible();
	await usable(page, '.db-peek');
	await page.locator('[data-database-peek-page]').click();
	await expect(page).toHaveURL(new RegExp(`article=${child}`, 'u'));
	await expect(page.locator('#article-title-input')).toHaveValue('第一行');
});

test('a tab’s menu, over the bar', async ({ page }) => {
	await open(page, 1500, 1000);
	await page.locator('.strip-page').first().click({ button: 'right' });
	await expect(page.getByRole('menuitem').first()).toBeVisible();
	await usable(page, '[role="menu"]');
});

test('the right panel over a narrow window, and none left behind once closed', async ({ page }) => {
	await open(page, 1000, 700);
	await page.locator('#toggle-side-panel').click();
	const panel = page.locator('#side-panel');
	if ((await panel.getAttribute('inert')) !== null) await page.locator('#toggle-side-panel').click();
	await expect(panel).not.toHaveAttribute('inert', '');
	await usable(page, '#side-panel');
	await page.locator('#close-side-panel, #side-panel .side-tabs button[aria-label*="收起"]').first().click();
	await expect(panel).toHaveAttribute('inert', '');
	expect((await dead(page, '.retainnote-bar')).bar).toBeGreaterThan(20);
});

test('设置 in a short window', async ({ page }) => {
	await open(page, 1000, 680);
	await workspaceMenu(page, 'open-settings');
	await expect(page.locator('#settings-dialog')).toBeVisible();
	await usable(page, '#settings-dialog');
});
