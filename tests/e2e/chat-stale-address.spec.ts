import { expect, test } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// An address naming a conversation no longer there (?chat=…): one begun and never spoken in, gone with the server's
// restart (only conversations spoken in are kept), or one deleted. Reloaded, the page opens a new conversation, the
// address following it, with no 「找不到这个对话」 and no 「设置 › AI」 under the input: there is nothing to set up.

test.beforeEach(() => resetFixture());

test('reloaded on a conversation not there: a new one, no error, the address following it', async ({ page }) => {
	await openRetainNote(page);
	await page.goto(page.url().replace(/\?.*$/, '') + '?chat=chat-19990101-000000-gone');
	const panel = page.locator('#chat-view');
	await expect(panel.locator('.ai-composer')).toBeVisible({ timeout: 30_000 });
	// A new one begun instead: in the address once it is there.
	await expect.poll(() => new URL(page.url()).searchParams.get('chat'), { timeout: 30_000 }).toMatch(/^chat-(?!19990101-000000-gone)/);
	await expect(page.locator('.ai-welcome')).toBeVisible();
	await expect(page.locator('.ai-status')).not.toContainText('找不到这个对话');
	await expect(page.locator('.ai-status.is-error')).toHaveCount(0);
	await expect(page.locator('.ai-status .ai-status-fix')).toHaveCount(0);
});

test('the server away: said plainly, no 「设置 › AI」 for it', async ({ page }) => {
	await openRetainNote(page);
	// The list, and the conversation asked for by its id: neither reached.
	await page.route(/\/api\/retainnote\/conversations(\/[^/]+\/summary)?(\?.*)?$/u, (route) => route.abort());
	await page.goto(page.url().replace(/\?.*$/, '') + '?chat=chat-19990101-000000-gone');
	await expect(page.locator('.ai-status.is-error')).toBeVisible({ timeout: 30_000 });
	await expect(page.locator('.ai-status .ai-status-fix')).toHaveCount(0);
});
