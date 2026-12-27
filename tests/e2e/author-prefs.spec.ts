import { expect, test, type Browser, type Page } from '@playwright/test';

import { resetFixture } from './retainnote.ts';

// What follows the author, not the device (server/author-prefs.mjs): the RetainNote open on two devices at once (here
// two browsers of their own, each its own storage), a model starred, the left column customized, a conversation's
// unsent words on one — on the other as it is, without a reload; the words being typed on one not written over by the
// other's; sent, gone from both.

async function device(browser: Browser): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
	return context.newPage();
}

test.beforeEach(() => resetFixture());

test('a model starred on one device is starred on the other; unstarred there, here too', async ({ browser }) => {
	const mac = await device(browser);
	const ipad = await device(browser);
	const pane = (page: Page) => page.locator('#side-ai');
	const modelButton = (page: Page) => pane(page).locator('.ai-model');
	const picker = (page: Page) => page.locator('.ai-picker');
	const star = (page: Page, name: string) => picker(page).locator('.ai-pick', { has: page.locator('.ai-pick-name', { hasText: new RegExp(`^${name}$`, 'u') }) }).first().locator('.ai-pick-star');
	for (const page of [mac, ipad]) {
		await page.goto('/retainnote');
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible({ timeout: 20_000 });
	}

	await modelButton(mac).click();
	await star(mac, 'Large').hover();
	await star(mac, 'Large').click();
	await expect(picker(mac).locator('.ai-picker-label').first()).toHaveText('常用');
	await mac.keyboard.press('Escape');

	// The iPad, not reloaded: starred there too (its menu opened after).
	await expect.poll(() => ipad.evaluate(() => localStorage.getItem('retainnote.ai.favorites') ?? '')).toContain('Large');
	await modelButton(ipad).click();
	await expect(picker(ipad).locator('.ai-picker-label').first()).toHaveText('常用');
	await expect(star(ipad, 'Large').first()).toHaveClass(/is-starred/u);
	// Unstarred there: not on the Mac either.
	await star(ipad, 'Large').first().click();
	await ipad.keyboard.press('Escape');
	await expect.poll(() => mac.evaluate(() => localStorage.getItem('retainnote.ai.favorites') ?? '')).not.toContain('Large');
	await modelButton(mac).click();
	await expect(picker(mac).locator('.ai-picker-label').first()).not.toHaveText('常用');
	await mac.keyboard.press('Escape');

	// A device that comes later (its storage empty) has the server's.
	const later = await device(browser);
	await later.goto('/retainnote');
	await expect.poll(() => later.evaluate(() => localStorage.getItem('retainnote.ai.favorites') ?? '')).toBe('[]');
});

test('the left column customized on one device: the other follows (pinned, ordered, 恢复默认)', async ({ browser }) => {
	const mac = await device(browser);
	const ipad = await device(browser);
	for (const page of [mac, ipad]) {
		await page.goto('/retainnote');
		await expect(page.locator('#open-apps-menu')).toBeVisible({ timeout: 20_000 });
	}
	const order = (page: Page) => page.locator('#sidebar-pinned > button').evaluateAll((rows) => rows.map((row) => row.id));
	const pin = (page: Page, name: string) => page.locator('#sidebar-custom').getByRole('switch', { name: `固定在侧栏：${name}` }).click();

	await mac.locator('#open-apps-menu').click();
	await mac.locator('#open-sidebar-custom').click();
	await pin(mac, '全部页面');
	await pin(mac, '资料库');
	await expect.poll(() => order(mac)).toEqual(['open-table', 'open-drive']);
	await expect.poll(() => order(ipad)).toEqual(['open-table', 'open-drive']);
	await mac.locator('#sidebar-custom').getByRole('button', { name: '下移：全部页面' }).click();
	await expect.poll(() => order(ipad)).toEqual(['open-drive', 'open-table']);
	await mac.keyboard.press('Escape');

	// 恢复默认 on the iPad: nothing pinned on the Mac either, after a reload too.
	await ipad.locator('#open-apps-menu').click();
	await ipad.locator('#open-sidebar-custom').click();
	await ipad.locator('#sidebar-custom-reset').click();
	await expect.poll(() => order(mac)).toEqual([]);
	await mac.reload();
	await expect(mac.locator('#open-apps-menu')).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => order(mac)).toEqual([]);
});

