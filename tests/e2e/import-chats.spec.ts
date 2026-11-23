import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openStudio, resetFixture } from './studio.ts';

// 导入其他 AI 的对话: the sessions of Claude Code, Codex and pi in the fixtures' made-up home (RETAINNOTE_SESSIONS_HOME,
// tests/e2e/server.mjs: packages/agents/test/fixtures/session-home), imported as conversations of the AI panel. The
// AI that goes on with one is a stand-in (fake-agents/fake-acp.mjs).

const pane = (page: Page) => page.locator('#side-ai');
const dialog = (page: Page) => page.locator('#import-chats-dialog');
const session = (page: Page, title: string) => dialog(page).locator('.import-chats-session', { hasText: title });
const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;

/** The conversations imported (those of chats/ with where they came from), taken away: the next test lists them anew. */
function forgetImported(): void {
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) {
		const record = join(chats(), id, 'ai', 'conversation.json');
		if (existsSync(record) && JSON.parse(readFileSync(record, 'utf8')).imported) rmSync(join(chats(), id), { recursive: true, force: true });
	}
}

async function openImport(page: Page): Promise<void> {
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '导入其他 AI 的对话…' }).click();
	await expect(dialog(page)).toBeVisible();
	await expect(dialog(page).locator('#import-chats-list')).toBeVisible();
}

test.beforeEach(() => {
	resetFixture();
	forgetImported();
});
test.afterEach(() => forgetImported());

test('导入其他 AI 的对话: listed by project with their AI, model, count; those ticked imported and shown, gone on with; listed as imported after, not again', async ({ page }) => {
	await openStudio(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();

	await openImport(page);
	// All of the fixtures' were had in one folder: one group, by its name and path.
	const groups = dialog(page).locator('.import-chats-group');
	await expect(groups).toHaveCount(1);
	await expect(groups.locator('.import-chats-project')).toHaveText('wakefx');
	await expect(groups).toHaveAttribute('data-project', '/Users/tester/Github/wakefx');
	// Claude Code's two with words of the author's, Codex's three, pi's one.
	await expect(dialog(page).locator('.import-chats-session')).toHaveCount(6);
	await expect(session(page, 'QR login revamp').locator('.import-chats-meta')).toHaveText('Claude Code · claude-opus-4-1 · 5 条');
	await expect(session(page, 'Pi 查一下二维码组件').locator('.import-chats-meta')).toHaveText('pi · gpt-5.5 · 4 条');
	await expect(dialog(page).locator('#import-chats-status')).toHaveText('找到 6 个对话');
	// Found by its words.
	await dialog(page).locator('#import-chats-search').fill('qr login');
	await expect(dialog(page).locator('.import-chats-session')).toHaveCount(1);
	await dialog(page).locator('#import-chats-search').fill('');

	await expect(dialog(page).locator('#import-chats-apply')).toBeDisabled();
	await session(page, 'QR login revamp').locator('input').check();
	await dialog(page).locator('#import-chats-apply').click();
	await expect(dialog(page)).toHaveCount(0);

	// Shown in the panel as it was: what was asked, the step it took (its tool), the answers.
	await expect(pane(page).locator('.ai-title')).toHaveText('QR login revamp');
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText('帮我实现二维码扫描登录,并解释 useEffect() 的清理逻辑');
	await expect(pane(page).locator('.ai-work .ai-work-text')).toHaveText('读了 1 个文件');
	await pane(page).locator('.ai-work').click();
	await expect(pane(page).locator('.ai-tool')).toHaveCount(1);
	await expect(pane(page).locator('.ai-tool .ai-tool-title')).toContainText('Read /Users/tester/Github/wakefx/src/Login.tsx');
	await expect(pane(page).locator('.ai-message').last()).toContainText('已完成');

	// Gone on with: its folder not on this machine, so its AI is told the gist of it (it cannot load its session).
	await pane(page).locator('.ai-input .ProseMirror').fill('上下文：接着说');
	await pane(page).locator('.ai-input .ProseMirror').press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText('这是接着之前的对话说的');
	await expect(pane(page).locator('.ai-message').last()).toContainText('二维码扫描登录');

	// Listed again: imported, not to be ticked; the others still can be.
	await openImport(page);
	await expect(session(page, 'QR login revamp')).toContainText('已导入');
	await expect(session(page, 'QR login revamp').locator('input')).toBeDisabled();
	await session(page, 'Pi 查一下二维码组件').locator('input').check();
	await expect(dialog(page).locator('#import-chats-apply')).toHaveText('导入 1 个');
	await dialog(page).locator('#import-chats-apply').click();
	await expect(pane(page).locator('.ai-title')).toHaveText('Pi 查一下二维码组件的 useEffect() 清理');
	await pane(page).locator('.ai-work').click();
	await expect(pane(page).locator('.ai-tool .ai-tool-title')).toHaveText('rg useEffect src/');

	// Each once among the conversations.
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await expect(page.getByRole('menuitem', { name: /^QR login revamp/u })).toHaveCount(1);
	await page.keyboard.press('Escape');
});
