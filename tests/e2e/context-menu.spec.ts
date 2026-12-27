import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// What a menu can hold (common/context-menu.ts, shell/ContextMenu.tsx), as Notion's: menus beside their row, ticks,
// switches, small titles, keys and values at a row's end, gray words at the foot. A menu of its own here, with one of each.

test.beforeEach(() => resetFixture());

const menus = (page: Page) => page.getByRole('menu');
const item = (page: Page, name: string) => page.locator('.context-menu').locator('[role^="menuitem"]', { hasText: name });
const taken = (page: Page) => page.evaluate(() => (window as unknown as { taken: string[] }).taken);

/** A menu with one of each kind of item, at `x`, `y` of the page. */
async function show(page: Page, x: number, y: number): Promise<void> {
	await page.evaluate(async ([x, y]) => {
		const url = performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => name.includes('/common/context-menu.ts'));
		const { showContextMenu } = await import(/* @vite-ignore */ url!);
		const told: string[] = ((window as unknown as { taken: string[] }).taken = []);
		const take = (name: string) => () => told.push(name);
		const mark = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="12" cy="12" r="7"/></svg>';
		let wide = false;
		showContextMenu(
			[
				{ heading: '页面' },
				{ label: '改名', icon: mark, hint: '⌘⇧R', action: take('改名') },
				{ label: '转成', icon: mark, hint: '正文', items: [
					{ label: '正文', checked: true, action: take('正文') },
					{ label: '标题', checked: false, action: take('标题') },
					{ label: '更多', items: () => [{ label: '引用', action: take('引用') }] },
				] },
				{ label: '不能用', icon: mark, disabled: true, action: take('不能用') },
				{ label: '全宽', icon: mark, on: () => wide, action: () => { wide = !wide; told.push(`全宽 ${wide}`); } },
				'separator',
				{ label: '删除', icon: mark, danger: true, action: take('删除') },
				'separator',
				{ note: ['上次编辑', '今天 12:00'] },
			],
			{ x, y },
		);
	}, [x, y] as const);
	await expect(menus(page)).toHaveCount(1);
}

test('one of each: a small title, a value, a switch that keeps the menu open, gray words at the foot', async ({ page }, info) => {
	await openRetainNote(page);
	await show(page, 300, 200);
	const menu = menus(page);
	await expect(menu).toContainText('页面');
	await expect(item(page, '改名')).toBeFocused();
	await expect(menu.locator('[data-slot="dropdown-menu-note"]')).toHaveText('上次编辑今天 12:00');
	await expect(menu.getByRole('menuitem', { name: '不能用' })).toBeDisabled();
	for (const theme of ['light', 'dark']) {
		await page.evaluate((to) => { document.documentElement.dataset.theme = to; }, theme);
		await item(page, '转成').hover();
		await expect(menus(page)).toHaveCount(2);
		await page.screenshot({ path: info.outputPath(`menu-${theme}.png`), animations: 'disabled' });
	}

	const wide = menu.getByRole('menuitemcheckbox', { name: '全宽' });
	await expect(wide).toHaveAttribute('aria-checked', 'false');
	await wide.click();
	await expect(wide).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Enter');
	await expect(wide).toHaveAttribute('aria-checked', 'false');
	await expect(menus(page)).toHaveCount(1);
	expect(await taken(page)).toEqual(['全宽 true', '全宽 false']);

	await item(page, '删除').click();
	await expect(menus(page)).toHaveCount(0);
	expect((await taken(page)).at(-1)).toBe('删除');
});

test('a menu beside its row: after a moment’s hover, kept while the pointer goes over to it, left of it at the right edge', async ({ page }) => {
	await openRetainNote(page);
	await show(page, 300, 200);
	const row = item(page, '转成');
	await row.hover();
	await expect(menus(page)).toHaveCount(2);
	const [from, beside] = [(await row.boundingBox())!, (await menus(page).nth(1).boundingBox())!];
	expect(beside.x).toBeGreaterThanOrEqual(from.x + from.width - 1);
	const first = (await item(page, '标题').boundingBox())!;

	// Slantwise over the rows under it: still open.
	await page.mouse.move(from.x + from.width - 50, from.y + from.height / 2);
	await page.mouse.move(from.x + from.width - 6, from.y + from.height + 6, { steps: 4 });
	await page.mouse.move(first.x + 20, first.y + first.height / 2, { steps: 4 });
	await expect(menus(page)).toHaveCount(2);
	await expect(page.getByRole('menuitemcheckbox', { name: '正文' })).toHaveAttribute('aria-checked', 'true');
	await item(page, '标题').click();
	await expect(menus(page)).toHaveCount(0);
	expect(await taken(page)).toEqual(['标题']);

	// Another row pointed at: it goes.
	await show(page, 300, 200);
	await item(page, '转成').hover();
	await expect(menus(page)).toHaveCount(2);
	await item(page, '改名').hover();
	await expect(menus(page)).toHaveCount(1);
	await page.keyboard.press('Escape');

	await show(page, 1270, 200);
	await item(page, '转成').hover();
	await expect(menus(page)).toHaveCount(2);
	const right = (await item(page, '转成').boundingBox())!;
	const left = (await menus(page).nth(1).boundingBox())!;
	expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
});

test('from the keys: → goes in, ← comes back out, ↵ takes, Esc closes all and gives the keys back', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#page-menu').focus();
	await show(page, 300, 200);
	await expect(item(page, '改名')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, '转成')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('menuitemcheckbox', { name: '正文' })).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(menus(page)).toHaveCount(1);
	await expect(item(page, '转成')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('menuitemcheckbox', { name: '正文' })).toBeFocused();
	await page.keyboard.press('End');
	await expect(item(page, '更多')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('menuitem', { name: '引用' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menus(page)).toHaveCount(0);
	await expect(page.locator('#page-menu')).toBeFocused();

	await show(page, 300, 200);
	await expect(item(page, '改名')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, '转成')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('menuitemcheckbox', { name: '正文' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, '标题')).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(menus(page)).toHaveCount(0);
	expect(await taken(page)).toEqual(['标题']);
});

test('on a phone the menu beside its row stays in the window', async ({ browser }, info) => {
	const context = await browser.newContext({ viewport: { width: 340, height: 700 }, hasTouch: true, isMobile: true, baseURL: info.project.use.baseURL });
	const page = await context.newPage();
	await openRetainNote(page);
	await show(page, 60, 200);
	await item(page, '转成').tap();
	await expect(menus(page)).toHaveCount(2);
	await expect.poll(async () => {
		const box = (await menus(page).nth(1).boundingBox())!;
		return box.x >= 0 && box.x + box.width <= 340;
	}).toBe(true);
	await page.screenshot({ path: info.outputPath('phone.png'), animations: 'disabled' });
	await item(page, '标题').tap();
	expect(await taken(page)).toEqual(['标题']);
	await context.close();
});
