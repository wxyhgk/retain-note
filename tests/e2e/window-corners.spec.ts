import { expect, test } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// What folds the left column is at the window's left corner, what folds the right one at its right: neither moves when
// a column opens or folds, and nothing lies over them. On the Mac they are clear of the traffic lights.

test.beforeEach(() => resetFixture());

for (const [name, width, height, mac] of [['a wide window', 1400, 900, false], ['the Mac app', 1400, 900, true], ['the Mac app without tabs', 900, 700, true]] as const)
	test(`${name}: the two columns' buttons stay at the corners, open or folded`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await openRetainNote(page);
		if (mac) await page.evaluate(() => document.documentElement.classList.add('is-electron-mac'));
		const shell = page.locator('.retainnote-shell');
		const left = page.locator('#toggle-sidebar');
		const right = page.locator('#toggle-side-panel');
		const boxes = async () => [await left.boundingBox(), await page.locator('#go-back').boundingBox(), await right.boundingBox()];
		const before = await boxes();
		expect(before[0]!.x).toBeGreaterThanOrEqual(mac ? 74 : 4);
		expect(before[0]!.x).toBeLessThanOrEqual(mac ? 86 : 12);
		expect(before[0]!.y + before[0]!.height).toBeLessThanOrEqual(44);
		expect(width - before[2]!.x - before[2]!.width).toBeLessThanOrEqual(12);
		// The column's own rows start under them.
		expect((await page.locator('.list-switch').boundingBox())!.y).toBeGreaterThanOrEqual(before[0]!.y + before[0]!.height);
		if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/corner-${width}-${mac}-open.png` });

		await left.click();
		await expect(shell).toHaveClass(/sidebar-collapsed/u);
		await page.mouse.move(700, 400);
		await page.waitForTimeout(400);
		expect(await boxes()).toEqual(before);
		// What is beside them starts after them.
		const next = page.locator(width > 1100 ? '.page-strip' : '.bar-path');
		const back = (await page.locator('#go-forward').boundingBox())!;
		expect((await next.boundingBox())!.x).toBeGreaterThanOrEqual(back.x + back.width);
		if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/corner-${width}-${mac}-folded.png` });
		await left.click();
		await expect(shell).not.toHaveClass(/sidebar-collapsed/u);

		const open = await right.getAttribute('aria-pressed');
		await right.click();
		await expect(right).not.toHaveAttribute('aria-pressed', open!);
		await page.waitForTimeout(400);
		expect(await boxes()).toEqual(before);
		if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/corner-${width}-${mac}-panel.png` });
		await right.click();
		await expect(right).toHaveAttribute('aria-pressed', open!);
	});
