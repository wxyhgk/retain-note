import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, workspaceMenu } from './retainnote.ts';

// 设置 › AI › 接入更多 AI (shell/dialogs/AgentCatalog.tsx): the official ACP registry's AIs (the tests' own:
// fixtures/acp-registry.json), codeg's logos on them; one connected once its download is agreed to; then in the list of AIs.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const shots = process.env.E2E_WELCOME_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(() => rmSync(settingsFile(), { force: true }));

/** 设置 › AI, 接入更多 AI chosen at the foot of its list of AIs. */
async function openCatalog(page: Page) {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	await dialog.locator('nav [data-section="ai"]').click();
	await dialog.locator('[data-config-key="catalog"]').click();
	const catalog = dialog.locator('#agents-catalog');
	await expect(catalog).toBeVisible();
	return { dialog, catalog };
}

test('接入更多 AI: the registry’s AIs with their logos (those with none under 其他), one connected once agreed to, then among the AIs, on', async ({ page }) => {
	const { dialog, catalog } = await openCatalog(page);
	// Those it has logos for first, each with its own; what RetainNote has already (Claude, OpenCode) not again.
	const rows = catalog.locator('[data-catalog-agent]');
	await expect(rows).toHaveCount(2);
	await expect(rows.locator('strong')).toHaveText(['Gemini CLI', 'Cline']);
	await expect(rows.first().locator('.agent-logo img').first()).toHaveAttribute('src', /^(data:|\/)/u);
	await expect(catalog.locator('[data-catalog-agent="claude-acp"]')).toHaveCount(0);
	await expect(catalog.locator('[data-catalog-agent="opencode"]')).toHaveCount(0);
	// The rest, under 其他.
	await catalog.getByRole('button', { name: '其他（1 个）' }).click();
	await expect(catalog.locator('[data-catalog-agent="kimchi"] .agent-logo.is-letter')).toHaveText('K');
	// The AIs RetainNote has, each with its logo too.
	await expect(dialog.locator('#agents-list li[data-agent="codex"] .agent-logo img')).toHaveCount(1);
	if (shots) await dialog.screenshot({ path: join(shots, 'agent-catalog.png') });

	// Connected: what it downloads said first, and agreed to.
	await catalog.locator('[data-catalog-agent="cline"]').getByRole('button', { name: '接入' }).click();
	await expect(page.locator('#ask-confirm')).toContainText('cline@1.0.0');
	await page.locator('#ask-confirm [data-confirm="yes"]').click();
	await expect(catalog.getByRole('status')).toHaveText('已接入 Cline：AI 面板里选 AI 的地方就有它了。');
	await expect(catalog.locator('[data-catalog-agent="cline"]')).toContainText('已接入');
	// In the list of AIs, on; kept in the settings as the command the registry gives. Chosen: what it said of itself.
	await dialog.locator('#agents-list li[data-agent="cline"] [data-config-key]').click();
	await expect(dialog.getByRole('switch', { name: '在 AI 面板里用 Cline' })).toBeChecked();
	await expect(dialog.locator('[data-config-pane="cline"] [data-standing]')).toHaveText('能用');
	const saved = JSON.parse(readFileSync(settingsFile(), 'utf8')).agents;
	expect(saved.list.find((agent: { id: string }) => agent.id === 'cline').acp).toBe('"npx" "--yes" "cline@1.0.0" "--acp"');

	// In the AI panel, its logo among the AIs to choose from.
	await page.keyboard.press('Escape');
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(page.locator('#side-ai .ai-welcome-agent[aria-label="Cline"] .agent-logo img').first()).toHaveAttribute('src', /^(data:|\/)/u);
});

test('接入更多 AI, said no to: nothing connected', async ({ page }) => {
	const { catalog } = await openCatalog(page);
	await catalog.locator('[data-catalog-agent="gemini"]').getByRole('button', { name: '接入' }).click();
	// Asked first, the keys on 取消; the settings behind it stay.
	await expect(page.locator('#ask-confirm [data-confirm="no"]')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.locator('#ask-confirm')).toHaveCount(0);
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
