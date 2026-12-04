import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { resetFixture, slug } from './retainnote.ts';

// The others with the RetainNote open (wiring/devices-here.ts, server/devices-here.mjs): at the left column's foot, who
// (another device by its name; from there, this machine by its name; another window here) and what each looks at; a
// click opens the same here (接力). Gone when it is closed.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;

async function device(browser: Browser, named = ''): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...(named ? { extraHTTPHeaders: { 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent(named) } } : {}) });
	return context.newPage();
}

function seed(): string {
	const id = `chat-19990909-000001-${Date.now()}`;
	const at = Date.parse('2026-12-04T06:00:00.000Z');
	const items = [
		{ kind: 'user', id: 'u1', text: '在平板上问的', context: { article: null, selection: null, mentions: [] }, turn: { startedAt: at, endedAt: at + 5000, ended: 'done' } },
		{ kind: 'message', id: 'm1', text: '在平板上答的。' },
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '平板上的对话'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null, title: '平板上的对话', named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	return id;
}

const foot = (page: Page) => page.locator('[data-devices-here]');
const row = (page: Page, who: string) => foot(page).locator('[data-device-page]', { has: page.locator('[data-device-name]', { hasText: new RegExp(`^${who}$`, 'u') }) });

test.beforeEach(() => resetFixture());

test('two devices: each sees the other at the foot of its left column and what it looks at; a click opens the same; closed, gone', async ({ browser }) => {
	test.setTimeout(90_000);
	const id = seed();
	try {
		const mac = await device(browser);
		const ipad = await device(browser, '我的 iPad');
		await mac.goto(`/retainnote?article=${slug}`);
		await ipad.goto(`/retainnote?chat=${id}`);
		await expect(ipad.locator('#chat-view .ai-answer').first()).toBeVisible({ timeout: 20_000 });

		// On the Mac: the iPad, in the conversation.
		await expect(row(mac, '我的 iPad').locator('[data-device-view]')).toHaveText('在聊「平板上的对话」', { timeout: 10_000 });
		// On the iPad: the Mac by its name (not 「another window」), on the page.
		const macRow = foot(ipad).locator('[data-device-page]').first();
		await expect(macRow.locator('[data-device-view]')).toHaveText('在看《RetainNote 测试夹具》', { timeout: 10_000 });
		await expect(macRow.locator('[data-device-name]')).not.toHaveText('另一个窗口');

		// What it looks at changes: told within a few seconds.
		await ipad.goto(`/retainnote?article=${slug}`);
		await expect(row(mac, '我的 iPad').locator('[data-device-view]')).toHaveText('在看《RetainNote 测试夹具》', { timeout: 10_000 });
		await ipad.goto(`/retainnote?chat=${id}`);
		await expect(row(mac, '我的 iPad').locator('[data-device-view]')).toHaveText('在聊「平板上的对话」', { timeout: 10_000 });

		// 接力: clicked on the Mac, the same conversation opened here.
		await row(mac, '我的 iPad').click();
		await expect(mac.locator('#chat-view .ai-user', { hasText: '在平板上问的' })).toBeVisible({ timeout: 10_000 });
		expect(new URL(mac.url()).searchParams.get('chat')).toBe(id);

		// Closed on the iPad: gone from the Mac.
		await ipad.close({ runBeforeUnload: true });
		await expect(row(mac, '我的 iPad')).toHaveCount(0, { timeout: 10_000 });
		await mac.close({ runBeforeUnload: true });
	} finally {
		rmSync(join(chats(), id), { recursive: true, force: true });
	}
});

test('another window on this machine: said as such', async ({ browser }) => {
	const id = seed();
	try {
		const one = await device(browser);
		const two = await device(browser);
		await one.goto(`/retainnote?article=${slug}`);
		await two.goto(`/retainnote?chat=${id}`);
		const other = foot(one).locator('[data-device-page]', { has: one.locator('[data-device-view]', { hasText: '在聊「平板上的对话」' }) });
		await expect(other.locator('[data-device-name]')).toHaveText('另一个窗口', { timeout: 15_000 });
		await two.close({ runBeforeUnload: true });
		await expect(other).toHaveCount(0, { timeout: 10_000 });
		await one.close({ runBeforeUnload: true });
	} finally {
		rmSync(join(chats(), id), { recursive: true, force: true });
	}
});
