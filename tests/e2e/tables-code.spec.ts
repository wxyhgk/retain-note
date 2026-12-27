import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Three of Ramet's (table-edges.ts, table-grow.ts, code-wrap.ts): a table wider than the text scrolls in a box out to
// the pane's edges, its left edge where the text starts (a narrow one as it was); the「+」bars along a table's bottom
// and right add rows and columns (a click one, a drag several, dragged back the empty last ones go), Tab in the last
// cell a row; a code block's 换行, kept as `wrap` on its fence. TABLES_SHOTS=<folder> keeps pictures of them.

const SHOTS = process.env.TABLES_SHOTS;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

const WIDE = '\n<!-- colwidths: 200 200 200 200 200 -->\n| 方法 | 基组 | 能量 | 时间 | 备注 |\n| --- | --- | --- | --- | --- |\n| B3LYP | def2-SVP | -76.4 | 12 s | 宽表格的最后一列 |\n';
const NARROW = '\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n';
const LONG_LINE = 'print("a very long line of Python that goes on past the right edge of the code block, and on, and on, and on")';

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

async function shot(page: Page, name: string): Promise<void> {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

const tableBlock = (page: Page, text: string) => editor(page).locator('.milkdown-table-block', { has: page.locator('th', { hasText: text }) });

/** Where the table, its scrolling box, the text and the pane are, across (px in the window). */
async function across(block: Locator) {
	return block.evaluate((element) => {
		const pane = element.closest('.editor-scroll') as HTMLElement;
		const box = pane.getBoundingClientRect();
		const scroller = element.querySelector('.table-wrapper') as HTMLElement;
		const table = element.querySelector('[data-content-dom]')!.parentElement!;
		const edges = (el: Element) => {
			const at = el.getBoundingClientRect();
			return { left: Math.round(at.left), right: Math.round(at.right) };
		};
		return {
			pane: { left: Math.round(box.left + pane.clientLeft), right: Math.round(box.left + pane.clientLeft + pane.clientWidth) },
			text: edges(element),
			scroller: edges(scroller),
			table: edges(table),
			scrolls: scroller.scrollWidth > scroller.clientWidth,
			paneScrollsSideways: pane.scrollWidth > pane.clientWidth,
		};
	});
}

test('a wide table scrolls in a box out to the pane’s edges, its left edge at the text; a narrow one is as it was', async ({ page }) => {
	appendToFixture(WIDE + NARROW);
	await page.setViewportSize({ width: 1400, height: 900 });
	await openRetainNote(page);
	const wide = tableBlock(page, '方法');
	const narrow = tableBlock(page, '甲');
	await wide.scrollIntoViewIfNeeded();
	await expect(wide).toHaveClass(/is-bleeding/u);
	await expect(narrow).not.toHaveClass(/is-bleeding/u);

	const check = async () => {
		await expect
			.poll(async () => {
				const at = await across(wide);
				return at.scroller.left === at.pane.left && at.scroller.right === at.pane.right && Math.abs(at.table.left - at.text.left) <= 1 && at.scrolls && !at.paneScrollsSideways;
			})
			.toBe(true);
		const thin = await across(narrow);
		expect(thin.scroller).toEqual(thin.text);
		expect(thin.table).toEqual(thin.text);
	};
	await check();
	await shot(page, 'wide-table');

	// Scrolled to its end: its first columns slid into the left margin, not cut at the text's edge; it ends where the text does.
	const scroller = wide.locator('.table-wrapper');
	await scroller.evaluate((element) => (element.scrollLeft = element.scrollWidth));
	await expect
		.poll(async () => {
			const at = await across(wide);
			return at.table.left < at.text.left - 40 && Math.abs(at.table.right - at.text.right) <= 1;
		})
		.toBe(true);
	await shot(page, 'wide-table-scrolled');
	await scroller.evaluate((element) => (element.scrollLeft = 0));

	// The left column folded, the right panel opened or shut: the box follows the pane.
	await page.locator('#toggle-sidebar').click();
	await expect(page.locator('.retainnote-shell')).toHaveClass(/sidebar-collapsed/u);
	await check();
	await shot(page, 'wide-table-no-sidebar');
	await page.locator('#toggle-side-panel').click();
	await check();
	await page.locator('#toggle-side-panel').click();
	await page.locator('#toggle-sidebar').click();
	await expect(page.locator('.retainnote-shell')).not.toHaveClass(/sidebar-collapsed/u);
	await check();
});

/** The middle of a locator, for the mouse. */
async function middle(target: Locator) {
	const box = (await target.boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('the「+」bars: a click adds a row or a column; dragged out, several; dragged back, only the empty last ones go', async ({ page }) => {
	appendToFixture(NARROW);
	await openRetainNote(page);
	const block = tableBlock(page, '甲');
	await block.scrollIntoViewIfNeeded();
	const rows = block.locator('table.children tr');
	const header = block.locator('table.children tr').first().locator('th');
	const rowBar = block.locator('.table-grow-bar.is-row');
	const colBar = block.locator('.table-grow-bar.is-col');
	await expect(rowBar).toHaveAttribute('title', '点击加一行，拖动加多行');
	await expect(colBar).toHaveAttribute('title', '点击加一列，拖动加多列');

	// Along the bottom and the right edge of the table.
	const table = (await block.locator('table.children').boundingBox())!;
	const bottom = (await rowBar.boundingBox())!;
	const right = (await colBar.boundingBox())!;
	expect(Math.abs(bottom.y - (table.y + table.height))).toBeLessThanOrEqual(1);
	expect(Math.abs(bottom.width - table.width)).toBeLessThanOrEqual(1);
	expect(Math.abs(right.x - (table.x + table.width))).toBeLessThanOrEqual(1);
	expect(Math.abs(right.height - table.height)).toBeLessThanOrEqual(1);
	await block.locator('td', { hasText: '一' }).hover();
	await rowBar.hover();
	await shot(page, 'grow-bars');

	// The caret in the table, as when writing in it (⌘Z below is the article's).
	await block.locator('td', { hasText: '一' }).click();
	await rowBar.click();
	await expect(rows).toHaveCount(3);
	await colBar.click();
	await expect(header).toHaveCount(3);
	// Aligned as the columns beside them (none given: `-`, not `:-`).
	expect(await save(page)).toContain('| 甲 | 乙 | |\n| - | - | - |\n| 一 | 二 | |\n| | | |\n');

	// Dragged down two rows' height: two more, the preview saying how many there will be.
	const step = (await rows.nth(1).boundingBox())!.height;
	let from = await middle(rowBar);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x, from.y + step, { steps: 4 });
	await page.mouse.move(from.x, from.y + step * 2, { steps: 4 });
	await expect(page.locator('.table-grow-label')).toHaveText('5 行 × 3 列');
	await expect(page.locator('.table-grow-ghost')).toBeVisible();
	await shot(page, 'grow-dragging');
	// Nothing in the article changes while dragging.
	await expect(rows).toHaveCount(3);
	await page.mouse.up();
	await expect(rows).toHaveCount(5);
	await expect(page.locator('.table-grow-label')).toHaveCount(0);
	// One step undone.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(rows).toHaveCount(3);
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(rows).toHaveCount(5);

	// Something written in the fourth row: dragged back over all of them, only the last (empty) one goes.
	await rows.nth(3).locator('td').first().click();
	await page.keyboard.type('有字');
	from = await middle(rowBar);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x, from.y - step * 4, { steps: 8 });
	await expect(page.locator('.table-grow-ghost')).toHaveClass(/is-remove/u);
	await expect(page.locator('.table-grow-label')).toHaveText('4 行 × 3 列');
	await shot(page, 'grow-removing');
	await page.mouse.up();
	await expect(rows).toHaveCount(4);
	await expect(rows.nth(3)).toContainText('有字');

	// Columns: dragged right two new columns' width; back, the empty ones go, the first two (with words) stay.
	from = await middle(colBar);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 240, from.y, { steps: 8 });
	await expect(page.locator('.table-grow-label')).toHaveText('4 行 × 5 列');
	await page.mouse.up();
	await expect(header).toHaveCount(5);
	from = await middle(colBar);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x - 2000, from.y, { steps: 10 });
	await expect(page.locator('.table-grow-label')).toHaveText('4 行 × 2 列');
	await page.mouse.up();
	await expect(header).toHaveCount(2);
	expect(await save(page)).toContain('| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n| | |\n| 有字 | |\n');

	// The table selected as a block (its view made again for it): its bars still there, once.
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+ArrowDown');
	await expect(block).toHaveClass(/pm-block-range/u);
	await expect(block.locator('.table-grow-anchor')).toHaveCount(1);
	await expect(rowBar).toHaveCount(1);
	await expect.poll(async () => Math.abs((await rowBar.boundingBox())!.y - ((await block.locator('table.children').boundingBox())!.y + (await block.locator('table.children').boundingBox())!.height))).toBeLessThanOrEqual(1);
});

