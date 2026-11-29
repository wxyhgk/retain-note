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

test('attaches the browser selection to the AI draft without submitting it', async ({ page }) => {
	await page.addInitScript(() => {
		let url: string | null = null;
		let selection = '';
		Object.assign(window, {
			setBrowserSelection(text: string) { selection = text; },
			__TAURI_INTERNALS__: {
				async invoke(command: string, args?: { action: BrowserAction }) {
					if (command === 'sidebar_browser_selection') return selection;
					if (command !== 'sidebar_browser') throw new Error('Unknown command');
					if (args?.action.kind === 'navigate') {
						url = new URL(args.action.url!).href;
						window.dispatchEvent(new CustomEvent('retainnote-browser-url', { detail: url }));
					}
					return { url, selection_available: true };
				},
			},
		});
	});
	const prompts: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().endsWith('/prompt')) prompts.push(request.url());
	});
	await openRetainNote(page);
	await page.locator(TAB).click();
	const address = page.locator('#side-own-web-browser input');
	await address.fill('example.org');
	await address.press('Enter');
	const share = page.getByRole('button', { name: '把网页选区附到 AI 草稿' });
	await share.click();
	await expect(page.getByRole('alert')).toHaveText('请先在网页中选中文字');

	const excerpt = 'A selected sentence from the browser.';
	await page.evaluate((text) => (window as Window & { setBrowserSelection?(text: string): void }).setBrowserSelection?.(text), excerpt);
	await share.click();
	await expect(page.locator('.ai-composer .ai-paste-chip')).toHaveAttribute('title', excerpt);
	expect(prompts).toEqual([]);
});
