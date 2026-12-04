import { expect, test, type Browser, type Page } from '@playwright/test';

import { resetFixture, slug } from './retainnote.ts';

// The RetainNote open on two devices at once (其他设备访问: the Mac's, an iPad's; here two browsers of their own, each its
// own storage): what one does, the other sees — a conversation's words and its turn as it goes, a leave given on either,
// the list of conversations (begun, renamed, deleted), a note's edit; the conversation shown deleted on the other, said
// so there and another shown in its place.

async function device(browser: Browser): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
	const page = await context.newPage();
	await page.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 800;
	});
	return page;
}

const input = (page: Page) => page.locator('#chat-view .ai-input .ProseMirror');
const listed = (page: Page) => page.locator('.article-sidebar');
const said = (page: Page, text: string) => page.locator('#chat-view .ai-user', { hasText: text });

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(said(page, text)).toBeVisible();
}

test.beforeEach(() => resetFixture());

test('a conversation on two devices: begun on one, listed on the other; what either says and allows seen on both; renamed, deleted there, followed here', async ({ browser }) => {
	test.setTimeout(120_000);
	const mac = await device(browser);
	const ipad = await device(browser);
	await mac.goto('/retainnote?chat=');
	await ipad.goto('/retainnote?chat=');
	await expect(input(mac)).toBeVisible({ timeout: 20_000 });
	await expect(input(ipad)).toBeVisible({ timeout: 20_000 });

	// Begun on the Mac (its turn asks leave to run a command): listed on the iPad.
	await tell(mac, '帮我跑一下命令');
	await expect(mac.getByRole('button', { name: '允许', exact: true })).toBeVisible({ timeout: 15_000 });
	const id = new URL(mac.url()).searchParams.get('chat')!;
	await expect(listed(ipad)).toContainText('帮我跑一下命令');
	// Opened there: the leave asked, given there; gone on the Mac, the turn ending on both.
	await ipad.goto(`/retainnote?chat=${id}`);
	await ipad.getByRole('button', { name: '允许', exact: true }).click();
	await expect(mac.getByRole('button', { name: '允许', exact: true })).toHaveCount(0);
	await expect(mac.locator('#chat-view .ai-message').last()).toContainText('运行完了');
	await expect(ipad.locator('#chat-view .ai-message').last()).toContainText('运行完了');
	// Said on the iPad: on the Mac as it goes.
	await tell(ipad, '你好 从平板');
	await expect(said(mac, '你好 从平板')).toBeVisible();

	// Renamed on the Mac: the iPad's list and bar.
	await mac.evaluate(async (chat) => {
		await fetch(`/api/retainnote/conversations/${chat}/title`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '在 Mac 上改的名字' }) });
	}, id);
	await expect(listed(ipad)).toContainText('在 Mac 上改的名字');
	await expect(ipad.locator('.retainnote-bar')).toContainText('在 Mac 上改的名字');

	// Deleted on the Mac: gone from the iPad's list; the iPad, showing it, says so and shows another.
	await mac.evaluate(async (chat) => {
		await fetch(`/api/retainnote/conversations/${chat}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	}, id);
	await expect(listed(ipad)).not.toContainText('在 Mac 上改的名字');
	await expect(ipad.locator('.retainnote-toast', { hasText: '这个对话在别处删掉了' })).toBeVisible();
	await expect.poll(() => new URL(ipad.url()).searchParams.get('chat')).not.toBe(id);
	await expect(said(ipad, '你好 从平板')).toHaveCount(0);
});

test('a note open on two devices: saved on one, there on the other as it is now', async ({ browser }) => {
	const mac = await device(browser);
	const ipad = await device(browser);
	for (const page of [mac, ipad]) {
		await page.goto(`/retainnote?article=${slug}`);
		await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
	}
	const editor = (page: Page) => page.locator('#crepe-editor .ProseMirror');
	await editor(mac).locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('在 Mac 上写的');
	await expect(mac.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	await expect(editor(ipad)).toContainText('在 Mac 上写的');
	await expect(ipad.locator('#save-status')).toHaveText('已保存');
});
