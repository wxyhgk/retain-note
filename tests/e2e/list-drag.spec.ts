import { expect, test, type JSHandle, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, writeFixtureFile } from './retainnote.ts';

// A block dragged over a list item's line (list-drop.ts), as Ramet and Notion take it: the top third puts it before
// the item, the bottom third after it, the middle third under it (a line of its own, moved in); a picture or other
// block under it is a block of the item's own. From a handle, and blocks selected together.

test.beforeEach(() => resetFixture());

const grip = (page: Page) => page.locator('.milkdown-block-handle .operation-item').last();
const line = (page: Page) => page.locator('.list-drop-line');
/** A PNG of one pixel. */
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** Starts dragging `block` by its handle, as the browser does (dragstart on the handle). */
async function startDrag(page: Page, block: Locator): Promise<JSHandle<DataTransfer>> {
	await block.scrollIntoViewIfNeeded();
	const box = (await block.boundingBox())!;
	await page.mouse.move(box.x + 20, box.y + Math.min(box.height / 2, 12));
	await expect.poll(async () => Math.abs(((await grip(page).boundingBox())?.y ?? -100) - box.y)).toBeLessThan(Math.max(box.height, 24));
	const at = (await grip(page).boundingBox())!;
	await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
	await page.mouse.down();
	const data = await page.evaluateHandle(() => new DataTransfer());
	await grip(page).dispatchEvent('dragstart', { dataTransfer: data });
	return data;
}

async function dragOver(page: Page, data: JSHandle<DataTransfer>, x: number, y: number) {
	for (let step = 0; step < 3; step += 1) await editor(page).dispatchEvent('dragover', { dataTransfer: data, clientX: x, clientY: y });
}

async function dropAt(page: Page, data: JSHandle<DataTransfer>, x: number, y: number) {
	await dragOver(page, data, x, y);
	await editor(page).dispatchEvent('drop', { dataTransfer: data, clientX: x, clientY: y });
	await grip(page).dispatchEvent('dragend', { dataTransfer: data });
	await page.mouse.move(x, y);
	await page.mouse.up();
}

/** A point on the line of the item holding `text`: `part` of the way down it (0.15 its top third, 0.5 its middle…). */
async function onItem(page: Page, text: string, part: number) {
	const words = (await editor(page).locator('li p', { hasText: new RegExp(`^${text}$`, 'u') }).boundingBox())!;
	const item = (await editor(page).locator('li', { has: page.locator(`p:text-is("${text}")`) }).last().boundingBox())!;
	const bottom = Math.min(item.y + item.height, words.y + words.height + 8);
	return { x: words.x + 30, y: item.y + (bottom - item.y) * part, words };
}

const LIST = '\n- 甲\n- 乙\n  - 乙一\n- 丙\n\n要拖的段。\n';

test('a paragraph over an item’s middle goes under it, the line moved in; its top third before it, its bottom third after it', async ({ page }) => {
	appendToFixture(LIST);
	await openRetainNote(page);
	const paragraph = editor(page).locator('> p', { hasText: '要拖的段。' });

	let data = await startDrag(page, paragraph);
	const middle = await onItem(page, '甲', 0.5);
	await dragOver(page, data, middle.x, middle.y);
	await expect(line(page)).toHaveAttribute('data-mode', 'child');
	expect((await line(page).boundingBox())!.x).toBeGreaterThan(middle.words.x + 8);
	await expect(page.locator('.milkdown.list-zone-drop')).toHaveCount(1);
	await dropAt(page, data, middle.x, middle.y);
	await expect(line(page)).toHaveCount(0);
	expect(await save(page)).toContain('- 甲\n  - 要拖的段。\n- 乙\n  - 乙一\n- 丙\n');

	data = await startDrag(page, editor(page).locator('li p', { hasText: /^要拖的段。$/u }));
	const top = await onItem(page, '丙', 0.15);
	await dragOver(page, data, top.x, top.y);
	await expect(line(page)).toHaveAttribute('data-mode', 'before');
	await dropAt(page, data, top.x, top.y);
	expect(await save(page)).toContain('- 甲\n- 乙\n  - 乙一\n- 要拖的段。\n- 丙\n');

	data = await startDrag(page, editor(page).locator('li p', { hasText: /^要拖的段。$/u }));
	const bottom = await onItem(page, '甲', 0.9);
	await dropAt(page, data, bottom.x, bottom.y);
	expect(await save(page)).toContain('- 甲\n- 要拖的段。\n- 乙\n  - 乙一\n- 丙\n');
	// One step to undo.
	await page.keyboard.press('ControlOrMeta+z');
	expect(await save(page)).toContain('- 甲\n- 乙\n  - 乙一\n- 要拖的段。\n- 丙\n');
});

test('a picture over an item’s middle is under it, a block of the item’s own; over its top third it is not put in the list', async ({ page }) => {
	writeFixtureFile('img/dot.png', DOT);
	appendToFixture('\n- 甲\n- 乙\n\n![](img/dot.png)\n\n结尾。\n');
	await openRetainNote(page);
	const picture = editor(page).locator('.pm-figure, figure').last();
	await expect(picture).toBeVisible();
	const data = await startDrag(page, picture);
	const top = await onItem(page, '乙', 0.15);
	await dragOver(page, data, top.x, top.y);
	await expect(line(page)).toHaveCount(0);
	const middle = await onItem(page, '乙', 0.5);
	await dragOver(page, data, middle.x, middle.y);
	await expect(line(page)).toHaveAttribute('data-mode', 'child');
	await dropAt(page, data, middle.x, middle.y);
	expect(await save(page)).toMatch(/- 乙\n\n {2}!\[\]\(img\/dot\.png\)\n/u);
});

test('blocks selected together, dragged over an item’s middle, go under it as items', async ({ page }) => {
	appendToFixture('\n- 甲\n- 乙\n\n第一段。\n\n第二段。\n');
	await openRetainNote(page);
	await editor(page).getByText('第一段。', { exact: true }).click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+ArrowDown');
	const data = await startDrag(page, editor(page).getByText('第二段。', { exact: true }));
	const middle = await onItem(page, '甲', 0.5);
	await dropAt(page, data, middle.x, middle.y);
	expect(await save(page)).toContain('- 甲\n  - 第一段。\n  - 第二段。\n- 乙\n');
});

test('a drag over the margin of a list, or between blocks, is the editor’s own as before', async ({ page }) => {
	appendToFixture('\n甲段落。\n\n乙段落。\n\n- 项\n');
	await openRetainNote(page);
	const data = await startDrag(page, editor(page).locator('> p', { hasText: '甲段落。' }));
	const yi = (await editor(page).getByText('乙段落。', { exact: true }).boundingBox())!;
	await dragOver(page, data, yi.x + yi.width / 2, yi.y + yi.height + 2);
	await expect(line(page)).toHaveCount(0);
	await expect(page.locator('.milkdown-drop-indicator')).toBeVisible();
	await dropAt(page, data, yi.x + yi.width / 2, yi.y + yi.height + 2);
	await expect(editor(page).locator('> p').filter({ hasText: /^[甲乙]段落/u })).toHaveText(['乙段落。', '甲段落。']);
});
