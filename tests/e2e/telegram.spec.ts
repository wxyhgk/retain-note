import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { telegramStandIn } from '../../src/retainnote/server/notify/telegram-stand-in.mjs';
import { openSettings, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 设置 › 连接 › QQ、Telegram 和主动消息 › Telegram: the author's bot by its token (from @BotFather), bound to the author's
// chat by a code (the t.me link, `/start <code>`), a test message sent; the 助手 page: what is said on Telegram comes in,
// said so, and the answer goes back there; its header says Telegram is connected. Telegram is a stand-in on this
// machine (telegram-stand-in.mjs), its address in the RetainNote's settings; the test server speaks to nothing else.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const shots = process.env.RETAINNOTE_SHOTS_DIR;
const get = (page: Page, path: string) => page.evaluate((path) => fetch(`/api/retainnote/${path}`).then((response) => response.json()), path);
const put = (page: Page, path: string, body: unknown) =>
	page.evaluate(([path, body]) => fetch(`/api/retainnote/${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((response) => response.json()), [path, body] as const);
let tg: Awaited<ReturnType<typeof telegramStandIn>>;

test.beforeEach(async ({ page }) => {
	resetFixture();
	tg = await telegramStandIn();
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	delete kept.assistant;
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, telegramBot: { apiBase: tg.base } }));
	await page.emulateMedia({ colorScheme: 'light' });
});

/** The bot let go (the server keeps it polling while it runs), the settings as they were. */
test.afterEach(async ({ page }) => {
	await page.evaluate(() => fetch('/api/retainnote/telegram', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: false }) }));
	await tg.close();
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete kept.telegramBot;
	delete kept.assistant;
	delete kept.notify;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

test('Telegram by its token: connected, the author bound by the code (/start), a test message received; the token never shown', async ({ page }) => {
	await openRetainNote(page);
	const shown = await openSettings(page, 'reach');
	const card = shown.locator('#telegram-settings');
	await expect(card.locator('#telegram-state')).toContainText('还没有机器人');
	await expect(card.locator('#telegram-on')).toBeDisabled();
	await card.locator('[data-fold-trigger="telegram-manual"]').click();
	await expect(card.locator('#telegram-form ol')).toContainText('@BotFather');
	await card.locator('#telegram-token').fill('not a token');
	await card.locator('#telegram-save').click();
	await expect(card.locator('#telegram-status')).toContainText('不像 Telegram 机器人的 token');
	await card.locator('#telegram-token').fill(tg.token);
	await card.locator('#telegram-save').click();
	await expect(card.locator('#telegram-state')).toHaveText('已连接，还没绑定你的 Telegram');
	await expect(card.locator('#telegram-on')).toBeChecked();
	await expect(card).toContainText('@RetainNoteTestBot');
	await expect(card.locator('#telegram-token')).toHaveValue('');
	await expect(card.locator('#telegram-token')).toHaveAttribute('placeholder', '已设置（不改就空着）');
	expect(JSON.stringify(await get(page, 'telegram'))).not.toContain(tg.token);

	await card.locator('#telegram-pair').click();
	const code = (await card.locator('#telegram-pairing-code').textContent())!;
	expect(code).toMatch(/^\d{6}$/u);
	await expect(card.locator('#telegram-pairing-link')).toHaveAttribute('href', `https://t.me/RetainNoteTestBot?start=${code}`);
	await expect(card.locator('#telegram-pairing-command')).toHaveText(`/start ${code}`);
	if (shots) await card.screenshot({ path: join(shots, 'telegram-settings-pairing.png') });
	// The deep link opened, START pressed: Telegram sends /start <code>.
	tg.say(4242, `/start ${code}`);
	await expect(card.locator('#telegram-owner')).toBeVisible();
	await expect(card.locator('#telegram-state')).toHaveText('已连接');
	await expect.poll(() => tg.state.sent.map((each) => each.chat_id)).toEqual(['4242']);
	expect(tg.state.sent[0].text).toContain('绑定好了');

	await card.locator('#telegram-test').click();
	await expect(card.locator('#telegram-status')).toHaveText('已发出，看看 Telegram');
	await expect.poll(() => tg.state.sent.length).toBe(2);
	expect(tg.state.sent[1].text).toContain('RetainNote 测试消息');
	if (shots) await card.screenshot({ path: join(shots, 'telegram-settings-bound.png') });

	await card.locator('#telegram-unbind').click();
	await expect(card.locator('#telegram-pair')).toBeVisible();
	expect((await get(page, 'telegram')).owner).toBe(false);
});

test('助手: Telegram not set up, no chip; set up and bound, what is said on Telegram comes in (来自 Telegram) and is answered there', async ({ page }) => {
	await openRetainNote(page);
	// The settings file was written behind the server's back (a test before had a token): read anew.
	await put(page, 'telegram', {});
	const opening = page.waitForResponse('**/api/retainnote/assistant/open');
	await workspaceMenu(page, 'open-assistant');
	const opened = await opening;
	expect(opened.ok(), await opened.text()).toBe(true);
	await page.locator('#workspace-menu').click();
	await expect(page.locator('#open-assistant')).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');
	await expect(page.locator('#chat-bar-title .ai-assistant-channel[data-channel="qq"]')).toHaveText('QQ 未连接');
	await expect(page.locator('#chat-bar-title .ai-assistant-channel[data-channel="telegram"]')).toHaveCount(0);

	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, telegramBot: { ...kept.telegramBot, token: tg.token, owner: '4242' } }));
	await put(page, 'telegram', { on: true });
	await expect.poll(async () => (await get(page, 'telegram')).state).toBe('connected');
	await page.reload();
	await workspaceMenu(page, 'open-assistant');
	const chip = page.locator('#chat-bar-title .ai-assistant-channel[data-channel="telegram"]');
	await expect(chip).toHaveText('Telegram 已连接');
	await expect(page.locator('#chat-bar-title .ai-assistant-channel[data-channel="qq"]')).toHaveText('QQ 未连接');
	if (shots) await page.locator('#chat-bar-title').screenshot({ path: join(shots, 'telegram-assistant-header.png') });

	const view = page.locator('#chat-view');
	tg.say(4242, '几块');
	const said = view.locator('.ai-user').filter({ hasText: '几块' });
	await expect(said.locator('.ai-user-via')).toHaveText('来自 Telegram');
	await expect(view.locator('.ai-message').last()).toContainText('能量和质量的关系');
	await expect.poll(() => tg.state.sent.map((each) => each.text).join('\n'), { timeout: 20_000 }).toContain('能量和质量的关系');
	expect(tg.state.sent.every((each) => each.chat_id === '4242')).toBe(true);
	if (shots) await page.locator('#chat-view').screenshot({ path: join(shots, 'telegram-assistant-page.png') });
});
