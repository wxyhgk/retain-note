import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, writeFixtureFile } from './retainnote.ts';

// A picture's tools, as Notion's (figure-block.ts): over it when pointed at — where it sits, its caption,
// larger, a file of it, and ⋯ its block's menu (another picture, away); its width dragged at either edge. A file card's long name on one line.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(() => resetFixture());

test('a picture: to the left and back to the middle, its caption written, shown large, another put in, taken away', async ({ page }) => {
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n![能量图](./img/plot.png){width=60%}\n\n之后的段落。\n');
	await openRetainNote(page);
	const figure = editor(page).locator('.pm-figure');
	await figure.hover();
	const tool = (name: string) => figure.locator(`[data-figure-tool="${name}"]`);
	await expect(tool('center')).toHaveAttribute('aria-pressed', 'true');

	await tool('left').click();
	await expect(figure).toHaveAttribute('data-align', 'left');
	await expect(tool('left')).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toContain('![能量图](./img/plot.png){width=60% align=left}');
	await figure.hover();
	await tool('center').click();
	await expect(figure).not.toHaveAttribute('data-align', /./u);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toContain('![能量图](./img/plot.png){width=60%}\n');

	// Its caption: the keys in it.
	await figure.hover();
	await tool('caption').click();
	await expect(figure.locator('.pm-figure-caption')).toBeFocused();
	await page.keyboard.press('Escape');

	// Large: over everything, gone with Esc.
	await figure.hover();
	await tool('large').click();
	const large = page.locator('.pm-figure-large');
	await expect(large.locator('img')).toHaveAttribute('src', /\/files\/img\/plot\.png$/u);
	await page.keyboard.press('Escape');
	await expect(large).toHaveCount(0);

	// Another picture: put in the page's img/, shown here, its width and caption kept.
	await figure.hover();
	const inMenu = (key: string) => page.locator(`.milkdown-block-menu[data-show="true"] [data-key="${key}"]`);
	const download = page.waitForEvent('download');
	await tool('download').click();
	expect((await download).suggestedFilename()).toBe('plot.png');
	await tool('more').click();
	const chooser = page.waitForEvent('filechooser');
	await inMenu('figure-replace').click();
	await (await chooser).setFiles({ name: 'new plot.png', mimeType: 'image/png', buffer: PNG });
	await expect(figure.locator('img')).toHaveAttribute('data-path', './img/new-plot.png');
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toMatch(/!\[能量图\]\(\.\/img\/new-plot\.png\)\{width=60%\}/u);

	// As wide as it is again.
	await figure.hover();
	await tool('more').click();
	await inMenu('figure-width').click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toMatch(/!\[能量图\]\(\.\/img\/new-plot\.png\)\n/u);

	// Away.
	await figure.hover();
	await tool('more').click();
	await inMenu('delete').click();
	await expect(editor(page).locator('.pm-figure')).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).not.toContain('能量图');
	expect(savedMarkdown()).toContain('之后的段落。');
});

test('a file with a long name: its card one line, the name cut with …, what it is and how large still at its right', async ({ page }) => {
	const name = '04Exploring_the_Photonic_Superiority_Powerful_Computational_Expressiveness_and_Trainability_in_Optical_Computing.pdf';
	writeFixtureFile(`assets/${name}`, Buffer.alloc(2048));
	appendToFixture(`\n[${name}](./assets/${name})\n`);
	await openRetainNote(page);
	const card = editor(page).locator('p.pm-file-card');
	await expect(card).toHaveAttribute('title', name);
	const [cardBox, metaBox, link] = await Promise.all([card.boundingBox(), card.locator('.pm-file-card-meta').boundingBox(), card.locator('a').evaluate((a) => ({ height: a.getBoundingClientRect().height, cut: a.scrollWidth > a.clientWidth }))]);
	expect(metaBox!.x + metaBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
	expect(link.cut).toBe(true);
	expect(link.height).toBeLessThan(32);
	// Nothing wider than the page: no scrolling sideways.
	expect(await page.locator('.editor-scroll').evaluate((scroller) => scroller.scrollWidth <= scroller.clientWidth)).toBe(true);
});
