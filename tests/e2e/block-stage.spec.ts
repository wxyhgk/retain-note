import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, scienceBlock, workIn, writeFixtureFile } from './retainnote.ts';

// Blocks with something to work in (packages/editor-kit/blocks/block-stage.ts): at rest a picture of themselves, worked
// in once 点击操作 is clicked; their edges dragged to their size.

test.beforeEach(() => resetFixture());

const COUNTER = '<button id="up" style="display:block;width:100%;height:120px">0</button><script>up.onclick = () => { up.textContent = String(Number(up.textContent) + 1); };</script>';

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n');
}

/** Its button, whether shown yet or not. */
const enter = (block: Locator) => block.getByRole('button', { name: '点击操作' });

async function drag(page: Page, handle: Locator, dx: number, dy: number, drop = true): Promise<void> {
	await handle.scrollIntoViewIfNeeded();
	const box = (await handle.boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx, y + dy, { steps: 6 });
	if (drop) await page.mouse.up();
}

test('a widget is worked in only once let in; a click elsewhere or Esc takes one out', async ({ page }) => {
	appendToFixture(`\n\`\`\`widget\n${COUNTER}\n\`\`\`\n\n后面一段。\n`);
	await openRetainNote(page);
	const block = editor(page).locator('figure.note-widget').last();
	await block.scrollIntoViewIfNeeded();
	const up = page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1').locator('#up');
	await expect(up).toHaveText('0');
	const middle = async () => {
		const box = (await block.boundingBox())!;
		return [box.x + 40, box.y + 40] as const;
	};
	// At rest a click selects the block, and nothing in it is pressed.
	await page.mouse.click(...(await middle()));
	await expect(editor(page).locator('.milkdown-code-block.selected')).toHaveCount(1);
	await expect(up).toHaveText('0');
	await workIn(block);
	await page.mouse.click(...(await middle()));
	await expect(up).toHaveText('1');
	// Esc, pressed in the frame.
	await page.keyboard.press('Escape');
	await expect(enter(block)).toBeVisible();
	await page.mouse.click(...(await middle()));
	await expect(up).toHaveText('1');
	// In again by the keys: Tab on the selected block, ↩.
	await page.keyboard.press('Tab');
	await expect(enter(block)).toBeFocused();
	await page.keyboard.press('Enter');
	await page.mouse.click(...(await middle()));
	await expect(up).toHaveText('2');
	// A click elsewhere: out.
	await editor(page).locator('p', { hasText: '后面一段' }).click();
	await page.mouse.click(...(await middle()));
	await expect(up).toHaveText('2');
});

