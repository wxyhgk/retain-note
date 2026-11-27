import { deflateSync } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// The small touches after ArcMD: a task checked springs, a divider snaps to equal widths with a 50% · 50% pill, files
// dragged over the article show where they go, and a picture dropped springs in with its room kept from the start and
// its caption ready to be written.

test.beforeEach(() => resetFixture());

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** A grey PNG `width`×`height`. */
function png(width: number, height: number): Buffer {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (bytes: Buffer) => {
		let c = 0xffffffff;
		for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const head = Buffer.alloc(4);
		head.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
		const tail = Buffer.alloc(4);
		tail.writeUInt32BE(crc(body));
		return Buffer.concat([head, body, tail]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 0, 0, 0, 0], 8);
	const rows = Buffer.alloc((width + 1) * height, 0x99);
	for (let row = 0; row < height; row += 1) rows[row * (width + 1)] = 0;
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('a task checked springs and draws its tick in; with reduced motion it does not move', async ({ page }) => {
	appendToFixture('\n- [ ] 第一件事\n- [ ] 第二件事\n');
	await openRetainNote(page);
	const item = (text: string) => editor(page).locator('.milkdown-list-item-block', { hasText: text });
	const first = item('第一件事');
	await first.scrollIntoViewIfNeeded();
	// What the box does, read the moment it is marked (the spring is over in 200 ms).
	const seen = () =>
		page.evaluate(
			() =>
				new Promise<string[]>((resolve) => {
					const observer = new MutationObserver((records) => {
						for (const record of records) {
							const item = record.target as HTMLElement;
							if (!item.classList.contains('is-checking')) continue;
							observer.disconnect();
							// Its box drawn checked by then (the list item's view draws it on the next tick).
							requestAnimationFrame(() => {
								const label = item.querySelector('.label.checked');
								resolve(label ? [getComputedStyle(label).animationName, getComputedStyle(label, '::after').animationName] : ['no box']);
							});
							return;
						}
					});
					observer.observe(document.querySelector('#crepe-editor')!, { subtree: true, attributes: true, attributeFilter: ['class'] });
				}),
		);
	const sprung = seen();
	await first.locator('.label-wrapper').dispatchEvent('pointerdown');
	expect(await sprung).toEqual(['task-check-spring', 'task-check-reveal']);
	// Gone once it has sprung.
	await expect(first).not.toHaveClass(/is-checking/u);

	await page.emulateMedia({ reducedMotion: 'reduce' });
	const second = item('第二件事');
	const still = seen();
	await second.locator('.label-wrapper').dispatchEvent('pointerdown');
	expect(await still).toEqual(['none', 'none']);
	expect(await save(page)).toContain('- [x] 第一件事\n- [x] 第二件事\n');
});

test('a copy button pops when clicked; a key is drawn as a keycap and inline code on a faint fill', async ({ page }) => {
	appendToFixture('\n按 <kbd>⌘</kbd> 和 `code` 试试。\n\n```python\nprint(1)\n```\n');
	await openRetainNote(page);
	const kbd = editor(page).locator('kbd', { hasText: '⌘' });
	await kbd.scrollIntoViewIfNeeded();
	expect(await kbd.evaluate((node) => getComputedStyle(node).boxShadow)).toMatch(/1\.5px/u);
	expect(await editor(page).locator('code', { hasText: 'code' }).evaluate((node) => getComputedStyle(node).backgroundColor)).toMatch(/, 0\.06\)$/u);
	const block = editor(page).locator('.milkdown-code-block', { hasText: 'print(1)' });
	await block.hover();
	const copy = block.locator('.copy-button');
	// How large it is drawn, frame by frame for half a second from the click (motion's swell: 1 → 1.08 → 1).
	const scales = copy.evaluate(
		(node) =>
			new Promise<number[]>((done) => {
				const seen: number[] = [];
				const start = performance.now();
				const look = () => {
					seen.push(new DOMMatrix(getComputedStyle(node).transform).a);
					if (performance.now() - start < 500) requestAnimationFrame(look);
					else done(seen);
				};
				node.addEventListener('click', () => requestAnimationFrame(look), { once: true });
			}),
	);
	await copy.click();
	const drawn = await scales;
	expect(Math.max(...drawn)).toBeGreaterThan(1.02);
	expect(drawn.at(-1)).toBeCloseTo(1, 3);
});

