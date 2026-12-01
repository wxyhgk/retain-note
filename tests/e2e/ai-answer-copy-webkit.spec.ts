import { existsSync } from 'node:fs';

import { expect, test, webkit, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// What is copied of an AI's answer, in WebKit (the Mac app's): a formula by its button, a block by its handle's menu,
// words selected by the bar's 复制 (each a copy of its own, execCommand: WebKit takes it in the click). ai-answer-copy.spec.ts
// has the rest.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');
test.beforeEach(() => resetFixture());

const pane = (page: Page) => page.locator('#side-ai');
const answer = (page: Page) => pane(page).locator('.ai-answer').last();

/** Asked (the stand-in AI answers as fake-acp.mjs says), its answer whole. */
async function ask(page: Page, words: string, ends: string): Promise<void> {
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill(words);
	await input.press('Enter');
	await expect(answer(page)).toContainText(ends);
	await expect(pane(page).getByRole('button', { name: '发送' })).toBeVisible();
}

/**
 * What a copy put on the clipboard (every kind it wrote), however it was made: `act` makes it. Read as it is written
 * (the clipboard of an event is not to be read once the event is over, and a copy of its own is not seen by others).
 */
async function copiedBy(page: Page, act: () => Promise<void>): Promise<Record<string, string>> {
	await page.evaluate(() => {
		const holder = window as { taken?: Record<string, string> | null; taking?: boolean };
		holder.taken = null;
		if (!holder.taking) {
			holder.taking = true;
			const set = DataTransfer.prototype.setData;
			DataTransfer.prototype.setData = function (type: string, value: string) {
				if (holder.taken) holder.taken[type] = value;
				return set.call(this, type, value);
			};
		}
		window.addEventListener('copy', () => (holder.taken = {}), { capture: true, once: true });
	});
	await act();
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	await page.waitForTimeout(100);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

const OWN = 'application/x-retainnote-blocks+json';

test('in WebKit: a formula’s button, a block’s 复制, the selection bar’s 复制 each copy, the RetainNote’s own kind too', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await ask(page, '代码', 'E = mc');
	const display = answer(page).locator('.ai-math-display').first();
	await display.hover();
	const button = page.locator('.ai-math-copy');
	let data = await copiedBy(page, () => button.click());
	expect(data['text/plain']).toBe('$$\nE = mc^2\n$$');
	expect(JSON.parse(data[OWN]!).markdown).toBe('$$\nE = mc^2\n$$');
	await expect(button).toHaveAttribute('aria-label', '已复制');

	const block = answer(page).locator('.ai-block').first();
	await block.hover();
	await block.locator('.ai-block-handle').click();
	data = await copiedBy(page, () => page.getByRole('menuitem', { name: '复制' }).click());
	expect(data['text/plain']).toBe('```python\nprint(1)\n```');

	await page.evaluate(() => {
		const said = [...document.querySelectorAll('#side-ai .ai-answer .ai-message')].at(-1)!;
		const paragraph = [...said.querySelectorAll('p')].find((p) => p.textContent?.includes('行内'))!;
		const range = document.createRange();
		range.selectNodeContents(paragraph);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	data = await copiedBy(page, () => page.locator('.ai-selection-bar .ai-selection-copy').click());
	expect(data['text/plain']).toBe('行内 $a+b$ 和');
});
