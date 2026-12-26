import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// What a turn changed in the conversation's own working folder (an empty folder of its own since 4ee4fd75), listed
// with what it changed in the notes (改了 N 个文件): under 对话文件夹, by its path from that folder; its change looked
// at, the file opened, undone, gone back to (packages/agents/turn-checkpoints.mjs, server/ai/workspace-checkpoints.mjs).
// The stand-in AI's 「两处写文件」: tests/e2e/fake-agents/fake-acp.mjs.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('a file written in its own folder: listed under 对话文件夹 beside the note, its change looked at and opened, undone alone, gone back to with the note', async ({ page }) => {
	const blog = process.env.RETAINNOTE_BLOG_DIR as string;
	// Named anew each time: one left by a run before, written the same, would be no change.
	const key = `ws-${randomUUID().slice(0, 8)}`;
	const note = `${key}.md`;
	const result = `out/${key}.txt`;
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await tell(page, `两处写文件 ${result} ${note}：第一版`);
	const changes = pane(page).locator('.ai-changes');
	await expect(changes).toHaveCount(1);
	// Both counted, their lines too.
	await expect(changes.first().locator('.ai-changes-head')).toHaveText(/改了 2 个文件\s*\+2/u);
	// Where it works: its conversation's own folder (its record says).
	const id = await page.evaluate(() => localStorage.getItem('retainnote.ai.conversation'));
	const record = join(`${blog}-chats`, id ?? '', 'ai', 'conversation.json');
	await expect.poll(() => (existsSync(record) ? ((JSON.parse(readFileSync(record, 'utf8')) as { cwd?: string }).cwd ?? '') : '')).toContain('conversation-workspaces');
	const own = join((JSON.parse(readFileSync(record, 'utf8')) as { cwd: string }).cwd, result);
	expect(readFileSync(own, 'utf8')).toBe('第一版\n');

	// Opened: the note's by its path, the folder's under 对话文件夹 by its path from there.
	await changes.first().locator('.ai-changes-head').click();
	const first = changes.first().locator('.ai-changes-body');
	await expect(first.locator('.ai-changes-group')).toHaveText(['笔记', '对话文件夹']);
	await expect(first.locator('ul[data-changes-where="notes"] .ai-change-path')).toHaveText([note]);
	await expect(first.locator('ul[data-changes-where="workspace"] .ai-change-path')).toHaveText([result]);

	// Changed again: its change (before and after the turn) looked at in the list and in the file view.
	await tell(page, `两处写文件 ${result} ${note}：第二版`);
	await expect(changes).toHaveCount(2);
	const second = changes.nth(1);
	await second.locator('.ai-changes-head').click();
	const folder = second.locator('ul[data-changes-where="workspace"]');
	await folder.locator('.ai-change-path').click();
	await expect(folder.locator('.ai-diff-line.is-added')).toHaveText([/第二版/u]);
	await expect(folder.locator('.ai-diff-line.is-removed')).toHaveText([/第一版/u]);
	await folder.getByRole('button', { name: `查看 ${result}` }).click();
	const view = page.locator('.ai-file-view');
	await expect(view.getByRole('tab', { name: '改动' })).toHaveAttribute('aria-selected', 'true');
	await expect(view.locator('.ai-diff-line.is-added')).toHaveText([/第二版/u]);
	await expect(view.locator('.ai-diff-line.is-removed')).toHaveText([/第一版/u]);
	await view.getByRole('tab', { name: '完整文件' }).click();
	await expect(view.locator('.ai-file-line')).toHaveText(['1第二版']);
	await view.getByRole('button', { name: '关上' }).click();
	await expect(view).toHaveCount(0);
	// The note's, opened the same way: found in the notes (its path is from them), not in the conversation's folder.
	await second.locator('ul[data-changes-where="notes"]').getByRole('button', { name: `查看 ${note}` }).click();
	await expect(view.locator('.ai-diff-line.is-added')).toHaveText([/第二版/u]);
	await view.getByRole('tab', { name: '完整文件' }).click();
	await expect(view.locator('.ai-file-line')).toHaveText(['1第二版']);
	await expect(view.locator('.ai-file-path')).toHaveAttribute('title', new RegExp(`/${note.replace(/\./gu, '\\.')}$`, 'u'));
	await view.getByRole('button', { name: '关上' }).click();
	await expect(view).toHaveCount(0);

	// Undone alone: the folder's file as it was before the turn, the note left.
	await folder.getByRole('button', { name: '撤销', exact: true }).click();
	await expect(folder.locator('.ai-change-undone')).toHaveText('已撤销');
	await expect(second.locator('.ai-changes-head')).toContainText('撤销了 1 个');
	await expect.poll(() => readFileSync(own, 'utf8')).toBe('第一版\n');
	expect(readFileSync(join(blog, note), 'utf8')).toBe('第二版\n');

	// Gone back to before the first thing said, the files too: asked with both (the folder's said to be there), both
	// made since taken away.
	const said = pane(page).locator('.ai-user');
	await said.first().hover();
	await said.first().getByRole('button', { name: '回到这里，改一改再问' }).click();
	const dialog = page.locator('#rewind-dialog');
	await expect(dialog.locator('#rewind-files li')).toHaveText([note, `对话文件夹/${result}`]);
	await dialog.getByRole('button', { name: '对话和文件一起退回' }).click();
	await expect(said).toHaveCount(0);
	await expect(input(page)).toHaveText(`两处写文件 ${result} ${note}：第一版`);
	await expect.poll(() => existsSync(own)).toBe(false);
	expect(existsSync(join(blog, note))).toBe(false);
});
