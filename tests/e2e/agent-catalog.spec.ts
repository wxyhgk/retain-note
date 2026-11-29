import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, workspaceMenu } from './retainnote.ts';

// 设置 › AI › 高级 › 接入更多 AI (shell/dialogs/AgentCatalog.tsx): the official ACP registry's AIs (the tests' own:
// fixtures/acp-registry.json), codeg's logos on them; one connected once its download is agreed to; then among the AIs.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const shots = process.env.E2E_WELCOME_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(() => rmSync(settingsFile(), { force: true }));

async function openAdvanced(page: Page) {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	await dialog.locator('nav [data-section="ai-advanced"]').click();
	const catalog = dialog.locator('#agents-catalog');
	await expect(catalog).toBeVisible();
	return { dialog, catalog };
}

test('接入更多 AI: the registry’s AIs with their logos (those with none under 其他), one connected once agreed to, then among the AIs, on', async ({ page }) => {
	const { dialog, catalog } = await openAdvanced(page);
	// Those it has logos for first, each with its own; what RetainNote has already (Claude) not again.
	const rows = catalog.locator('[data-catalog-agent]');
	await expect(rows).toHaveCount(3);
	await expect(rows.locator('strong')).toHaveText(['OpenCode', 'Gemini CLI', 'Cline']);
	// (Small ones Vite puts in the page as data: images: OpenCode's own, by its title.)
	await expect(rows.first().locator('.agent-logo img').first()).toHaveAttribute('src', /OpenCode/u);
	await expect(catalog.locator('[data-catalog-agent="claude-acp"]')).toHaveCount(0);
	// The rest, under 其他.
	await catalog.getByRole('button', { name: '其他（1 个）' }).click();
	await expect(catalog.locator('[data-catalog-agent="kimchi"] .agent-logo.is-letter')).toHaveText('K');
	// The AIs RetainNote has, each with its logo too.
	await expect(dialog.locator('#agents-list li[data-agent="codex"] .agent-logo img')).toHaveCount(1);
	if (shots) await dialog.screenshot({ path: join(shots, 'agent-catalog.png') });

	// Connected: what it downloads said first, and agreed to.
	let asked = '';
	page.once('dialog', (dialog) => {
		asked = dialog.message();
		void dialog.accept();
	});
	await catalog.locator('[data-catalog-agent="opencode"]').getByRole('button', { name: '接入' }).click();
	await expect(catalog.getByRole('status')).toHaveText('已接入 OpenCode：AI 面板里选 AI 的地方就有它了。');
	expect(asked).toContain('opencode-ai@2.4.2');
	await expect(catalog.locator('[data-catalog-agent="opencode"]')).toContainText('已接入');
	// Among the AIs above, on; kept in the settings as the command the registry gives.
	await expect(dialog.getByRole('switch', { name: '在 AI 面板里用 OpenCode' })).toBeChecked();
	const saved = JSON.parse(readFileSync(settingsFile(), 'utf8')).agents;
	expect(saved.list.find((agent: { id: string }) => agent.id === 'opencode').acp).toBe('"npx" "--yes" "opencode-ai@2.4.2" "acp"');

	// In the AI panel, its logo among the AIs to choose from.
	await page.keyboard.press('Escape');
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(page.locator('#side-ai .ai-welcome-agent[aria-label="OpenCode"] .agent-logo img').first()).toHaveAttribute('src', /OpenCode/u);
});

test('接入更多 AI, said no to: nothing connected', async ({ page }) => {
	const { catalog } = await openAdvanced(page);
	page.once('dialog', (dialog) => void dialog.dismiss());
	await catalog.locator('[data-catalog-agent="gemini"]').getByRole('button', { name: '接入' }).click();
	await expect(catalog.locator('[data-catalog-agent="gemini"]').getByRole('button', { name: '接入' })).toBeVisible();
	// (Other settings may have been written meanwhile: no AI of the registry among them.)
	let saved: { agents?: { list?: Array<{ id: string }> } } = {};
	try {
		saved = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	} catch {
		// None written.
	}
	expect(saved.agents?.list ?? []).toEqual([]);
});
