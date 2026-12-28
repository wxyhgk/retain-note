import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// A table's shape, as Notion has it: a double click on a column's edge fits it to its words; the corner's handle adds
// rows and columns at once; a row's or column's 底色, three grays, in a comment before the table; a row or a column
// dragged by its handle goes with its width and its shade; cells pasted in cells as they are.

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

const TABLE = '| 名字 | 说明 | 数 |\n| --- | --- | --- |\n| 甲 | 一句不太长的说明 | 1 |\n| 乙 | **粗**体 | $x^2$ |\n| 丙 | 短 | 3 |\n';
const table = (page: Page) => editor(page).locator('.milkdown-table-block table.children');
const cell = (page: Page, text: string) => table(page).locator('th, td', { hasText: text }).first();
const widths = (page: Page) => table(page).locator('th').evaluateAll((cells) => cells.map((each) => Math.round(each.getBoundingClientRect().width)));

/** The article opened with `markdown` at its end, the table in sight. */
async function open(page: Page, markdown: string): Promise<void> {
	appendToFixture(`\n${markdown}`);
	await openRetainNote(page);
	await table(page).scrollIntoViewIfNeeded();
	// The caret in it, as when writing in it (⌘Z is the article's).
	await cell(page, '甲').click();
}

/** The handle of the row or the column of the cell with `text`, shown. */
async function handleOf(page: Page, text: string, axis: 'row' | 'col') {
	const box = (await cell(page, text).boundingBox())!;
	await page.mouse.move(box.x + box.width / 2 - 6, box.y + box.height / 2, { steps: 3 });
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
	const handle = editor(page).locator(`[data-role="${axis}-drag-handle"]`);
	await expect(handle).toHaveAttribute('data-show', 'true');
	// Where it is put, a frame later.
	await expect
		.poll(async () => {
			const at = (await handle.boundingBox())!;
			return axis === 'row' ? Math.abs(at.y + at.height / 2 - box.y - box.height / 2) < 3 : Math.abs(at.x + at.width / 2 - box.x - box.width / 2) < 3;
		})
		.toBe(true);
	return handle;
}

async function shade(page: Page, text: string, axis: 'row' | 'col', to: string): Promise<void> {
	const handle = await handleOf(page, text, axis);
	await handle.click();
	await handle.locator(`.table-shade[data-shade="${to}"]`).click();
	await expect(handle.locator('.button-group')).toHaveAttribute('data-show', 'false');
}

/** A row or a column dragged by its handle to `x`, `y`. */
async function drag(page: Page, text: string, axis: 'row' | 'col', x: number, y: number): Promise<void> {
	const box = (await (await handleOf(page, text, axis)).boundingBox())!;
	const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(axis === 'row' ? from.x : from.x + 12, axis === 'row' ? from.y + 12 : from.y, { steps: 3 });
	await expect(editor(page).locator('.drag-preview')).toHaveAttribute('data-show', 'true');
	await page.mouse.move(x, y, { steps: 10 });
	// The table looks where the pointer is some times a second.
	await page.waitForTimeout(60);
	await page.mouse.move(x + 1, y, { steps: 1 });
	await page.mouse.up();
}