test('a row or a column added with the「+」bars has the caret in its first cell: what is typed next goes there', async ({ page }) => {
	appendToFixture(NARROW);
	await openRetainNote(page);
	const block = tableBlock(page, '甲');
	await block.scrollIntoViewIfNeeded();
	await block.hover();
	await block.locator('.table-grow-bar.is-row').click();
	await page.keyboard.type('新行');
	await expect(block.locator('table.children tr').last().locator('td').first()).toHaveText('新行');
	await block.hover();
	await block.locator('.table-grow-bar.is-col').click();
	await page.keyboard.type('新列');
	await expect(block.locator('table.children tr').first().locator('th').last()).toHaveText('新列');
});

test('columns grown past what the text holds: the table takes widths and becomes wide, scrolled to its new columns', async ({ page }) => {
	appendToFixture(NARROW);
	await openRetainNote(page);
	const block = tableBlock(page, '甲');
	await block.scrollIntoViewIfNeeded();
	const colBar = block.locator('.table-grow-bar.is-col');
	const from = await middle(colBar);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 120 * 4, from.y, { steps: 10 });
	await page.mouse.up();
	await expect(block.locator('th')).toHaveCount(6);
	await expect(block).toHaveClass(/is-bleeding/u);
	await expect.poll(() => block.locator('.table-wrapper').evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
	expect(await save(page)).toMatch(/<!-- colwidths: \d+ \d+ 120 120 120 120 -->\n+\| 甲 \| 乙 \|/u);
});

