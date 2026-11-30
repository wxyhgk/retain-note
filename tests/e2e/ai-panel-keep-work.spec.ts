import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

/**
 * Work kept going, after t3code (MIT; THIRD_PARTY_NOTICES.md): a turn its usage limit stopped, said above the input
 * with when it resets, gone on with then unless unticked; 设置 › AI › 高级's 重启后接着做.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const card = (page: Page) => pane(page).locator('.ai-dock .ai-limit');
const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

test('its usage limit reached: said above the input with when it resets; unticked, not gone on with (kept so after a reload); 换个模型 opens the model menu', async ({ page }) => {
	await openAi(page);
	await tell(page, '额度用完很久');
	await expect(card(page)).toBeVisible();
	// Said once in the conversation, gray, with no ways on of its own: those are the card's.
	const said = pane(page).locator('.ai-failed.is-limit');
	await expect(said.locator('.ai-failed-title')).toHaveText('额度用完了');
	await expect(said.locator('button')).toHaveCount(0);
	await expect(pane(page).locator('.ai-failed .ai-error')).toHaveCount(0);
	await expect(card(page).getByRole('button', { name: '重试' })).toHaveCount(0);
	// In two and a half hours: its time (today's, or its day's too).
	await expect(card(page).locator('.ai-limit-title')).toHaveText(/^额度用完了 · (?:\d{1,2}月\d{1,2}日 )?\d{1,2}:\d{2} 恢复$/u);
	const auto = card(page).getByRole('checkbox', { name: '到点自动接着做' });
	await expect(auto).toBeChecked();
	await auto.uncheck();
	await expect(auto).not.toBeChecked();
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(card(page).getByRole('checkbox', { name: '到点自动接着做' })).not.toBeChecked();
	await card(page).getByRole('button', { name: '换个模型' }).click();
	await expect(page.locator('.ai-picker .ai-picker-purpose')).toContainText('换个模型重试');
});

test('its usage limit reached for a moment: gone on with on its own once it resets, said so; the card gone', async ({ page }) => {
	await openAi(page);
	await tell(page, '额度用完');
	await expect(card(page)).toBeVisible();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('额度恢复后接着做完了', { timeout: 15_000 });
	await expect(pane(page).getByText('额度恢复了，接着做')).toBeVisible();
	await expect(card(page)).toHaveCount(0);
});

test('设置 › AI › 通用 › 更多: 重启后接着做, on unless turned off', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	await dialog.locator('nav [data-section="ai"]').click();
	await dialog.locator('[data-config-key="general"]').click();
	// Seldom changed: folded under 更多.
	await expect(dialog.getByRole('switch', { name: '重启后接着做' })).toHaveCount(0);
	await dialog.locator('[data-fold-trigger="agents-more"]').click();
	const goOn = dialog.getByRole('switch', { name: '重启后接着做' });
	await expect(goOn).toBeChecked();
	await goOn.click();
	await expect(goOn).not.toBeChecked();
	await expect(dialog.locator('#agents-status')).toContainText('已保存');
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).agents.goOnAfterRestart).toBe(false);
});