test('two columns dragged near equal widths snap there, a 50% · 50% pill over the gap; written as equal', async ({ page }) => {
	appendToFixture('\n<div class="columns">\n<div style="flex: 1.4">\n\n左栏\n\n</div>\n<div style="flex: 0.6">\n\n右栏\n\n</div>\n</div>\n');
	await openRetainNote(page);
	const columns = editor(page).locator('.columns').first();
	await columns.scrollIntoViewIfNeeded();
	const column = (index: number) => columns.locator('> .column').nth(index);
	const [a, b] = [(await column(0).boundingBox())!, (await column(1).boundingBox())!];
	expect(a.width).toBeGreaterThan(b.width + 100);
	const gap = { x: a.x + a.width + 4, y: a.y + 10 };
	await page.mouse.move(gap.x, gap.y);
	await expect(editor(page).locator('.columns-block')).toHaveClass(/is-over-gap/u);
	await page.mouse.down();
	const equal = (b.width - a.width) / 2;
	// Away from equal: the pill says how they share it, not snapped.
	await page.mouse.move(gap.x + equal + 40, gap.y, { steps: 5 });
	const pill = page.locator('.split-pill');
	await expect(pill).toBeVisible();
	await expect(pill).not.toHaveAttribute('data-snapped');
	// Within 6 px of equal: there.
	await page.mouse.move(gap.x + equal + 5, gap.y, { steps: 3 });
	await expect(pill).toHaveText('50% · 50%');
	await expect(pill).toHaveAttribute('data-snapped');
	await page.screenshot({ path: test.info().outputPath('columns-snap.png') });
	await page.mouse.up();
	await expect(pill).toHaveCount(0);
	const [left, right] = [(await column(0).boundingBox())!, (await column(1).boundingBox())!];
	expect(Math.abs(left.width - right.width)).toBeLessThan(1);
	expect(await save(page)).toContain('<div class="columns">\n<div>\n\n左栏\n\n</div>\n<div>\n\n右栏');
});

test('a table column dragged near the width of the next snaps to it, with the pill; the widths kept equal', async ({ page }) => {
	appendToFixture('\n<!-- colwidths: 120 200 80 -->\n| 名字 | 说明 | 数 |\n| --- | --- | --- |\n| 甲 | 一段说明 | 1 |\n');
	await openRetainNote(page);
	const table = editor(page).locator('.milkdown-table-block table.children');
	await table.scrollIntoViewIfNeeded();
	const cell = table.locator('td').first();
	const box = (await cell.boundingBox())!;
	await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2, { steps: 3 });
	await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 3 });
	const handle = page.locator('.column-width-handle[data-show="true"]');
	await expect(handle).toBeVisible();
	const at = (await handle.boundingBox())!;
	const start = { x: at.x + at.width / 2, y: box.y + box.height / 2 };
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	// 120 → 197: within 6 px of 200, so 200.
	await page.mouse.move(start.x + 77, start.y, { steps: 6 });
	const pill = page.locator('.split-pill');
	await expect(pill).toHaveText('50% · 50%');
	await expect(pill).toHaveAttribute('data-snapped');
	await page.screenshot({ path: test.info().outputPath('table-snap.png') });
	await page.mouse.up();
	await expect(pill).toHaveCount(0);
	const widths = await table.locator('th').evaluateAll((cells) => cells.map((each) => Math.round(each.getBoundingClientRect().width)));
	expect(widths).toEqual([200, 200, 80]);
	expect(await save(page)).toContain('<!-- colwidths: 200 200 80 -->');
});

test('a picture dragged over the article shows where it goes; dropped, it keeps its room before it loads and its caption takes the caret', async ({ page }) => {
	await openRetainNote(page);
	// The picture slow to come, so that the article is seen before it is loaded.
	await page.route('**/files/img/**', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 1200));
		await route.continue();
	});
	const target = editor(page).getByText('结尾段落。', { exact: true });
	await target.scrollIntoViewIfNeeded();
	const box = (await target.boundingBox())!;
	const point = { x: box.x + box.width - 2, y: box.y + box.height / 2 };
	await page.evaluate(
		({ base64, x, y }) => {
			const transfer = new DataTransfer();
			transfer.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], 'wide.png', { type: 'image/png' }));
			(window as { dropTransfer?: DataTransfer }).dropTransfer = transfer;
			document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('dragover', { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
		},
		{ base64: png(400, 200).toString('base64'), ...point },
	);
	const slot = page.locator('.file-drop-slot');
	await expect(slot).toHaveText('松手插入图片');
	await expect(page.locator('.file-drop-card')).toBeVisible();
	// At the bottom of the paragraph: the picture goes after it.
	const placed = (await slot.boundingBox())!;
	expect(Math.abs(placed.y + placed.height / 2 - (box.y + box.height))).toBeLessThan(10);
	await page.screenshot({ path: test.info().outputPath('file-drop.png') });

	await page.evaluate(({ x, y }) => {
		const transfer = (window as { dropTransfer?: DataTransfer }).dropTransfer!;
		document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
	}, point);
	await expect(slot).toHaveCount(0);
	const figure = editor(page).locator('.pm-figure').last();
	await expect(figure).toHaveClass(/is-arriving/u);
	// Its room is the picture's from the start: 400 × 200, before it is loaded and after.
	const image = figure.locator('img');
	await expect(image).toHaveAttribute('width', '400');
	await expect(image).toHaveAttribute('height', '200');
	expect(await image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(false);
	const before = (await figure.boundingBox())!.height;
	expect(before).toBeGreaterThan(150);
	// The caption takes the caret: typing writes it.
	await expect(figure.locator('.pm-figure-caption')).toBeFocused();
	await page.keyboard.type('一张宽图');
	await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0), { timeout: 5000 }).toBe(true);
	const after = (await figure.boundingBox())!.height;
	expect(Math.abs(after - before)).toBeLessThan(1);
	await figure.locator('.pm-figure-caption').press('Enter');
	expect(await save(page)).toContain('![一张宽图](./img/wide.png)');
});
