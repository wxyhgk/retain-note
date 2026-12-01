import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// A thought over, the answer being written after it (nothing between): the thought is done, so its row says 思考 (not
// 正在思考) and its window of latest lines is gone, folded — not left open till the whole turn ends because it was the
// last row of the timeline (the answer is not one of its rows).

const pane = (page: Page) => page.locator('#side-ai');

test.beforeEach(() => resetFixture());

test('the answer begun after a thought: the thought folded, no longer 正在思考', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill('想完再答');
	await input.press('Enter');
	// The answer coming (the turn still going on).
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 3 句回答', { timeout: 30_000 });
	await expect(pane(page).locator('.activity-reply.is-live')).toBeVisible();
	const thought = pane(page).locator('.ai-thought');
	await expect(thought.locator('.activity-verb')).toHaveText('思考');
	await expect(pane(page).locator('.ai-thinking')).toHaveCount(0);
	await expect(thought).not.toHaveClass(/is-going/u);
	// Done: the whole of its work folded to its capsule at once (the author's call), the answer left; opened again from
	// the capsule.
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 30 句回答', { timeout: 30_000 });
	await expect(pane(page).locator('.activity-reply.is-live')).toHaveCount(0);
	const reply = pane(page).locator('.activity-reply').last();
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(reply.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await reply.locator('.activity-capsule-label').click();
	await expect(reply.locator('.activity-timeline .ai-thought')).toHaveCount(1);
});
