import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * The movement shared for CSS (common/motion.css, design.css's tokens): what a resting pointer brings out waits for it,
 * then comes in; a control gives under the pointer. The AI panel is the first to use it.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

test.beforeEach(() => resetFixture());

test('what a resting pointer brings out waits for it, and the send gives under the pointer', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('你好');
	await input(page).press('Enter');
	const said = pane(page).locator('.ai-user').last();
	await expect(said.locator('.ai-bubble')).toHaveText('你好');

	const actions = said.locator('.ai-user-actions');
	// Out of the way until the pointer rests on what was said; then in, after a moment (a pass would not flash it).
	await expect(actions).toHaveCSS('opacity', '0');
	await said.locator('.ai-bubble').hover();
	await expect(actions).toHaveCSS('opacity', '1');
	expect(await actions.evaluate((node) => getComputedStyle(node).transitionDelay)).toContain('0.1s');

	const send = pane(page).locator('.ai-send');
	await expect(send).toHaveAttribute('data-motion-press', '');
	// Down quickly, back over the spring.
	expect(await send.evaluate((node) => getComputedStyle(node).transitionDuration)).toContain('0.45s');
});