test('a conversation\'s unsent words: there when opened on the other device, followed while not typed in there, never over what is typed; sent, gone from both', async ({ browser }) => {
	test.setTimeout(120_000);
	const mac = await device(browser);
	const ipad = await device(browser);
	const input = (page: Page) => page.locator('#chat-view .ai-input .ProseMirror');
	/** The conversation's words as the server has them (the input's Markdown, its last line break aside). */
	const kept = (page: Page, id: string) => page.evaluate(async (chat) => ((await (await fetch('/api/retainnote/prefs/drafts')).json()) as { drafts: Record<string, { text: string }> }).drafts[chat]?.text.trim() ?? '', id);
	const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

	await mac.goto('/retainnote?chat=');
	await expect(input(mac)).toBeVisible({ timeout: 20_000 });
	await input(mac).fill('你好 草稿同步');
	await input(mac).press('Enter');
	await expect(mac.locator('#chat-view .ai-user', { hasText: '你好 草稿同步' })).toBeVisible();
	await expect.poll(() => new URL(mac.url()).searchParams.get('chat')).toBeTruthy();
	const id = new URL(mac.url()).searchParams.get('chat')!;
	await expect(mac.locator('#chat-view .ai-message').last()).toBeVisible({ timeout: 20_000 });

	// Written on the Mac, not sent: on the server a moment after the typing stops.
	await input(mac).fill('Mac 上写到一半');
	await expect.poll(() => kept(mac, id), { timeout: 10_000 }).toBe('Mac 上写到一半');

	// Opened on the iPad: there.
	await ipad.goto(`/retainnote?chat=${id}`);
	await expect(input(ipad)).toHaveText('Mac 上写到一半', { timeout: 20_000 });
	await blur(ipad);

	// Changed on the Mac while the iPad's input is not typed in: followed there.
	await input(mac).fill('Mac 上改过了');
	await expect(input(ipad)).toHaveText('Mac 上改过了', { timeout: 10_000 });

	// Typed in on the iPad (the Mac's input still has the keys): the Mac's is not written over while it is typed in.
	await input(ipad).click();
	await ipad.keyboard.press('End');
	await ipad.keyboard.type(' 平板加的');
	await expect(input(ipad)).toHaveText('Mac 上改过了 平板加的');
	await expect.poll(() => kept(ipad, id), { timeout: 10_000 }).toBe('Mac 上改过了 平板加的');
	// (Time for the news to reach it: what is not to happen there.)
	await mac.waitForTimeout(1000);
	await expect(input(mac)).toHaveText('Mac 上改过了');
	// Let go there: the iPad's taken.
	await blur(mac);
	await expect(input(mac)).toHaveText('Mac 上改过了 平板加的');

	// The Mac typing again while the iPad's input has the keys: the iPad's words stay as they are.
	await input(mac).click();
	await mac.keyboard.press('End');
	await mac.keyboard.type(' 再加');
	await expect.poll(() => kept(mac, id), { timeout: 10_000 }).toBe('Mac 上改过了 平板加的 再加');
	await ipad.waitForTimeout(1000);
	await expect(input(ipad)).toHaveText('Mac 上改过了 平板加的');

	// Sent on the Mac: gone from the server, and from the iPad (nothing was changed there since).
	await input(mac).press('Enter');
	await expect(mac.locator('#chat-view .ai-user', { hasText: '再加' })).toBeVisible();
	await expect(input(mac)).toHaveText('');
	await expect.poll(() => kept(mac, id), { timeout: 10_000 }).toBe('');
	await expect(input(ipad)).toHaveText('', { timeout: 10_000 });
	// Not back after a reload on either.
	for (const page of [mac, ipad]) {
		await page.reload();
		await expect(input(page)).toBeVisible({ timeout: 20_000 });
		await expect(input(page)).toHaveText('');
	}
});
