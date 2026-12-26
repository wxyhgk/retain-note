import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { qqStandIn } from '../../src/retainnote/server/notify/qq-stand-in.mjs';
import { openSettings, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 设置 › 连接 › QQ、Telegram 和主动消息: the author's QQ bot, made by scanning a code or by its AppID and AppSecret typed, bound to
// the author's QQ, a test message sent. QQ is a stand-in on this machine (qq-stand-in.mjs), its addresses in the
// RetainNote's settings; the test server speaks to nothing else (localOnly).

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
let qq: Awaited<ReturnType<typeof qqStandIn>>;

test.beforeEach(async () => {
	resetFixture();
	qq = await qqStandIn();
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, qqBot: { tokenBase: qq.base, apiBase: qq.base, portalBase: qq.base } }));
});

/** The bot let go (the RetainNote's server keeps it while it runs), the settings as they were. */
test.afterEach(async ({ page }) => {
	await page.evaluate(() => fetch('/api/retainnote/qq', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: false }) }));
	await page.evaluate(() => fetch('/api/retainnote/qq/login/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
	await qq.close();
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete kept.qqBot;
	delete kept.assistant;
	delete kept.notify;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

test('QQ by its AppID and AppSecret: connected, the author bound by the code, a test message received; the secret never shown', async ({ page }) => {
	await openRetainNote(page);
	const shown = await openSettings(page, 'reach');
	await expect(shown.locator('#qq-state')).toContainText('还没有机器人');
	await expect(shown.locator('#qq-on')).toBeDisabled();
	await shown.locator('[data-fold-trigger="qq-manual"]').click();
	await shown.locator('#qq-app-id').fill(qq.appId);
	await shown.locator('#qq-secret').fill(qq.secret);
	await shown.locator('#qq-save').click();
	await expect(shown.locator('#qq-state')).toHaveText('已连接，还没绑定你的 QQ');
	await expect(shown.locator('#qq-on')).toBeChecked();
	await expect(shown.locator('#qq-secret')).toHaveValue('');
	await expect(shown.locator('#qq-secret')).toHaveAttribute('placeholder', '已设置（不改就空着）');
	expect(qq.state.identified).toHaveLength(1);
	expect(JSON.stringify(await page.evaluate(() => fetch('/api/retainnote/qq').then((response) => response.json())))).not.toContain(qq.secret);

	await shown.locator('#qq-pair').click();
	const code = (await shown.locator('#qq-pairing-code').textContent())!;
	expect(code).toMatch(/^\d{6}$/u);
	qq.say('the-author', `绑定 ${code}`);
	await expect(shown.locator('#qq-owner')).toBeVisible();
	await expect(shown.locator('#qq-state')).toHaveText('已连接');
	await expect.poll(() => qq.state.sent.map((each) => each.openid)).toEqual(['the-author']);

	await shown.locator('#qq-test').click();
	await expect(shown.locator('#qq-status')).toHaveText('已发出，看看手机 QQ');
	await expect.poll(() => qq.state.sent.length).toBe(2);
	expect(qq.state.sent[1]).toMatchObject({ openid: 'the-author', msg_type: 2 });
	expect(qq.state.sent[1].text).toContain('RetainNote 测试消息');

	// 主动告诉你: always, 免打扰, a kind off (these two under 更多) — kept.
	await shown.locator('[role="radio"][data-always="true"]').click();
	await expect(shown.locator('#notify-quiet')).toHaveCount(0);
	await shown.locator('[data-fold-trigger="notify-more"]').click();
	await shown.locator('#notify-quiet').fill('23:00-07:00');
	await shown.locator('#notify-quiet').press('Enter');
	await shown.locator('[data-kind="found"]').click();
	await expect.poll(() => JSON.parse(readFileSync(settingsFile(), 'utf8')).notify).toMatchObject({ always: true, quiet: '23:00-07:00', kinds: { found: false } });
});

test('扫码登录: a QR code shown; scanned with phone QQ, the bot connected and the one who scanned its owner', async ({ page }) => {
	await openRetainNote(page);
	const shown = await openSettings(page, 'reach');
	await shown.locator('#qq-login-start').click();
	await expect(shown.locator('#qq-login svg')).toBeVisible();
	qq.scan('the-scanner');
	await expect(shown.locator('#qq-state')).toHaveText('已连接');
	await expect(shown.locator('#qq-owner')).toBeVisible();
	await expect(shown.locator('#qq-login')).toHaveCount(0);
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).qqBot).toMatchObject({ on: true, appId: qq.appId, owner: 'the-scanner' });
});

