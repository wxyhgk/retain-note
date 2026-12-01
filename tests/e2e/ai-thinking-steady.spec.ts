import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// The window of a thought being written (ThinkingWindow.tsx), its row folded: drawn once and kept while the thought
// grows, not taken away and drawn again at each bit of it (it did: the row's `last` compared the item by object, each
// bit a new object, so it blinked, unfolding from nothing each time).

const pane = (page: Page) => page.locator('#side-ai');

test.beforeEach(() => resetFixture());

test('a thought being written: its window drawn once, kept as the thought grows', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await page.evaluate(() => {
		const seen = { added: 0, removed: 0 };
		(window as unknown as { seen: typeof seen }).seen = seen;
		const isWindow = (node: Node) => node instanceof HTMLElement && (node.matches('.ai-thinking') || node.querySelector('.ai-thinking') !== null);
		new MutationObserver((records) => {
			for (const record of records) {
				for (const node of record.addedNodes) if (isWindow(node)) seen.added += 1;
				for (const node of record.removedNodes) if (isWindow(node)) seen.removed += 1;
			}
		}).observe(document.querySelector('#side-ai')!, { subtree: true, childList: true });
	});
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill('一直想');
	await input.press('Enter');
	// All twelve bits of the thought in.
	await expect(pane(page).locator('.ai-thinking-text')).toContainText('第 12 步', { timeout: 30_000 });
	await expect(pane(page).locator('.ai-thinking')).toHaveAttribute('data-shown', 'true');
	const seen = await page.evaluate(() => (window as unknown as { seen: { added: number; removed: number } }).seen);
	expect(seen).toEqual({ added: 1, removed: 0 });
	// Stopped (the send button is the stop button while it works): the fake AI thinks on till it is.
	await pane(page).locator('.ai-send').click();
	await expect(pane(page).locator('.ai-stop').last()).toContainText('已停止');
});
