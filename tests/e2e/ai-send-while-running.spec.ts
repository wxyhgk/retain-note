import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// While it works, something typed: the round button sends it (插话, or said once it is done), it does not stop the turn
// (it did: the round button was ■ whatever was typed, and pressed to send, it stopped what went on). ■ beside it stops.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

test.beforeEach(() => resetFixture());

test('at work, words typed: the round button sends them and the turn goes on; the small ■ beside it stops', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('一直想');
	await input(page).press('Enter');
	const send = pane(page).locator('.ai-send');
	// Nothing typed: the round button is ■.
	await expect(send).toHaveAttribute('aria-label', '停下');
	await expect(pane(page).locator('.ai-stop-small')).toHaveCount(0);
	// Typed: it sends; ■ beside it.
	await input(page).fill('顺便看一下收敛');
	await expect(send).not.toHaveAttribute('aria-label', '停下');
	await expect(pane(page).locator('.ai-stop-small')).toBeVisible();
	await send.click();
	// Sent (as 插话, or queued for after), the input emptied; what it does goes on.
	await expect(input(page)).toHaveText('');
	await expect(pane(page).getByText('顺便看一下收敛').first()).toBeVisible();
	await page.waitForTimeout(1000);
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
	await expect(send).toHaveAttribute('aria-label', '停下');
	// The ■: stopped.
	await send.click();
	await expect(pane(page).locator('.ai-stop').last()).toContainText('已停止');
});
