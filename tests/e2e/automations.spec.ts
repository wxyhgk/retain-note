import { rmSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 定时任务 (the AI panel's 对话记录 menu): a task made, run now (立即运行): the AI (the stand-in,
// tests/e2e/fake-agents/fake-acp.mjs) told its prompt in a conversation named after it; the run in its history, its
// conversation opened in the panel; paused, deleted.

const pane = (page: Page) => page.locator('#side-ai');
const dialog = (page: Page) => page.locator('#automations-dialog');

test.beforeEach(() => {
	resetFixture();
	// The tasks of a test before (beside the test blog's chats).
	rmSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats/automations.json`, { force: true });
});

test('a task made and run now: the AI told its prompt; the run in its history; its conversation opened in the panel; paused, deleted', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();

	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await expect(dialog(page)).toContainText('补跑一次');
	await expect(dialog(page).locator('#automations-list')).toContainText('还没有定时任务');

	// Every day at 08:00 by default, with the panel's AI and model.
	await page.locator('#automation-new').click();
	await page.locator('#automation-name').fill('晨读新论文');
	await page.locator('#automation-prompt').fill('上下文：扫一下 ChemRxiv 上新的论文');
	await expect(page.locator('#automation-agent')).toHaveValue('claude');
	await expect(page.locator('#automation-model')).toHaveValue('small');
	// 工作日: Monday to Friday pressed.
	await page.locator('#automation-preset').selectOption('weekdays');
	await expect(page.locator('.automation-weekday[aria-pressed="true"]')).toHaveCount(5);
	await page.locator('#automation-preset').selectOption('daily');
	await page.locator('#automation-save').click();

	const task = dialog(page).locator('.automation', { hasText: '晨读新论文' });
	await expect(task).toContainText('每天 08:00');
	await expect(task.locator('.automation-when')).toContainText('下次：');

	await task.locator('.automation-run').click();
	await task.locator('.automation-name').click();
	const run = task.locator('.automation-run-entry').first();
	await expect(run).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 });
	await expect(run).toContainText('手动');
	await expect(task.locator('.automation-when')).toContainText('上次：');

	await run.locator('.automation-open-chat').click();
	await expect(dialog(page)).toHaveCount(0);
	await expect(pane(page).locator('.ai-title')).toHaveText('晨读新论文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('扫一下 ChemRxiv 上新的论文');

	// Paused, then deleted (asked first).
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await task.locator('.automation-pause').click();
	await expect(task.locator('.automation-when')).toContainText('已暂停');
	page.once('dialog', (asked) => void asked.accept());
	await task.locator('.automation-delete').click();
	await expect(dialog(page).locator('#automations-list')).toContainText('还没有定时任务');
});

test('a run that found nothing new ([quiet]): its answer one gray line with when it ended, opened to what it said', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await page.locator('#automation-new').click();
	await page.locator('#automation-name').fill('看新论文');
	// The stand-in, told how to say there is nothing new, begins its answer with [quiet].
	await page.locator('#automation-prompt').fill('看看有没有新的论文');
	await page.locator('#automation-save').click();
	const task = dialog(page).locator('.automation', { hasText: '看新论文' });
	await task.locator('.automation-run').click();
	await task.locator('.automation-name').click();
	const run = task.locator('.automation-run-entry').first();
	await expect(run).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 });
	await run.locator('.automation-open-chat').click();

	const quiet = pane(page).locator('.ai-quiet-line');
	await expect(quiet).toHaveText(/^查过了，没有新东西 · \d\d:\d\d$/u);
	await expect(pane(page).locator('.ai-quiet .ai-message')).toHaveCount(0);
	await expect(pane(page)).not.toContainText('[quiet]');
	await quiet.click();
	await expect(pane(page).locator('.ai-quiet .ai-message')).toHaveText('查过了 ChemRxiv，没有新的。');
});
