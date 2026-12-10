import { expect, test, type Page } from '@playwright/test';

import { openRetainNote } from './retainnote.ts';

// The seasonal layers on the composer's two-layer card (docs/plans/ai-input-seasonal.md):
// the snow canvas over the outer card's top edge and the frost canvas under the inner
// box's words, both gated to the winter window (December, mocked here so the test runs
// any month) and the 外观 seasonal switch.

const pane = (page: Page) => page.locator('#side-ai');
const box = (page: Page) => pane(page).locator('.ai-composer-box');
const snow = (page: Page) => pane(page).locator('[data-testid="ai-seasonal-snow"] canvas');
const frost = (page: Page) => pane(page).locator('[data-testid="ai-seasonal-frost"]');

/** How much has actually been painted on a canvas (non-transparent pixels). */
const painted = (canvas: ReturnType<Page['locator']>) => canvas.evaluate((element: HTMLCanvasElement) => {
	const ctx = element.getContext('2d');
	if (!ctx || !element.width || !element.height) return 0;
	const data = ctx.getImageData(0, 0, element.width, element.height).data;
	let count = 0;
	for (let i = 3; i < data.length; i += 4) if (data[i] > 8) count++;
	return count;
});

async function openAi(page: Page): Promise<void> {
	await page.clock.install({ time: new Date(2026, 11, 10), shouldAdvanceTime: true });
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

test('in December the snow ridge and the corner frost are drawn on the two-layer card', async ({ page }) => {
	await openAi(page);
	// The structure: context chips on the outer layer, the editor in the inner box.
	await expect(box(page).locator('.ai-composer-outer-top .ai-article-chip')).toBeVisible();
	await expect(box(page).locator('.ai-composer-inner .ai-input')).toBeVisible();
	// Both canvases painted something (snow on the outer card's edge, frost in the inner corners).
	await expect.poll(() => painted(snow(page))).toBeGreaterThan(50);
	await expect.poll(() => painted(frost(page))).toBeGreaterThan(50);
	// A screenshot for the record (the whole panel: the snow sits above the card, outside its bounds).
	await pane(page).screenshot({ path: 'test-results/ai-seasonal-composer.png' });
});

test('hovering over the snow field shows 藏起雪景, and it turns the layers off', async ({ page }) => {
	await openAi(page);
	await expect(snow(page)).toBeVisible();
	const edge = (await box(page).boundingBox())!;
	await page.mouse.move(edge.x + edge.width / 2, edge.y - 40);
	await expect(pane(page).getByRole('button', { name: '隐藏季节动效' })).toHaveClass(/is-show/u);
	await pane(page).getByRole('button', { name: '隐藏季节动效' }).click();
	await expect(snow(page)).toHaveCount(0);
	await expect(frost(page)).toHaveCount(0);
});