test('a double click on a column’s edge fits it to what is in it, the others left; 按内容定宽 in the block menu, all of them', async ({ page }) => {
	await open(page, TABLE);
	const before = await widths(page);
	const box = (await cell(page, '说明').boundingBox())!;
	const y = box.y + box.height + 14;
	await page.mouse.move(box.x + box.width - 20, y, { steps: 3 });
	await page.mouse.move(box.x + box.width - 2, y, { steps: 3 });
	const edge = editor(page).locator('.column-width-handle');
	await expect(edge).toHaveAttribute('data-show', 'true');
	await expect(edge).toHaveAttribute('title', '拖动改列宽，双击按内容定宽');
	await page.mouse.dblclick(box.x + box.width, y);
	const paragraph = table(page).locator('td p', { hasText: '一句不太长的说明' });
	/** As wide as its longest cell's words and the room round them; that cell on one line. */
	const fits = async () => {
		const words = await paragraph.evaluate((element) => {
			const range = document.createRange();
			range.selectNodeContents(element);
			return { width: range.getBoundingClientRect().width, lines: range.getClientRects().length };
		});
		expect(words.lines).toBe(1);
		expect(Math.abs((await widths(page))[1]! - words.width - 20)).toBeLessThanOrEqual(4);
	};
	await expect.poll(async () => (await widths(page))[1]!).toBeLessThan(before[1]! - 40);
	await fits();
	const after = await widths(page);
	expect([after[0], after[2]]).toEqual([before[0], before[2]]);
	expect(await save(page)).toMatch(new RegExp(`<!-- colwidths: ${after.join(' ')} -->\\n+\\| 名字 \\|`, 'u'));
	// One step undone: no widths, the file as it was.
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => widths(page)).toEqual(before);
	expect(await save(page)).not.toContain('colwidths');

	const block = async (key: string) => {
		await cell(page, '甲').hover();
		await page.locator('.milkdown-block-handle .operation-item').last().click();
		await page.locator(`.milkdown-block-menu [data-key="${key}"]`).click();
	};
	await block('fit-widths');
	await expect.poll(async () => (await widths(page))[0]!).toBeLessThan(80);
	await fits();
	// And back to the page's width, shared out.
	await block('even-widths');
	await expect.poll(() => widths(page)).toEqual(before);
});

test('a column with a long cell is fitted to the text’s width at most', async ({ page }) => {
	await open(page, `| 甲 | 乙 |\n| --- | --- |\n| 一 | ${'很长的一段说明文字，'.repeat(20)} |\n`);
	const box = (await cell(page, '乙').boundingBox())!;
	const y = box.y + box.height + 14;
	await page.mouse.move(box.x + box.width - 20, y, { steps: 3 });
	await page.mouse.move(box.x + box.width - 2, y, { steps: 3 });
	await page.mouse.dblclick(box.x + box.width - 1, y);
	const text = await editor(page).locator('.milkdown-table-block').evaluate((element) => element.clientWidth);
	await expect.poll(async () => (await widths(page))[1]).toBe(text);
});

test('the corner’s handle adds rows and columns at once, or takes the empty last ones back, in one step', async ({ page }) => {
	await open(page, '| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n');
	const corner = editor(page).locator('.table-grow-bar.is-both');
	await expect(corner).toHaveAttribute('title', '点击加一行一列，拖动加多行多列');
	const rows = table(page).locator('tr');
	const columns = table(page).locator('th');
	const whole = (await table(page).boundingBox())!;
	const at = (await corner.boundingBox())!;
	expect(Math.abs(at.x - whole.x - whole.width)).toBeLessThanOrEqual(1);
	expect(Math.abs(at.y - whole.y - whole.height)).toBeLessThanOrEqual(1);
	const step = (await rows.nth(1).boundingBox())!.height;

	const pull = async (x: number, y: number, says: string) => {
		const box = (await corner.boundingBox())!;
		const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + x, from.y + y, { steps: 8 });
		await expect(page.locator('.table-grow-label')).toHaveText(says);
		await page.mouse.up();
		await expect(page.locator('.table-grow-label, .table-grow-ghost, .table-grow-handle')).toHaveCount(0);
	};
	await pull(240, step * 2, '4 行 × 4 列');
	await expect(rows).toHaveCount(4);
	await expect(columns).toHaveCount(4);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(rows).toHaveCount(2);
	await expect(columns).toHaveCount(2);
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(columns).toHaveCount(4);
	// Something in the third row and column: back over all of it, only what is past it goes.
	await rows.nth(2).locator('td').nth(2).click();
	await page.keyboard.type('有字');
	await pull(-3000, -step * 6, '3 行 × 3 列');
	await expect(rows).toHaveCount(3);
	await expect(columns).toHaveCount(3);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(rows).toHaveCount(4);
	await expect(columns).toHaveCount(4);
	// Pressed: one of each, the caret in the new row.
	await corner.click();
	await expect(rows).toHaveCount(5);
	await expect(columns).toHaveCount(5);
	await page.keyboard.type('新行');
	await expect(rows.nth(4).locator('td').first()).toHaveText('新行');
});

