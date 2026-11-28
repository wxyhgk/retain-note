import { expect, test } from '@playwright/test';

import { openRetainNote, openSettings, resetFixture } from './retainnote.ts';

const TAB = '#side-tab-own-web-browser';

type BrowserAction = { kind: string; url?: string; bounds?: { x: number; width: number } | null };

test.beforeEach(() => resetFixture());

test('the browser tab requires the native desktop command', async ({ page }) => {
	await openRetainNote(page);
	await expect(page.locator(TAB)).toHaveCount(0);
});

test('the native browser opens the address and yields to other panes and dialogs', async ({ page }) => {
	await page.addInitScript(() => {
		const actions: BrowserAction[] = [];
		let url: string | null = null;
		Object.assign(window, {
			browserActions: actions,
			__TAURI_INTERNALS__: {
				async invoke(command: string, { action }: { action: BrowserAction }) {
					if (command !== 'sidebar_browser') throw new Error('Unknown command');
					actions.push(action);
					if (action.kind === 'navigate') {
						url = new URL(action.url!).href;
						window.dispatchEvent(new CustomEvent('retainnote-browser-url', { detail: url }));
					}
					return { url };
				},
			},
		});
	});
	const readActions = () => page.evaluate(() => (window as Window & { browserActions?: BrowserAction[] }).browserActions ?? []);
	const placement = async () => (await readActions()).filter((action) => action.kind === 'place').at(-1)?.bounds;
	await openRetainNote(page);
	const tab = page.locator(TAB);
	await expect(tab).toHaveAttribute('aria-selected', 'false');
	await tab.click();
	const address = page.locator('#side-own-web-browser input');
	await address.fill('example.org');
	await address.press('Enter');
	await expect.poll(readActions).toContainEqual(expect.objectContaining({ kind: 'navigate', url: 'https://example.org' }));
	await expect(address).toHaveValue('https://example.org/');
	await expect.poll(placement).toEqual(expect.objectContaining({ width: expect.any(Number) }));

	const before = (await placement())!.width;
	await page.locator('.side-panel-resizer').press('ArrowLeft');
	await expect.poll(async () => (await placement())?.width).toBeGreaterThan(before + 20);
	await page.locator('#side-tab-files').click();
	await expect.poll(placement).toBeNull();
	await tab.click();
	await expect.poll(placement).toEqual(expect.objectContaining({ width: expect.any(Number) }));

	await openSettings(page, 'theme');
	await expect.poll(placement).toBeNull();
	await page.keyboard.press('Escape');
	await expect.poll(placement).toEqual(expect.objectContaining({ width: expect.any(Number) }));
});
