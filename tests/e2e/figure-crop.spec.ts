import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, fixtureHas, openRetainNote, resetFixture, savedMarkdown, slug, writeFixtureFile } from './retainnote.ts';

// 裁剪 and 替代文字 on a picture (figure-crop.ts, figure-block.ts): a part of it cut into a picture of its own, the one it
// was cut from left as it is and named after it; words for who cannot see it, beside its caption.

/** 480 × 280. */
const PLOT = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
const figure = (page: Page) => editor(page).locator('.pm-figure').first();
const tool = (page: Page, name: string) => figure(page).locator(`[data-figure-tool="${name}"]`);
const inMenu = (page: Page, key: string) => page.locator(`.milkdown-block-menu[data-show="true"] [data-key="${key}"]`);
const size = (page: Page) => figure(page).locator('.pm-figure-crop-size');
const saved = (page: Page) => {
	void page.keyboard.press('ControlOrMeta+s');
	return expect.poll(savedMarkdown);
};

const open = async (page: Page, markdown: string) => {
	resetFixture();
	writeFixtureFile('img/my_plot.png', PLOT);
	appendToFixture(`\n${markdown}\n\n之后的段落。\n`);
	await openRetainNote(page);
	await figure(page).scrollIntoViewIfNeeded();
	await expect(figure(page).locator('.pm-figure-frame > img')).toHaveJSProperty('complete', true);
};
const startCrop = async (page: Page) => {
	await figure(page).hover();
	await tool(page, 'crop').click();
	await expect(figure(page).locator('.pm-figure-crop-box')).toBeFocused();
};
/** Drags a grip of the box by so much of the picture (0–1). */
const pull = async (page: Page, grip: string, dx: number, dy: number) => {
	const stage = (await figure(page).locator('.pm-figure-crop').boundingBox())!;
	const at = (await figure(page).locator(grip).boundingBox())!;
	await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
	await page.mouse.down();
	await page.mouse.move(at.x + at.width / 2 + dx * stage.width, at.y + at.height / 2 + dy * stage.height, { steps: 5 });
	await page.mouse.up();
};

test('cropped by its edges and corners: a picture of its own, the old one as it was; again from there; whole again; ⌘Z', async ({ page }) => {
	await open(page, '![势能面](./img/my_plot.png){width=60% align=left}');
	await startCrop(page);
	await expect(size(page)).toHaveText('480 × 280');
	await pull(page, '.pm-figure-crop-grip.is-left:not(.is-top, .is-bottom)', 0.25, 0);
	await expect(size(page)).toHaveText('360 × 280');
	await pull(page, '.pm-figure-crop-grip.is-right.is-bottom', -0.25, -0.5);
	await expect(size(page)).toHaveText('240 × 140');
	await figure(page).getByRole('button', { name: '完成' }).click();
	await expect(figure(page)).not.toHaveClass(/is-cropping/u);
	await expect(figure(page)).toHaveClass(/is-selected/u);
	await saved(page).toContain('![势能面](./img/my_plot-crop.png){width=60% align=left original="./img/my_plot.png" crop=120,0,240,140}\n');

	// Its dots are that part's; the picture it was cut from has not changed.
	const image = figure(page).locator('.pm-figure-frame > img');
	await expect(image).toHaveJSProperty('naturalWidth', 240);
	await expect(image).toHaveJSProperty('naturalHeight', 140);
	const same = await page.evaluate(async (base) => {
		const dots = async (name: string, x: number) => {
			const bitmap = await createImageBitmap(await (await fetch(`${base}/${name}`)).blob());
			const canvas = Object.assign(document.createElement('canvas'), { width: 240, height: 140 });
			const pen = canvas.getContext('2d')!;
			pen.drawImage(bitmap, -x, 0);
			return pen.getImageData(0, 0, 240, 140).data.join();
		};
		return (await dots('my_plot.png', 120)) === (await dots('my_plot-crop.png', 0));
	}, `/api/retainnote/articles/${slug}/files/img`);
	expect(same).toBe(true);
	expect(Buffer.from(await (await page.request.get(`/api/retainnote/articles/${slug}/files/img/my_plot.png`)).body()).equals(PLOT)).toBe(true);

	// One step back, one forward.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(image).toHaveAttribute('data-path', './img/my_plot.png');
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(image).toHaveAttribute('data-path', './img/my_plot-crop.png');

	// Again: the whole of it, with the part it is.
	await startCrop(page);
	await expect(size(page)).toHaveText('240 × 140');
	await figure(page).getByRole('button', { name: '还原' }).click();
	await expect(size(page)).toHaveText('480 × 280');
	await figure(page).getByRole('button', { name: '完成' }).click();
	await saved(page).toContain('![势能面](./img/my_plot.png){width=60% align=left}\n');

	// From the menu too.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(image).toHaveAttribute('data-path', './img/my_plot-crop.png');
	await figure(page).hover();
	await tool(page, 'more').click();
	await inMenu(page, 'figure-uncrop').click();
	await expect(image).toHaveAttribute('data-path', './img/my_plot.png');
	expect(fixtureHas('img/my_plot-crop.png')).toBe(true);
});

