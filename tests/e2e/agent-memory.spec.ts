import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 记忆: the AIs' memory across conversations (the tests' copy: <blog>-agents/memory/), its index and the preferences
// told each conversation as it begins; what a turn writes into it shown after the turn (记下了), to be undone. The AI is
// a stand-in (fake-agents/fake-acp.mjs: 「上下文」 says back what it was told, 「记一条」 adds a line to the index).

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const folder = () => join(`${process.env.RETAINNOTE_BLOG_DIR}-agents`, 'memory');
const index = () => join(folder(), 'MEMORY.md');

async function say(page: Page, text: string) {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => {
	resetFixture();
	rmSync(folder(), { recursive: true, force: true });
});

test.afterAll(() => rmSync(folder(), { recursive: true, force: true }));

test('the memory told as a conversation begins (once, again when it changed); what the AI wrote into it shown after the turn, 撤销 puts it back', async ({ page }) => {
	mkdirSync(folder(), { recursive: true });
	writeFileSync(index(), '# 记忆\n\n- 2026-11-20 HF 推导做到第三章（来源 chat-1；已确认）\n');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();

	// Told what the memory is for, and its index as it is.
	await say(page, '上下文 一');
	const first = pane(page).locator('.ai-message').last();
	await expect(first).toContainText('是你跨对话的记忆文件夹');
	await expect(first).toContainText('HF 推导做到第三章');
	await expect(first).toContainText('</retainnote-context>');
	// Not again while it is the same.
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await say(page, '上下文 二');
	await expect(pane(page).locator('.ai-message')).toHaveCount(2);
	const second = pane(page).locator('.ai-message').last();
	await expect(second.locator('code')).toContainText('上下文 二');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await expect(second).not.toContainText('是你跨对话的记忆文件夹');
	await expect(second).not.toContainText('HF 推导做到第三章');

	// The AI remembers something: 记下了, the line it added.
	await say(page, '记一条 2026-11-22 xtb 预优化后再上 DFT 才收敛（待确认）');
	await expect(pane(page).locator('.ai-message').last()).toContainText('记下了：');
	const card = pane(page).locator('.ai-remembered');
	await expect(card).toBeVisible();
	await expect(card.locator('.ai-remembered-title')).toHaveText('记下了');
	await expect(card.locator('.ai-remembered-files')).toHaveText('MEMORY.md');
	await expect(card.locator('.ai-remembered-line.is-added')).toHaveText('- 2026-11-22 xtb 预优化后再上 DFT 才收敛（待确认）');
	expect(readFileSync(index(), 'utf8')).toContain('xtb 预优化');

	// 查看记忆: the 记忆 window, on the file it wrote.
	await card.getByRole('button', { name: '查看记忆' }).click();
	await expect(page.locator('#memory-settings [data-memory-file="MEMORY.md"] .memory-entry', { hasText: 'xtb 预优化后再上 DFT' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#memory-dialog')).toBeHidden();

	// Changed, so told again with the next thing said.
	await say(page, '上下文 三');
	await expect(pane(page).locator('.ai-message').last()).toContainText('xtb 预优化后再上 DFT');

	// 撤销: the index as it was.
	await card.getByRole('button', { name: '撤销' }).click();
	await expect(card.locator('.ai-remembered-title')).toHaveText('撤销了记忆的改动');
	await expect(card.getByRole('button', { name: '撤销' })).toHaveCount(0);
	expect(readFileSync(index(), 'utf8')).toBe('# 记忆\n\n- 2026-11-20 HF 推导做到第三章（来源 chat-1；已确认）\n');
});

test('nothing remembered yet: told the memory is empty; the first thing remembered begins its index, 撤销 takes it out again', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await say(page, '上下文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('MEMORY.md：还没有。');
	await expect(pane(page).locator('.ai-message').last()).toContainText('</retainnote-context>');
	await say(page, '记一条 回复一律用中文');
	const card = pane(page).locator('.ai-remembered');
	await expect(card.locator('.ai-remembered-path')).toHaveText('新建 MEMORY.md');
	await expect(card.locator('.ai-remembered-line.is-added')).toHaveText(['# 记忆', '- 回复一律用中文']);
	await card.getByRole('button', { name: '撤销' }).click();
	await expect(card.locator('.ai-remembered-title')).toHaveText('撤销了记忆的改动');
	expect(existsSync(index())).toBe(false);
});
