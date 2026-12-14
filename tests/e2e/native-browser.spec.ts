import { expect, test } from '@playwright/test';

import { openRetainNote, openSettings, resetFixture } from './retainnote.ts';

const TAB = '#side-tab-own-web-browser';

type BrowserAction = { kind: string; url?: string; bounds?: { x: number; width: number } | null };

test.beforeEach(() => resetFixture());

// 内置浏览器面板先下线（registerNativeBrowser 不注册）：整文件跳过，恢复浏览器时删掉这段。
test.beforeAll(({ }, testInfo) => {
	testInfo.skip(true, '内置浏览器面板已下线，恢复后删掉这段跳过');
});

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

test('the Electron browser manages tabs, shares selection and yields its native view to overlays', async ({ page }) => {
	await page.addInitScript(() => {
		const tabs = [{ id: 'tab-1', title: 'Start page', url: '', active: true }];
		let nextId = 2;
		let selection = 'A sentence selected in the shared browser.';
		const bounds = new Map<string, unknown>();
		const record = (kind: string, ...args: unknown[]) => {
			((window as Window & { browserActions?: unknown[] }).browserActions ??= []).push({ kind, args });
		};
		Object.assign(window, {
			browserActions: [],
			setBrowserSelection(text: string) { selection = text; },
			retainNoteDesktop: {
				platform: 'electron',
				reviewToken: 'test-review-token',
				window: { async close() {}, async setZoom() { return 1; }, async notify() {} },
				browser: {
					async listTabs() { return tabs.map((tab) => ({ ...tab })); },
					async createTab(url = '') {
						const id = 'tab-' + nextId++;
						tabs.forEach((tab) => { tab.active = false; });
						tabs.push({ id, title: 'New tab', url, active: true });
						record('create', id, url);
						return id;
					},
					async selectTab(id: string) { tabs.forEach((tab) => { tab.active = tab.id === id; }); record('select', id); },
					async navigate(id: string, url: string) { const tab = tabs.find((entry) => entry.id === id)!; tab.url = new URL(url).href; tab.title = 'Example'; record('navigate', id, tab.url); },
					async setBounds(id: string, value: unknown) { bounds.set(id, value); record('bounds', id, value); },
					async history(id: string, action: string) { record('history', id, action); },
					async action() { return {}; },
					async snapshot() { return { url: '', title: '', tree: '' }; },
					async screenshot() { return { mediaType: 'image/png', data: '' }; },
					async selection() { return selection; },
					async closeTab(id: string) { const index = tabs.findIndex((entry) => entry.id === id); tabs.splice(index, 1); if (tabs[0]) tabs[0].active = true; record('close', id); },
				},
			},
		});
	});
	const actions = () => page.evaluate(() => (window as Window & { browserActions?: Array<{ kind: string; args: unknown[] }> }).browserActions ?? []);
	await openRetainNote(page);
	await page.locator(TAB).click();
	await expect(page.getByRole('combobox', { name: '浏览器标签' })).toHaveValue('tab-1');
	const add = page.getByRole('button', { name: '新建标签' });
	await add.click();
	await expect(page.getByRole('combobox', { name: '浏览器标签' })).toHaveValue('tab-2');
	const address = page.locator('#side-own-web-browser input');
	await address.fill('example.org');
	await address.press('Enter');
	await expect.poll(actions).toContainEqual(expect.objectContaining({ kind: 'navigate', args: ['tab-2', 'https://example.org/'] }));
	await expect(address).toHaveValue('https://example.org/');
	await expect.poll(actions).toContainEqual(expect.objectContaining({ kind: 'bounds', args: ['tab-2', expect.objectContaining({ width: expect.any(Number) })] }));
	const share = page.getByRole('button', { name: '把网页选区附到 AI 草稿' });
	await share.click();
	await expect(page.locator('.ai-composer .ai-paste-chip')).toHaveAttribute('title', 'A sentence selected in the shared browser.');
	await page.locator('#side-tab-files').click();
	await expect.poll(actions).toContainEqual(expect.objectContaining({ kind: 'bounds', args: ['tab-2', null] }));
	await page.locator(TAB).click();
	await openSettings(page, 'theme');
	await expect.poll(actions).toContainEqual(expect.objectContaining({ kind: 'bounds', args: ['tab-2', null] }));
});

test('the Electron app opens on a ready browser when it has no tabs yet', async ({ page }) => {
	await page.addInitScript(() => {
		const tabs: Array<{ id: string; title: string; url: string; active: boolean }> = [];
		const actions: string[] = [];
		Object.assign(window, {
			browserActions: actions,
			retainNoteDesktop: {
				platform: 'electron',
				reviewToken: 'test-review-token',
				window: { async close() {}, async setZoom() { return 1; }, async notify() {} },
				browser: {
					async listTabs() { return tabs.map((tab) => ({ ...tab })); },
					async createTab() {
						const id = 'tab-1';
						tabs.push({ id, title: '', url: 'about:blank', active: true });
						actions.push('create');
						return id;
					},
					async selectTab() {}, async navigate() {}, async setBounds() {}, async history() {},
					async action() { return {}; }, async snapshot() { return { url: '', title: '', tree: '' }; },
					async screenshot() { return { mediaType: 'image/png', data: '' }; }, async selection() { return ''; },
					async closeTab() {},
				},
			},
		});
	});
	await openRetainNote(page);
	await expect(page.locator(TAB)).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('#side-own-web-browser')).toBeVisible();
	await expect(page.getByRole('combobox', { name: '浏览器标签' })).toHaveValue('tab-1');
	await expect(page.locator('#side-own-web-browser input[aria-label="网址"]')).toBeVisible();
	await expect.poll(() => page.evaluate(() => (window as Window & { browserActions?: string[] }).browserActions)).toContain('create');
});