test('底色 of a row and a column: in a comment before the table, a row’s over a column’s; opened again, and undone', async ({ page }) => {
	await open(page, TABLE);
	await shade(page, '说明', 'col', 'light');
	await shade(page, '乙', 'row', 'dark');
	await expect(cell(page, '说明')).toHaveClass(/is-shade-light/u);
	await expect(cell(page, '短')).toHaveClass(/is-shade-light/u);
	await expect(cell(page, '粗体')).toHaveClass(/is-shade-dark/u);
	await expect(cell(page, '丙')).not.toHaveClass(/is-shade/u);
	const saved = await save(page);
	expect(saved).toMatch(/<!-- tableshades: row 3 dark, column 2 light -->\n+\| 名字 \| 说明 \| 数 \|\n\| --- \| --- \| --- \|\n\| 甲 \| 一句不太长的说明 \| 1 \|\n\| 乙 \| \*\*粗\*\*体 \| \$x\^2\$ \|/u);

	await page.reload();
	await table(page).scrollIntoViewIfNeeded();
	await expect(cell(page, '粗体')).toHaveClass(/is-shade-dark/u);
	await expect(editor(page)).not.toContainText('tableshades');
	await expect(saveStatus(page)).toHaveText('已载入');
	// The one it has is marked; a new row under it has none, the column's goes on in it.
	await cell(page, '甲').click();
	const handle = await handleOf(page, '乙', 'row');
	await handle.click();
	await expect(handle.locator('.table-shade[aria-pressed="true"]')).toHaveAttribute('data-shade', 'dark');
	// Grays only: their names are said, not written over them.
	expect(await handle.locator('.table-shade').first().evaluate((button) => getComputedStyle(button, '::after').content)).toBe('none');
	await handle.locator('[data-action="insert-row-below"]').click();
	await expect(table(page).locator('tr').nth(3).locator('td').nth(1)).toHaveClass(/is-shade-light/u);
	await expect(table(page).locator('tr').nth(3).locator('td').first()).not.toHaveClass(/is-shade/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(table(page).locator('tr')).toHaveCount(4);
	// Taken off, and one step undone.
	await shade(page, '乙', 'row', 'none');
	await expect(cell(page, '粗体')).toHaveClass(/is-shade-light/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(cell(page, '粗体')).toHaveClass(/is-shade-dark/u);
	await shade(page, '乙', 'row', 'none');
	await shade(page, '短', 'col', 'none');
	expect(await save(page)).not.toContain('tableshades');
});

test('a row or a column dragged by its handle: moved with its shade and its width, one step undone', async ({ page }) => {
	await open(page, `<!-- tableshades: row 2 dark, column 1 light -->\n<!-- colwidths: 100 240 160 -->\n${TABLE}`);
	const last = (await cell(page, '数').boundingBox())!;
	await drag(page, '甲', 'col', last.x + last.width - 10, last.y + 10);
	await expect(table(page).locator('th')).toHaveText(['说明', '数', '名字']);
	expect(await widths(page)).toEqual([240, 160, 100]);
	expect(await save(page)).toMatch(/<!-- tableshades: row 2 dark, column 3 light -->\n+<!-- colwidths: 240 160 100 -->\n+\| 说明 \| 数 \| 名字 \|/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(table(page).locator('th')).toHaveText(['名字', '说明', '数']);
	expect(await widths(page)).toEqual([100, 240, 160]);

	// Straight down in the margin, where the row's handle is.
	const under = (await cell(page, '丙').boundingBox())!;
	await drag(page, '甲', 'row', under.x - 14, under.y + under.height - 6);
	await expect(table(page).locator('tr').last().locator('td').first()).toHaveText('甲');
	expect(await save(page)).toMatch(/<!-- tableshades: row 4 dark, column 1 light -->\n+<!-- colwidths: 100 240 160 -->/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(table(page).locator('tr').nth(1).locator('td').first()).toHaveText('甲');
});

test('cells copied and pasted in others keep their bold and formulas; ⌫ empties the cells selected', async ({ page }) => {
	await open(page, TABLE);
	await (await handleOf(page, '乙', 'row')).click();
	await expect(table(page).locator('.selectedCell')).toHaveCount(3);
	await page.keyboard.press('ControlOrMeta+c');
	// Off its menu.
	await page.mouse.move(5, 500);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await cell(page, '丙').click();
	await page.keyboard.press('ControlOrMeta+v');
	await expect(table(page).locator('tr').last()).toContainText('粗体');
	expect(await save(page)).toContain('| 乙 | **粗**体 | $x^2$ |\n| 乙 | **粗**体 | $x^2$ |\n');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(table(page).locator('tr').last()).toContainText('短');

	const from = (await cell(page, '一句').boundingBox())!;
	const to = (await cell(page, '短').boundingBox())!;
	await page.mouse.move(from.x + 14, from.y + 14);
	await page.mouse.down();
	await page.mouse.move(to.x + 14, to.y + 14, { steps: 8 });
	await page.mouse.up();
	await expect(table(page).locator('.selectedCell')).toHaveCount(3);
	await page.keyboard.press('Backspace');
	expect(await save(page)).toContain('| 甲 | | 1 |\n| 乙 | | $x^2$ |\n| 丙 | | 3 |');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(cell(page, '短')).toHaveCount(1);
});

test('标题列 in the table’s menu: the first column as the header row is, a comment before the table; again, gone; ⌘Z one step', async ({ page }) => {
	await open(page, `<!-- colwidths: 120 300 80 -->\n${TABLE}`);
	const before = savedMarkdown();
	const pick = async () => {
		await cell(page, '甲').hover();
		await page.locator('.milkdown-block-handle .operation-item').last().click();
		await page.locator('.milkdown-block-menu [data-key="head-column"]').click();
	};
	const look = (text: string) => cell(page, text).evaluate((each) => `${getComputedStyle(each).fontWeight} ${getComputedStyle(each).backgroundColor}`);
	await pick();
	await expect(cell(page, '甲')).toHaveClass(/is-head-column/);
	expect(await look('甲')).toBe(await look('名字'));
	expect(await look('一句')).not.toBe(await look('名字'));
	// A comment put before another is a block of the file of its own (a blank line between them); read, it is the table's all the same.
	const marked = before.replace('<!-- colwidths', '<!-- tablehead: column -->\n\n<!-- colwidths');
	expect(await save(page)).toBe(marked);
	await page.reload();
	await expect(cell(page, '丙')).toHaveClass(/is-head-column/);
	await pick();
	await expect(cell(page, '甲')).not.toHaveClass(/is-head-column/);
	expect(await save(page)).toBe(before);
	await cell(page, '甲').click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(cell(page, '甲')).toHaveClass(/is-head-column/);
	expect(await save(page)).toBe(marked);
});

test('↑↓ from cell to cell keep the caret as far across, over a short cell too, in at the near line of the next, and out of the table', async ({ page }) => {
	await open(page, '| 甲 | 乙 |\n| --- | --- |\n| 第一行的字比较长一些<br>第二行的字也比较长 | 右 |\n| 短 | 右 |\n| 下面一格的字也比较长一些 | 右 |\n\n表后一段字也写得长一些。\n');
	const caret = () => page.evaluate(() => ({ text: getSelection()!.anchorNode!.textContent!, at: getSelection()!.anchorOffset }));
	const box = (await cell(page, '第一行').boundingBox())!;
	const step = async (key: string, text: string, at: number) => {
		await page.keyboard.press(key);
		await expect.poll(caret).toEqual({ text, at });
	};
	await page.mouse.click(box.x + 105, box.y + 18);
	const { at } = await caret();
	expect(at).toBeGreaterThan(3);
	await step('ArrowDown', '第二行的字也比较长', at);
	await step('ArrowDown', '短', 1);
	await step('ArrowDown', '下面一格的字也比较长一些', at);
	await step('ArrowUp', '短', 1);
	await step('ArrowUp', '第二行的字也比较长', at);
	await step('ArrowUp', '第一行的字比较长一些', at);
	await cell(page, '下面一格').click();
	await page.keyboard.press('ArrowDown');
	await expect.poll(async () => (await caret()).text).toBe('表后一段字也写得长一些。');
	expect((await caret()).at).toBeGreaterThan(0);
	await page.keyboard.press('ArrowUp');
	await expect.poll(async () => (await caret()).text).toBe('下面一格的字也比较长一些');
});