test('Tab in the last cell adds a row, the caret in its first cell; Tab elsewhere goes to the next cell', async ({ page }) => {
	appendToFixture(NARROW);
	await openRetainNote(page);
	const block = tableBlock(page, '甲');
	await block.locator('td', { hasText: '一' }).click();
	// The next cell's words chosen, typed over (the table's own Tab).
	await page.keyboard.press('Tab');
	await page.keyboard.type('右');
	await expect(block.locator('table.children tr')).toHaveCount(2);
	await page.keyboard.press('Tab');
	await expect(block.locator('table.children tr')).toHaveCount(3);
	await page.keyboard.type('新行');
	await expect(block.locator('table.children tr').nth(2).locator('td').first()).toHaveText('新行');
	await page.keyboard.press('ControlOrMeta+z');
	expect(await save(page)).toMatch(/\| 一 \| 右 \|\n$/u);
	await expect(block.locator('table.children tr')).toHaveCount(2);
});

test('换行 on a code block: its long lines wrap, `wrap` written after the language; off again, the fence as it was', async ({ page }) => {
	appendToFixture(`\n\`\`\`python\n${LONG_LINE}\n\`\`\`\n\n\`\`\`\nno language ${LONG_LINE}\n\`\`\`\n`);
	await openRetainNote(page);
	const code = editor(page).locator('.milkdown-code-block', { hasText: 'a very long line' }).first();
	await code.scrollIntoViewIfNeeded();
	await code.hover();
	const toggle = code.locator('.tools-button-group > button.wrap-button');
	await expect(toggle).toHaveText('换行');
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	// Beside 复制.
	await expect(code.locator('.tools-button-group > button').nth(1)).toHaveClass(/copy-button/u);
	const lines = code.locator('.cm-line');
	const oneLine = (await lines.first().boundingBox())!.height;
	await shot(page, 'code-nowrap');

	await toggle.click();
	await expect(code).toHaveClass(/is-wrapped/u);
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(async () => (await lines.first().boundingBox())!.height).toBeGreaterThan(oneLine * 1.5);
	await shot(page, 'code-wrap');
	expect(await save(page)).toContain(`\`\`\`python wrap\n${LONG_LINE}\n\`\`\``);

	await toggle.click();
	await expect(code).not.toHaveClass(/is-wrapped/u);
	await expect.poll(async () => (await lines.first().boundingBox())!.height).toBeLessThan(oneLine * 1.5);
	expect(await save(page)).toContain(`\`\`\`python\n${LONG_LINE}\n\`\`\``);

	// No language: it is given `text`, or `wrap` would be read as one.
	const bare = editor(page).locator('.milkdown-code-block', { hasText: 'no language' });
	await bare.hover();
	await bare.locator('.wrap-button').click();
	await expect(bare).toHaveClass(/is-wrapped/u);
	expect(await save(page)).toContain(`\`\`\`text wrap\nno language ${LONG_LINE}\n\`\`\``);
});