test('cropped with the keys: Tab to an edge, the arrows, ↩; Esc leaves it as it was', async ({ page }) => {
	await open(page, '![my_plot](./img/my_plot.png)');
	const before = savedMarkdown();
	await startCrop(page);
	await page.keyboard.press('Tab');
	const left = figure(page).getByRole('slider', { name: '左边' });
	await expect(left).toBeFocused();
	for (let at = 0; at < 6; at += 1) await page.keyboard.press('Shift+ArrowRight');
	await expect(left).toHaveAttribute('aria-valuenow', '60');
	await expect(size(page)).toHaveText('420 × 280');
	// The box itself: moved back to the picture's edge, not past it.
	await page.keyboard.press('Shift+Tab');
	for (let at = 0; at < 8; at += 1) await page.keyboard.press('Shift+ArrowLeft');
	await expect(left).toHaveAttribute('aria-valuenow', '0');
	await page.keyboard.press('Escape');
	await expect(figure(page).locator('.pm-figure-crop')).toHaveCount(0);
	await expect(figure(page)).toHaveClass(/is-selected/u);
	expect(savedMarkdown()).toBe(before);
	expect(fixtureHas('img/my_plot-crop.png')).toBe(false);

	await startCrop(page);
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.press('Enter');
	await expect(figure(page)).not.toHaveClass(/is-cropping/u);
	// Words that only named the file do not turn into a caption.
	await saved(page).toContain('![my_plot-crop](./img/my_plot-crop.png){original="./img/my_plot.png" crop=10,0,470,280}');
	await expect(figure(page).locator('.pm-figure-caption')).toHaveValue('');
	// Selected as before: ↩ goes on under it.
	await page.keyboard.press('Enter');
	await page.keyboard.type('接着写');
	await saved(page).toContain('crop=10,0,470,280}\n\n接着写\n');
});

