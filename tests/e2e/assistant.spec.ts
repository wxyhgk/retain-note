import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { qqStandIn } from '../../src/retainnote/server/notify/qq-stand-in.mjs';
import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 助手: a row of the left column under the search box (how many notices are not read at its end), its page one long
// conversation: what the author said (typed here, or from the phone's QQ: said so), the AI's answers, every notice as
// it came (消息 is read there). QQ is a stand-in on this machine (qq-stand-in.mjs); the AI a stand-in too
// (fake-agents/fake-acp.mjs).

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const view = (page: Page) => page.locator('#chat-view');
const get = (page: Page, path: string) => page.evaluate((path) => fetch(`/api/retainnote/${path}`).then((response) => response.json()), path);
const post = (page: Page, path: string, body: unknown, method = 'POST') =>
	page.evaluate(([path, body, method]) => fetch(`/api/retainnote/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((response) => response.json()), [path, body, method] as const);
let qq: Awaited<ReturnType<typeof qqStandIn>>;

test.beforeEach(async () => {
	resetFixture();
	qq = await qqStandIn();
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	delete kept.assistant;
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, qqBot: { tokenBase: qq.base, apiBase: qq.base, portalBase: qq.base } }));
});

/** The bot let go, the settings as they were: the next test begins with no conversation of the 助手's. */
test.afterEach(async ({ page }) => {
	await page.evaluate(() => fetch('/api/retainnote/qq', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: false }) }));
	await qq.close();
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete kept.qqBot;
	delete kept.assistant;
	delete kept.notify;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

test('助手: its row counts the notices not read; its page shows them as they came and reads them; typed to, it answers; QQ not connected, said so', async ({ page }) => {
	await openRetainNote(page);
	await post(page, 'notices/read', {});
	await page.locator('#workspace-menu').click();
	const row = page.locator('#open-assistant');
	await expect(row).toBeVisible();
	await expect(page.locator('#assistant-unread')).toHaveCount(0);
	expect((await get(page, 'assistant')).conversation).toBeNull();

	// Two notices (connection tests: of nothing, not refused as too many, as an AI's messages would be): counted at the row.
	await post(page, 'notify/test', {});
	await post(page, 'notify/test', {});
	await expect(page.locator('#assistant-unread')).toHaveText('2');
	await expect(row).toHaveAttribute('aria-label', '助手');
	await expect(row).toHaveAttribute('aria-description', '2 条未读');
	// The server's inbox is kept from test to test: these two by their items.
	const [second, first] = (await get(page, 'notices')).items as Array<{ id: string }>;

	// Opened: its conversation made, in AI 问答; the notices in it in the order they came; read.
	await row.click();
	await expect(view(page)).toBeVisible();
	const id = (await get(page, 'assistant')).conversation as string;
	expect(id).toMatch(/^chat-/u);
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(id);
	await page.locator('#workspace-menu').click();
	await expect(row).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');
	const cards = view(page).locator('.ai-notified');
	await expect(cards.last()).toHaveAttribute('data-inbox', second!.id);
	await expect(cards.last()).toContainText('RetainNote 测试消息');
	await expect(cards.last().locator('.ai-notified-kind')).toHaveText('测试');
	expect(await cards.evaluateAll((all) => all.map((card) => (card as HTMLElement).dataset.inbox).slice(-2))).toEqual([first!.id, second!.id]);
	await expect(page.locator('#assistant-unread')).toHaveCount(0);
	await expect.poll(async () => (await get(page, 'notices')).unread).toBe(0);
	// Its header: no title text in the window's bar (the author asked for none there); QQ not connected; clicked, QQ's settings.
	await expect(page.locator('#chat-bar-title .ai-title')).toHaveCount(0);
	const channel = page.locator('#chat-bar-title .ai-assistant-channel[data-channel="qq"]');
	await expect(channel).toHaveText('QQ 未连接');
	// Not among AI 问答's conversations.
	await expect(page.locator(`#chat-list .chat-row[data-chat="${id}"]`)).toHaveCount(0);

	// Typed to here: answered; said here, nothing said of where it came from.
	const input = view(page).locator('.ai-input .ProseMirror');
	await input.fill('几块');
	await input.press('Enter');
	await expect(view(page).locator('.ai-user .ai-bubble').last()).toHaveText('几块');
	await expect(view(page).locator('.ai-message').last()).toContainText('能量和质量的关系');
	await expect(view(page).locator('.ai-send.is-stop')).toHaveCount(0);
	await expect(view(page).locator('.ai-user-via')).toHaveCount(0);
	// Its own turn over is kept in the inbox, not put in it as a card. (Cards of other tests' conversations may be there:
	// the inbox is kept from test to test.)
	const own = async () => ((await get(page, 'notices')).items as Array<{ id: string; kind: string; conversation: string | null }>).find((notice) => notice.kind === 'ai-done' && notice.conversation === id)?.id;
	await expect.poll(own).toBeTruthy();
	await expect(view(page).locator(`.ai-notified[data-inbox="${await own()}"]`)).toHaveCount(0);

	// Another page, and back by ⌘K: the same conversation.
	await workspaceMenu(page, 'sidebar-pages');
	await page.locator('#workspace-menu').click();
	await expect(row).not.toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>打开：助手');
	await page.locator('#quick-find-dialog .quick-find-item', { hasText: '打开：助手' }).first().click();
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(id);
	await page.locator('#workspace-menu').click();
	await expect(row).toHaveAttribute('aria-current', 'page');
	await page.keyboard.press('Escape');
	expect((await get(page, 'assistant')).conversation).toBe(id);

	await channel.click();
	await expect(page.locator('#settings-reach')).toBeVisible();
});