test('a widget dragged by its edges: taller, narrower, as it was; its page not started over', async ({ page }) => {
	appendToFixture(`\n\`\`\`widget title="计数"\n${COUNTER}\n\`\`\`\n`);
	await openRetainNote(page);
	const block = editor(page).locator('figure.note-widget').last();
	await block.scrollIntoViewIfNeeded();
	const frame = block.locator('iframe');
	const up = page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1').locator('#up');
	await workIn(block);
	await up.click();
	await expect(up).toHaveText('1');
	await page.keyboard.press('Escape');

	const before = (await frame.boundingBox())!;
	await drag(page, block.locator('.block-stage-handle.is-bottom'), 0, 100);
	const height = Math.round((await frame.boundingBox())!.height);
	expect(Math.abs(height - before.height - 100)).toBeLessThan(3);
	expect(await save(page)).toContain(`\`\`\`widget title="计数" fixed-height=${height}\n`);
	await expect(up).toHaveText('1');

	// A corner: its width too, in the middle of the text. Esc while dragging leaves it as it was.
	await drag(page, block.locator('.block-stage-handle.is-right'), -100, 0, false);
	await page.keyboard.press('Escape');
	await page.mouse.up();
	expect(Math.abs((await frame.boundingBox())!.width - before.width)).toBeLessThan(2);
	await drag(page, block.locator('.block-stage-handle.is-right'), -100, 0);
	const narrow = (await frame.boundingBox())!;
	expect(Math.abs(before.width - narrow.width - 200)).toBeLessThan(12);
	expect(Math.abs(narrow.x - before.x - 100)).toBeLessThan(8);
	expect(await save(page)).toMatch(/```widget title="计数" fixed-height=\d+ width=\d+%\n/u);
	await expect(up).toHaveText('1');

	// By the keys, and back to its own size with a double click.
	await block.locator('.block-stage-handle.is-bottom').focus();
	await page.keyboard.press('ArrowDown');
	await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(height + 16);
	await block.locator('.block-stage-handle.is-right').dblclick();
	await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(Math.round(before.height));
	expect(await save(page)).toContain('```widget title="计数"\n');
	await expect(up).toHaveText('1');
});

test('an .html file’s line is shown as its page, and back', async ({ page }) => {
	writeFixtureFile('assets/plot.html', '<p id="says">图在这里</p><script>1</script>');
	appendToFixture('\n[plot.html](./assets/plot.html)\n');
	await openRetainNote(page);
	const line = editor(page).locator('p', { hasText: 'plot.html' });
	await line.scrollIntoViewIfNeeded();
	const turn = async (at: Locator, label: string) => {
		await at.click({ button: 'right', position: { x: 60, y: 12 } });
		await page.locator('.milkdown-block-menu').getByText('转换成', { exact: true }).hover();
		await page.locator('.block-submenu').getByText(label, { exact: true }).click();
	};
	await turn(line, '显示网页');
	const block = editor(page).locator('figure.note-widget').last();
	await expect(page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1').locator('#says')).toHaveText('图在这里');
	expect(await save(page)).toContain('```widget\n@file ./assets/plot.html\n```\n');
	await turn(block, '文件链接');
	expect(await save(page)).toContain('\n[plot.html](./assets/plot.html)\n');
});

test('a molecule in space: not turned by the wheel or a drag until let in; dragged to its size', async ({ page }) => {
	await openRetainNote(page);
	const block = scienceBlock(page, 'XYZ');
	await block.scrollIntoViewIfNeeded();
	const canvas = block.locator('canvas').first();
	await expect(canvas).toBeVisible();
	const says = block.locator('.chem-view-controls > span');
	const box = (await canvas.boundingBox())!;
	const turn = async () => {
		await page.mouse.move(box.x + 60, box.y + 60);
		await page.mouse.down();
		await page.mouse.move(box.x + 160, box.y + 90, { steps: 6 });
		await page.mouse.up();
	};
	await turn();
	await expect(says).toHaveText('使用自动视角');
	await workIn(block);
	await turn();
	await expect(says).toContainText('视角有改动');
	await page.keyboard.press('Escape');
	await drag(page, block.locator('.block-stage-handle.is-bottom'), 0, 80);
	await expect.poll(async () => Math.round((await canvas.boundingBox())!.height - box.height)).toBeGreaterThan(75);
	expect(await save(page)).toMatch(/```xyz height=3\d\d\n/u);
});

test('小程序 in the slash menu: an app chosen, shown in the page, worked in once let in', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/小程序');
	await expect(page.locator('.milkdown-slash-menu .menu-item-label').first()).toHaveText('小程序');
	await page.waitForTimeout(100);
	await page.keyboard.press('Enter');
	const choose = editor(page).locator('.app-block-choose');
	await choose.getByRole('button', { name: '能量单位换算' }).click();
	const block = editor(page).locator('.app-block').last();
	await expect(block.locator('.app-block-by')).toHaveText('能量单位换算');
	const value = page.frameLocator('.app-block-frame').locator('#value');
	await expect(value).toBeVisible();
	await block.hover();
	await workIn(block);
	await value.fill('2');
	await expect(value).toHaveValue('2');
	await page.keyboard.press('Escape');
	await expect(enter(block)).toBeVisible();
	await drag(page, block.locator('.block-stage-handle.is-bottom'), 0, 60);
	// The same page: what was typed is still there.
	await expect(value).toHaveValue('2');
	expect(await save(page)).toContain('```app height=440\nenergy-units\n```\n');
});

test('an .html file dropped in the article is shown as its page', async ({ page }) => {
	await openRetainNote(page);
	const line = editor(page).locator('p', { hasText: '结尾段落' });
	await line.scrollIntoViewIfNeeded();
	const box = (await line.boundingBox())!;
	await page.evaluate(([x, y]) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['<p id="says">拖进来的图</p><script>1</script>'], 'curve.html', { type: 'text/html' }));
		const at = document.elementFromPoint(x!, y!)!;
		for (const type of ['dragenter', 'dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x!, clientY: y!, dataTransfer: transfer }));
	}, [box.x + 20, box.y + box.height - 2]);
	await expect(page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1').locator('#says')).toHaveText('拖进来的图');
	expect(await save(page)).toContain('```widget\n@file ./assets/curve.html\n```\n');
});

test('an ```app block that names no app is the author’s code: shown as code, no list in its place', async ({ page }) => {
	appendToFixture('\n```app\nrun(1)\nstop()\n```\n');
	await openRetainNote(page);
	const code = editor(page).locator('.milkdown-code-block', { hasText: 'run(1)' });
	await code.scrollIntoViewIfNeeded();
	await expect(code.locator('.cm-content')).toBeVisible();
	await expect(code.locator('.app-block, .app-block-choose')).toHaveCount(0);
});
