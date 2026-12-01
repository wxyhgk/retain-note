import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// A long turn opened again from its capsule (执行过程 N 步 · …): scrolled down through its steps, the capsule stays at
// the top of the conversation (sticky), so it can be folded from where one is reading; not see-through.

const pane = (page: Page) => page.locator('#side-ai');

test.beforeEach(() => resetFixture());

test('a long turn’s capsule stays at the top while its steps are scrolled through, and folds it from there', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 560 });
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill('压测短');
	await input.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText('这一部分说明计算的做法和结果', { timeout: 60_000 });
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 60_000 });
	await expect(pane(page).locator('.activity-reply.is-live')).toHaveCount(0);
	const reply = pane(page).locator('.activity-reply').last();
	const label = reply.locator('.activity-capsule-label');
	await label.click();
	await expect(label).toHaveAttribute('aria-expanded', 'true');
	const transcript = pane(page).locator('.ai-transcript');
	const steps = reply.locator('.activity-timeline > .activity-item');
	expect(await steps.count()).toBeGreaterThan(6);
	// The middle of its steps at the top of the conversation.
	await steps.nth(Math.floor((await steps.count()) / 2)).evaluate((node) => node.scrollIntoView({ block: 'start' }));
	await page.waitForTimeout(200);
	const top = (await transcript.boundingBox())!.y;
	const capsule = (await reply.locator('.activity-capsule').boundingBox())!;
	expect(capsule.y - top).toBeGreaterThanOrEqual(0);
	expect(capsule.y - top).toBeLessThan(24);
	// Not see-through: what is under it is covered (its background is not transparent).
	expect(await reply.locator('.activity-capsule').evaluate((node) => getComputedStyle(node).backgroundImage)).toContain('gradient');
	await label.click();
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
});