test('助手: what is said from the phone’s QQ is in its conversation, said to have come from there; QQ connected in its header', async ({ page }) => {
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, qqBot: { ...kept.qqBot, appId: qq.appId, secret: qq.secret, owner: 'the-author' } }));
	await openRetainNote(page);
	await post(page, 'qq', { on: true }, 'PUT');
	await expect.poll(async () => (await get(page, 'qq')).state).toBe('connected');

	// Shown before the phone speaks: what it says comes in as it is said.
	await workspaceMenu(page, 'open-assistant');
	await expect(view(page)).toBeVisible();
	await expect(page.locator('#chat-bar-title .ai-assistant-channel[data-channel="qq"]')).toHaveText('QQ 已连接');
	qq.say('the-author', '几块');
	const said = view(page).locator('.ai-user').filter({ hasText: '几块' });
	await expect(said.locator('.ai-user-via')).toHaveText('来自手机 QQ');
	await expect(view(page).locator('.ai-message').last()).toContainText('能量和质量的关系');
	await expect.poll(() => qq.state.sent.map((each) => each.text).join('\n'), { timeout: 20_000 }).toContain('能量和质量的关系');

	// Typed here: the answer stays here and QQ receives the completion title.
	await post(page, 'notify', { always: true }, 'PUT');
	const sent = qq.state.sent.length;
	const input = view(page).locator('.ai-input .ProseMirror');
	await input.fill('几块');
	await input.press('Enter');
	await expect(view(page).locator('.ai-message')).toHaveCount(2);
	await expect(view(page).locator('.ai-send.is-stop')).toHaveCount(0);
	await expect(view(page).locator('.ai-user').last().locator('.ai-user-via')).toHaveCount(0);
	await expect.poll(() => qq.state.sent.slice(sent).map((each) => each.text)).toEqual(['AI 回答完了：助手']);
});

test('助手 sends an image and a file without requiring a caption', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-assistant');
	const chat = view(page);
	const attach = async (name: string, mimeType: string, buffer: Buffer) => {
		const chooser = page.waitForEvent('filechooser');
		await chat.getByRole('button', { name: '附上文件', exact: true }).click();
		await (await chooser).setFiles({ name, mimeType, buffer });
		await expect(chat.locator('.ai-context').locator(mimeType.startsWith('image/') ? '.ai-picture-chip' : '.ai-paste-chip').last()).toBeVisible();
		await chat.getByRole('button', { name: '发送', exact: true }).click();
	};
	const image = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
	await attach('plot.png', 'image/png', image);
	await expect(chat.locator('.ai-message').last()).toContainText('看到 1 张图（image/png）');
	await expect.poll(() => chat.locator('.ai-user-picture').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
	await expect(chat.locator('.ai-send.is-stop')).toHaveCount(0);
	await attach('input.txt', 'text/plain', Buffer.from('fixture attachment'));
	await expect(chat.locator('.ai-message').last()).toContainText('读到 input.txt：fixture attachment');
});