test('a fence written with `wrap` opens wrapped; undone, the toggle follows', async ({ page }) => {
	appendToFixture(`\n\`\`\`js title="a.js" wrap\n${LONG_LINE}\n\`\`\`\n`);
	await openRetainNote(page);
	const code = editor(page).locator('.milkdown-code-block', { hasText: 'a very long line' });
	await code.scrollIntoViewIfNeeded();
	await expect(code).toHaveClass(/is-wrapped/u);
	const toggle = code.locator('.wrap-button');
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(code.locator('.cm-content')).toHaveClass(/cm-lineWrapping/u);
	// Pressed with the caret in the article: it stays there, ⌘Z undoes it.
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await code.hover();
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(code.locator('.cm-content')).not.toHaveClass(/cm-lineWrapping/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(code).toHaveClass(/is-wrapped/u);
	// The article as it was opened: nothing to save.
	await expect(saveStatus(page)).toHaveText('已载入');
});

test.describe('on a phone', () => {
	test.use(PHONE);

	test('a wide table reaches the screen’s edges, nothing wider than it; its bars shown and tapped', async ({ page }) => {
		appendToFixture(WIDE + NARROW);
		await openRetainNote(page);
		const wide = tableBlock(page, '方法');
		await wide.scrollIntoViewIfNeeded();
		await expect(wide).toHaveClass(/is-bleeding/u);
		await expect
			.poll(async () => {
				const at = await across(wide);
				return at.scroller.left === at.pane.left && at.scroller.right === at.pane.right && Math.abs(at.table.left - at.text.left) <= 1 && !at.paneScrollsSideways;
			})
			.toBe(true);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

		const narrow = tableBlock(page, '甲');
		await narrow.scrollIntoViewIfNeeded();
		const rowBar = narrow.locator('.table-grow-bar.is-row');
		await expect(rowBar).toHaveCSS('opacity', '0.6');
		// As tall as a finger.
		expect((await rowBar.boundingBox())!.height).toBeGreaterThanOrEqual(28);
		// The right bar fits in what is left of the screen beside the table.
		const right = (await narrow.locator('.table-grow-bar.is-col').boundingBox())!;
		expect(right.x + right.width).toBeLessThanOrEqual(390);
		await shot(page, 'phone-tables');
		const at = await middle(rowBar);
		await page.touchscreen.tap(at.x, at.y);
		await expect(narrow.locator('table.children tr')).toHaveCount(3);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	});
});