test('a picture that did not get saved: said so, still being cropped', async ({ page }) => {
	await open(page, '![势能面](./img/my_plot.png)');
	await page.route(/\/files\?|\/upload/u, (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()));
	await startCrop(page);
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.press('Enter');
	await expect(page.getByText('没能保存裁剪后的图片')).toBeVisible();
	await expect(figure(page).locator('.pm-figure-crop')).toHaveCount(1);
	await expect(figure(page).getByRole('button', { name: '完成' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(figure(page).locator('.pm-figure-frame > img')).toHaveAttribute('data-path', './img/my_plot.png');
});

test('no 裁剪 for what cannot be cut: a drawing, a GIF, one from the web, one that is gone', async ({ page }) => {
	resetFixture();
	writeFixtureFile('img/a.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>');
	writeFixtureFile('img/b.gif', Buffer.from('R0lGODlhAgACAIAAAAAAAP///ywAAAAAAgACAAACAoRRADs=', 'base64'));
	writeFixtureFile('img/my_plot.png', PLOT);
	await page.route('https://pictures.example/**', (route) => route.fulfill({ contentType: 'image/png', body: PLOT }));
	appendToFixture('\n![甲](./img/my_plot.png)\n\n![乙](./img/a.svg)\n\n![丙](./img/b.gif)\n\n![丁](https://pictures.example/a.png)\n\n![戊](./img/gone.png)\n');
	await openRetainNote(page);
	const all = editor(page).locator('.pm-figure');
	await expect(all).toHaveCount(5);
	for (const [index, can] of [true, false, false, false, false].entries()) {
		await all.nth(index).scrollIntoViewIfNeeded();
		await expect(all.nth(index).locator('.pm-figure-frame > img')).toHaveJSProperty('complete', true);
		await expect(all.nth(index).locator('.pm-figure-frame > img')).toHaveAttribute('src', /./u);
		await all.nth(index).hover();
		await expect(all.nth(index).locator('[data-figure-tool="crop"]')).toBeVisible({ visible: can });
	}
});

test('替代文字: written beside the caption, whatever is in it, and read back; Esc keeps the old, empty takes it off', async ({ page }) => {
	await open(page, '![势能面](./img/my_plot.png){width=60%}');
	const image = figure(page).locator('.pm-figure-frame > img');
	await expect(image).toHaveAttribute('alt', '势能面');
	const words = '曲线 "A" 从 0 到 {x}，*注意* a_b 见 https://x.cn/a_b 和 $y$ <b> `c` [d] ==e== a@b.cn';
	const edit = async () => {
		await figure(page).hover();
		await tool(page, 'more').click();
		await inMenu(page, 'figure-alt').click();
		await expect(figure(page).getByRole('textbox', { name: '替代文字' })).toBeFocused();
	};
	await edit();
	await page.keyboard.insertText(words);
	await page.keyboard.press('Enter');
	await expect(figure(page).locator('.pm-figure-alt')).toHaveCount(0);
	await expect(figure(page)).toHaveClass(/is-selected/u);
	await expect(image).toHaveAttribute('alt', words);
	await expect(figure(page).locator('.pm-figure-caption')).toHaveValue('势能面');
	await saved(page).toContain('![势能面](./img/my_plot.png){width=60% alt=');

	// Opened again: still a figure, the same words.
	await page.reload();
	await figure(page).scrollIntoViewIfNeeded();
	await expect(image).toHaveAttribute('alt', words);
	await expect(figure(page).locator('.pm-figure-caption')).toHaveValue('势能面');

	await edit();
	await expect(figure(page).getByRole('textbox', { name: '替代文字' })).toHaveValue(words);
	await page.keyboard.insertText('别的');
	await page.keyboard.press('Escape');
	await expect(image).toHaveAttribute('alt', words);
	await edit();
	await page.keyboard.press('Delete');
	await page.keyboard.press('Enter');
	await expect(image).toHaveAttribute('alt', '势能面');
	await saved(page).toContain('![势能面](./img/my_plot.png){width=60%}\n');
});

test('a width bar only pressed changes nothing; a small picture pulled out is as wide as the column; Esc lets go', async ({ page }) => {
	await open(page, '![势能面](./img/my_plot.png){width=47%}');
	const press = async () => {
		await figure(page).hover();
		const grip = (await figure(page).locator('.pm-figure-handle.is-right').boundingBox())!;
		await page.mouse.move(grip.x + 3, grip.y + 10);
		await page.mouse.down();
		return grip;
	};
	await press();
	await page.mouse.up();
	expect(await figure(page).evaluate((element) => (element as HTMLElement).style.getPropertyValue('--figure-width'))).toBe('47%');
	const grip = await press();
	await page.mouse.move(grip.x + 100, grip.y + 10, { steps: 4 });
	await page.keyboard.press('Escape');
	await page.mouse.up();
	expect(await figure(page).evaluate((element) => (element as HTMLElement).style.getPropertyValue('--figure-width'))).toBe('47%');
	await press();
	await page.mouse.move(grip.x + 600, grip.y + 10, { steps: 4 });
	await page.mouse.up();
	await saved(page).toContain('![势能面](./img/my_plot.png){width=100%}');
});