// 消息: what the RetainNote tells the author, read on the 助手 page (one long conversation, every notice put in it as it
// came; how many unread on its row in the left column); an AI telling the author itself (tell_author, `retainnote
// tell`); QQ's words in the same conversation. The AI is a stand-in (fake-agents/fake-acp.mjs).

const view = (page: Page) => page.locator('#chat-view');
const get = (page: Page, path: string) => page.evaluate((path) => fetch(`/api/retainnote/${path}`).then((response) => response.json()), path);
const post = (page: Page, path: string, body: unknown, method = 'POST') =>
	page.evaluate(([path, body, method]) => fetch(`/api/retainnote/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((response) => response.json()), [path, body, method] as const);

async function say(page: Page, text: string): Promise<void> {
	const input = view(page).locator('.ai-input .ProseMirror');
	await input.fill(text);
	await input.press('Enter');
}

/** A conversation of AI 问答 of its own, spoken in once; its id. */
async function conversation(page: Page, text: string): Promise<string> {
	await workspaceMenu(page, 'sidebar-chats');
	await expect(view(page)).toBeVisible();
	const before = new URL(page.url()).searchParams.get('chat');
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).not.toBe(before);
	await say(page, text);
	await expect(view(page).locator('.ai-user .ai-bubble').last()).toHaveText(text);
	// Its turn over.
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await expect(view(page).locator('.ai-send.is-stop')).toHaveCount(0);
	return new URL(page.url()).searchParams.get('chat')!;
}

test('消息: a notice told at the Mac comes at once (a message at the bottom, the count on 助手); its page shows them and reads them; opened, its conversation', async ({ page }) => {
	// Its own words: the server's inbox is kept from test to test.
	const done = `优化跑完了 ${Date.now().toString(36)}`;
	await openRetainNote(page);
	await post(page, 'notices/read', {});
	await expect(page.locator('#assistant-unread')).toHaveCount(0);
	const id = await conversation(page, '你好');
	await workspaceMenu(page, 'sidebar-pages');
	await expect(view(page)).toBeHidden();

	// What an AI tells the author, at the Mac: here, not on QQ.
	const told = await post(page, 'notify/tell', { title: done, body: '能垒 **12.3** kcal/mol\n- 收敛了，没有虚频', conversation: id });
	expect(told.result).toBe('here');
	await expect(page.locator('.retainnote-toast')).toContainText(`AI 的消息：${done}`);
	await expect(page.locator('#assistant-unread')).toHaveText('1');
	// A test notice: about nothing to open.
	await post(page, 'notify/test', {});
	await expect(page.locator('#assistant-unread')).toHaveText('2');

	// The 助手 page: each of them in its conversation, as it came; read once it is shown.
	await workspaceMenu(page, 'open-assistant');
	await expect(view(page)).toBeVisible();
	await page.locator('#workspace-menu').click();
	await expect(page.locator('#open-assistant')).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');
	await expect(page.locator('#open-assistant')).toHaveCount(0);
	const assistantId = (await get(page, 'assistant')).conversation as string;
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(assistantId);
	await expect(page.locator('#chat-bar-title .ai-title')).toHaveCount(0);
	const message = view(page).locator('.ai-notified[data-notice="ai-message"]').filter({ hasText: done });
	await expect(message).toContainText('能垒 12.3 kcal/mol');
	await expect(message.locator('strong')).toHaveText('12.3');
	await expect(message).toContainText('收敛了，没有虚频');
	await expect(message.locator('.ai-notified-kind')).toHaveText('AI 的消息');
	await expect(view(page).locator('.ai-notified[data-notice="test"]').last()).toContainText('RetainNote 测试消息');
	await expect(page.locator('#assistant-unread')).toHaveCount(0);
	await expect.poll(async () => (await get(page, 'notices')).unread).toBe(0);
	await expect(view(page).locator('.ai-notified[data-unread]')).toHaveCount(0);
	// Not listed among AI 问答's conversations: its own row.
	await expect(page.locator(`#chat-list .chat-row[data-chat="${assistantId}"]`)).toHaveCount(0);

	// One that comes while it is shown: there at once, read.
	await post(page, 'notify/test', {});
	const latest = (await get(page, 'notices')).items[0].id as string;
	await expect(view(page).locator(`.ai-notified[data-inbox="${latest}"]`)).toBeVisible();
	await expect.poll(async () => (await get(page, 'notices')).unread).toBe(0);
	await expect(page.locator('#assistant-unread')).toHaveCount(0);

	// Opened: its conversation.
	await message.getByRole('button', { name: '打开对话' }).click();
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(id);
	await page.locator('#workspace-menu').click();
	await expect(page.locator('#open-assistant')).not.toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');

	// Kept: there again once reloaded, read.
	await page.reload();
	await page.locator('#workspace-menu').click();
	await expect(page.locator('#open-assistant')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#open-assistant')).toHaveCount(0);
	await expect(page.locator('#assistant-unread')).toHaveCount(0);
	await workspaceMenu(page, 'open-assistant');
	await expect(view(page).locator('.ai-notified').filter({ hasText: done })).toBeVisible();
});

test('ordinary AI notices reach QQ and the 助手 page; QQ’s words are said there too, from the phone', async ({ page }) => {
	// Its own words: the server's inbox is kept from test to test.
	const done = `频率算完了 ${Date.now().toString(36)}`;
	// The bot made and bound already.
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, qqBot: { ...kept.qqBot, appId: qq.appId, secret: qq.secret, owner: 'the-author' } }));
	await openRetainNote(page);
	await post(page, 'qq', { on: true }, 'PUT');
	await expect.poll(async () => (await get(page, 'qq')).state).toBe('connected');
	// Force the general delivery checks to run even while the browser is active.
	await post(page, 'notify', { always: true }, 'PUT');
	await post(page, 'notices/read', {});

	// The author on QQ: the 助手's conversation made for it, the answer sent back.
	qq.say('the-author', '几块');
	await expect.poll(() => qq.state.sent.map((each) => each.text).join('\n'), { timeout: 20_000 }).toContain('能量和质量的关系');
	// The assistant's conversation (notify/assistant.mjs), what was said there kept as from QQ.
	const qqId = JSON.parse(readFileSync(settingsFile(), 'utf8')).assistant.conversation as string;
	expect(qqId).toMatch(/^chat-/u);

	// An AI in another conversation tells the author, from its shell.
	const other = await conversation(page, `告诉作者：${done}｜没有虚频，ZPE 0.021`);
	expect(other).not.toBe(qqId);
	await expect(view(page).locator('.ai-message').last()).toContainText('告诉了：已告诉作者');
	await expect(page.locator('#assistant-unread')).toBeVisible();
	await expect.poll(() => qq.state.sent.some((each) => each.text.includes(done) && each.text.includes('没有虚频'))).toBe(true);

	// Not among AI 问答's conversations; marked the assistant's.
	await expect(page.locator(`#chat-list .chat-row[data-chat="${qqId}"]`)).toHaveCount(0);
	expect((await get(page, 'library')).chats[qqId]).toMatchObject({ channel: 'assistant' });

	// Its page shows that QQ is connected, who sent the message, and where the notice went.
	await workspaceMenu(page, 'open-assistant');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(qqId);
	await expect(page.locator('#chat-bar-title .ai-title')).toHaveCount(0);
	await expect(page.locator('#chat-bar-title .ai-assistant-channel[data-channel="qq"]')).toHaveText('QQ 已连接');
	const first = view(page).locator('.ai-user').first();
	await expect(first.locator('.ai-bubble')).toHaveText('几块');
	await expect(first.locator('.ai-user-via')).toHaveText('来自手机 QQ');
	const record = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, qqId, 'ai', 'conversation.json');
	await expect.poll(() => existsSync(record) && JSON.parse(readFileSync(record, 'utf8')).items.find((item: { kind: string }) => item.kind === 'user')).toMatchObject({ text: '几块', via: 'qq' });
	const notified = view(page).locator('.ai-notified[data-notice="ai-message"]').filter({ hasText: done });
	await expect(notified).toBeVisible();
	await expect(notified).toContainText('已发到 QQ');
	await expect(notified.getByRole('button', { name: '打开对话' })).toBeVisible();

	// The next QQ message still reaches the same conversation and gets a reply.
	await expect.poll(() => qq.state.sent.some((each) => each.text.startsWith('AI 回答完了：'))).toBe(true);
	const sent = qq.state.sent.length;
	qq.say('the-author', '几块');
	await expect(view(page).locator('.ai-user .ai-bubble')).toHaveCount(2);
	await expect.poll(() => qq.state.sent.length).toBe(sent + 1);
	expect(qq.state.sent.at(-1)?.text).toContain('能量和质量的关系');

	// What 帮我留意 found (bin/retainnote-interest-worker.mjs), through the RetainNote: to QQ, and on the 助手 page.
	const found = `帮你留意到的发现 ${Date.now().toString(36)}`;
	expect((await post(page, 'notify/found', { title: found, body: 'Water and barriers', key: `found:watch:${found}` })).result).toBe('sent');
	await expect.poll(() => qq.state.sent.some((each) => each.text.includes(found))).toBe(true);
	const card = view(page).locator('.ai-notified[data-notice="found"]').filter({ hasText: found });
	await expect(card).toBeVisible();
	await expect(card.locator('.ai-notified-kind')).toHaveText('推荐 · 已发到 QQ');
});
