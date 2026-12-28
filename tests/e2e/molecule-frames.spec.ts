import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, savedMarkdown, editor, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

// A trajectory (an XYZ of several frames) has 播放 and a slider under it; one structure has neither.

/** Hydrogen leaving a water, `count` frames of it, each with its energy. */
const trajectory = (count: number) => Array.from({ length: count }, (_, at) => `3\nenergy: ${(-76 - at / 1000).toFixed(3)} xtb: 6.6\nO 0 0 0\nH 0.76 0.59 0\nH ${(-0.76 - (at / count) * 3).toFixed(4)} 0.59 0\n`).join('');

const shots = process.env.MOLECULE_SHOTS;
async function shoot(figure: Locator, name: string): Promise<void> {
	if (!shots) return;
	mkdirSync(shots, { recursive: true });
	await figure.screenshot({ path: join(shots, `${name}.png`) });
}
const pixels = (figure: Locator) => figure.locator('.chem-stage canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
const parts = (page: Page) => {
	const figure = editor(page).locator('.chem-viewer').last();
	return { figure, play: figure.locator('.chem-frames button'), scrub: figure.getByRole('slider', { name: '结构帧' }), at: figure.locator('.chem-frames-at'), says: figure.locator('.chem-frames-says') };
};

test.beforeEach(() => resetFixture());

test('a trajectory is played, stopped and dragged through; the article is not changed', async ({ page }) => {
	writeFixtureFile('assets/path.xyz', trajectory(30));
	appendToFixture('\n```xyz\n@file ./assets/path.xyz\n```\n');
	await openRetainNote(page);
	const before = savedMarkdown();
	const { figure, play, scrub, at, says } = parts(page);
	await figure.scrollIntoViewIfNeeded();
	await expect(play).toHaveText('播放');
	await expect(at).toHaveText('第 1 / 30 帧');
	await expect(says).toHaveText('energy: -76.000 xtb: 6.6');
	const first = await pixels(figure);
	await shoot(figure, 'light');

	await play.click();
	await expect(play).toHaveText('暂停');
	await expect(at).not.toHaveText('第 1 / 30 帧');
	await play.click();
	await expect(play).toHaveText('播放');
	const stopped = await at.textContent();
	await page.waitForTimeout(500);
	await expect(at).toHaveText(stopped!);
	expect(await pixels(figure)).not.toBe(first);

	const box = (await scrub.boundingBox())!;
	await page.mouse.move(box.x + 8, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
	await page.mouse.up();
	await expect(at).toHaveText('第 30 / 30 帧');
	await expect(says).toHaveText('energy: -76.029 xtb: 6.6');
	await scrub.press('ArrowLeft');
	await expect(at).toHaveText('第 29 / 30 帧');
	await scrub.press('End');

	// At its end, 播放 begins again; then it stops by itself there.
	await play.click();
	await expect(play).toHaveText('暂停');
	await expect(scrub).not.toHaveValue('30');
	await expect(at).toHaveText('第 30 / 30 帧', { timeout: 10_000 });
	await expect(play).toHaveText('播放');
	await page.evaluate(() => {
		document.documentElement.dataset.theme = 'dark';
		window.dispatchEvent(new Event('themechange'));
	});
	await page.waitForTimeout(200);
	await shoot(figure, 'dark');
	expect(savedMarkdown()).toBe(before);
});

test('written in the block it plays too; one structure has nothing to play', async ({ page }) => {
	appendToFixture(`\n\`\`\`xyz\n${trajectory(1)}\`\`\`\n\n\`\`\`xyz\n${trajectory(3)}\`\`\`\n`);
	await openRetainNote(page);
	const { figure, play, at } = parts(page);
	await figure.scrollIntoViewIfNeeded();
	await expect(play).toBeVisible();
	const single = editor(page).locator('.chem-viewer').nth(-2);
	await expect(single.locator('canvas')).toBeVisible();
	await expect(single.locator('.chem-frames')).toHaveCount(0);
	await play.click();
	await expect(at).toHaveText('第 3 / 3 帧');
});

test('a trajectory of thousands of frames is played in about twenty seconds', async ({ page }) => {
	writeFixtureFile('assets/long.xyz', trajectory(4000));
	appendToFixture('\n```xyz\n@file ./assets/long.xyz\n```\n');
	await page.setViewportSize({ width: 420, height: 800 });
	await openRetainNote(page);
	const { figure, play, scrub, at } = parts(page);
	await figure.scrollIntoViewIfNeeded();
	await expect(at).toHaveText('第 1 / 4000 帧');
	await shoot(figure, 'narrow');
	await play.click();
	await page.waitForTimeout(2000);
	await play.click();
	const reached = Number(await scrub.inputValue());
	expect(reached).toBeGreaterThan(200);
	expect(reached).toBeLessThan(900);
});
