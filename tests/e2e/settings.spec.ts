import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, openSettings, resetFixture, workspaceMenu } from './retainnote.ts';

// 设置: six pages in a column (通用, AI, 自动帮你做, 连接, 插件, and 诊断 at its foot), no groups; a search above them that
// finds cards, not pages, and goes to the one chosen, pointing at it; what is seldom changed folded under 高级 or 更多;
// the parts' old names (openSettings('ai-search'), 'notion', 'upkeep-errors'…) still landing on their cards.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

/** shell/dialogs/ask.ts's openSettings, as the RetainNote calls it (an error's 去设置, the welcome's cards, ⌘K…). */
async function openAt(page: Page, section: string, card?: string): Promise<void> {
	const ask = '/src/retainnote/shell/dialogs/ask.ts';
	await page.evaluate(async ([url, section, card]) => (await import(url!)).openSettings(section, card), [ask, section, card] as const);
	await expect(page.locator('#settings-dialog')).toBeVisible();
}

const pointedAt = (page: Page, card: string) => page.locator(`#settings-dialog [data-settings-card="${card}"]`);

test('the workspace and both document titles use RetainNote from the first render', async ({ page }) => {
	for (const path of ['/retainnote', '/retainnote/window']) {
		const response = await page.request.get(path);
		expect(response.ok()).toBe(true);
		const html = await response.text();
		expect(html).toContain('<title>RetainNote</title>');
		if (path === '/retainnote') expect(html).toMatch(/id="workspace-menu"[^>]+aria-label="RetainNote"/u);
	}
	await openRetainNote(page);
	await expect(page).toHaveTitle('RetainNote');
	const menu = page.locator('#workspace-menu');
	await expect(menu).toHaveText('RetainNote');
	await expect(menu).toHaveAccessibleName('RetainNote');
	await expect(menu.locator('img')).toHaveJSProperty('complete', true);
	expect(await menu.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
	await page.locator('.retainnote-shell').evaluate(shell => (shell as HTMLElement).style.setProperty('--retainnote-sidebar-width', '180px'));
	await expect(menu.locator('strong')).toBeHidden();
	await expect(menu.locator('img')).toBeVisible();
	await expect(menu).toHaveAccessibleName('RetainNote');
});

test('one 设置 in the workspace menu: six pages in a column, no groups, 诊断 at its foot; each shown beside it', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#workspace-menu').click();
	// The three that were in the menu are one now.
	await expect(page.locator('#open-settings')).toHaveText('设置');
	await expect(page.locator('#open-plugins, #open-ai-settings, #open-locale')).toHaveCount(0);
	await page.locator('#open-settings').click();

	const dialog = page.locator('#settings-dialog');
	const nav = dialog.locator('nav [data-section]');
	await expect(nav).toHaveText(['通用', 'AI', '自动帮你做', '连接', '插件', '诊断']);
	// No group headings any more.
	for (const group of ['偏好', '扩展', '维护']) await expect(dialog.locator('nav').getByText(group, { exact: true })).toHaveCount(0);
	// 诊断 at the foot of the column, away from the others.
	const plugins = (await nav.filter({ hasText: '插件' }).boundingBox())!;
	const upkeep = (await nav.filter({ hasText: '诊断' }).boundingBox())!;
	const column = (await dialog.locator('nav').boundingBox())!;
	expect(upkeep.y - (plugins.y + plugins.height)).toBeGreaterThan(100);
	expect(column.y + column.height - (upkeep.y + upkeep.height)).toBeLessThan(16);

	// 通用 first: 语言 a line at its top, the search with the keys.
	await expect(dialog.locator('nav [aria-current="page"]')).toContainText('通用');
	await expect(dialog.locator('#settings-page-general #settings-locale #retainnote-locale')).toBeVisible();
	await expect(dialog.locator('#settings-search')).toBeFocused();
	// The page description stays accessible. Each value is shown once, on its own control.
	const general = dialog.locator('#settings-page-general');
	await expect(general.locator('[data-slot="dialog-description"]')).toHaveText('界面语言、外观、打字时的帮手，和所有 AI 都一样的设置。');
	await expect(dialog).toHaveAccessibleDescription('界面语言、外观、打字时的帮手，和所有 AI 都一样的设置。');
	await expect(general.locator('[aria-label="当前状态"]')).toHaveCount(0);
	// Keep exceptions visible and put instructions in keyboard-accessible help.
	await expect(general.locator('#settings-theme header svg').first()).toBeVisible();
	await expect(general.locator('#editing-pairs')).toContainText('自动配对括号和引号');
	await expect(general.locator('#editing-pairs')).toContainText('公式、代码里不配对');
	const hint = general.getByRole('button', { name: '自动配对括号和引号说明' });
	await hint.focus();
	await expect(page.getByRole('tooltip')).toContainText('按 Tab 跳出');
	await hint.press('Escape');
	await expect(page.getByRole('tooltip')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	// 打开文件, seldom changed, under 更多.
	await expect(dialog.locator('#settings-files')).toHaveCount(0);
	await dialog.locator('[data-fold-trigger="general-more"]').click();
	await expect(dialog.locator('#settings-files #file-open-click')).toBeVisible();

	for (const [section, shown] of [
		['ai', '#config-center'],
		['auto', '#settings-ai-memory #memory-on'],
		['connect', '#settings-reach #qq-state'],
		['plugins', '#settings-plugins .plugin-row[data-plugin="job"]'],
		['upkeep', '#settings-upkeep-files #files-check'],
	]) {
		await dialog.locator(`nav [data-section="${section}"]`).click();
		await expect(dialog.locator(`#settings-page-${section} ${shown}`)).toBeVisible();
	}

	// Saved on the AI page (识别图片), it stays open, saying so; opened again, what was saved is shown.
	await dialog.locator('nav [data-section="ai"]').click();
	await dialog.locator('[data-config-key="ai-vision"]').click();
	await dialog.locator('#ai-provider').selectOption('openai');
	await dialog.locator('#ai-model').fill('qwen-vl-max');
	await dialog.locator('#ai-settings-save').click();
	await expect(dialog.locator('#ai-settings-status')).toHaveText('已保存');
	await expect(dialog).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await openSettings(page, 'ai-vision');
	await expect(dialog.locator('#ai-model')).toHaveValue('qwen-vl-max');
});

test('the search finds cards, not pages: ↵ shows the first one’s page and points at it, a fold opened for it; Esc empties it', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	const search = dialog.locator('#settings-search');
	const results = dialog.locator('[data-settings-result]');

	// By what they are about, not only their names; each says its page.
	await search.fill('key');
	// Where each AI's keys go (its page's 用哪个模型来源) among them.
	await expect(results.locator('span:first-of-type')).toHaveText(['Claude Code', 'pi 用哪个模型来源', 'Claude Code 用哪个模型来源', 'Codex 用哪个模型来源', 'OpenCode 用哪个模型来源', '识别图片', 'Notion']);
	await expect(results.nth(5)).toContainText('AI');
	await expect(results.nth(6)).toContainText('连接');
	await expect(dialog.locator('nav [data-section]')).toHaveCount(0);
	// ↓↓ ↵: Claude Code's services, on the AI page, Claude Code chosen in its list, the card pointed at.
	await search.press('ArrowDown');
	await search.press('ArrowDown');
	await expect(results.nth(2)).toHaveAttribute('aria-selected', 'true');
	await search.press('Enter');
	await expect(dialog.locator('[data-config-key="claude"]')).toHaveAttribute('aria-current', 'true');
	await expect(pointedAt(page, 'agent-services-claude')).toHaveClass(/is-pointed/u);
	// 识别图片 (one of 设置 › AI's foot), on the AI page, chosen in its list and pointed at.
	await search.fill('识别图片');
	await expect(results.locator('span:first-of-type')).toHaveText(['识别图片']);
	await search.press('Enter');
	await expect(dialog.locator('#settings-page-ai')).toBeVisible();
	await expect(dialog.locator('[data-config-key="ai-vision"]')).toHaveAttribute('aria-current', 'true');
	await expect(pointedAt(page, 'ai-vision')).toHaveClass(/is-pointed/u);

	// A card under a fold: the fold opened, the card pointed at.
	await search.fill('免打扰');
	await expect(results.locator('span:first-of-type')).toHaveText(['QQ、Telegram 和主动消息']);
	await search.press('Enter');
	await expect(pointedAt(page, 'reach')).toHaveClass(/is-pointed/u);
	await search.fill('csv');
	await results.filter({ hasText: 'CSV 规则扩展' }).click();
	await expect(dialog.locator('#settings-page-plugins')).toBeVisible();
	await expect(pointedAt(page, 'rule-extensions')).toBeVisible();
	await expect(pointedAt(page, 'rule-extensions')).toHaveClass(/is-pointed/u);
	// Clicked, as ↵: 重启后接着做, the same for every AI, on 通用 (under its 更多, opened for it).
	await search.fill('重启');
	await expect(results.filter({ hasText: '重启后接着做' })).toContainText('通用');
	await results.filter({ hasText: '重启后接着做' }).click();
	await expect(dialog.locator('#settings-page-general')).toBeVisible();
	await expect(dialog.getByRole('switch', { name: '重启后接着做' })).toBeVisible();
	await expect(pointedAt(page, 'agents-go-on')).toHaveClass(/is-pointed/u);
	// A tab of 诊断.
	await search.fill('出错');
	await search.press('Enter');
	await expect(dialog.locator('[data-settings-tab="upkeep-errors"]')).toHaveAttribute('aria-selected', 'true');
	await expect(dialog.locator('#settings-upkeep-errors #errors-settings')).toBeVisible();

	await search.fill('没有这种设置');
	await expect(results).toHaveCount(0);
	await expect(dialog.locator('nav')).toContainText('没有找到「没有这种设置」');
	// Esc in the search: emptied, the pages back, 设置 still open.
	await search.press('Escape');
	await expect(search).toHaveValue('');
	await expect(dialog).toBeVisible();
	await expect(dialog.locator('nav [data-section]')).toHaveCount(6);
});

test('the parts’ old names still land on their cards: page shown, fold opened, AI chosen, tab chosen, card pointed at', async ({ page }) => {
	await openRetainNote(page);
	const dialog = page.locator('#settings-dialog');
	const cases: Array<[string, string | undefined, string, string]> = [
		['locale', undefined, 'general', 'locale'],
		['files', undefined, 'general', 'files'],
		['ai-models', 'claude', 'ai', 'claude'],
		// What was 设置 › AI › 通用 (2026-12-03): on 设置 › 通用 now.
		['ai-models', 'agents-go-on', 'general', 'agents-go-on'],
		['ai', 'agents-default', 'general', 'agents-default'],
		['ai-search', undefined, 'ai', 'ai-search'],
		['ai-usage', undefined, 'ai', 'ai-usage'],
		['ai-memory', undefined, 'auto', 'ai-memory'],
		['ai-chats', undefined, 'auto', 'ai-chats'],
		['ai-brief', undefined, 'auto', 'ai-brief'],
		['notion', undefined, 'connect', 'notion'],
		['remote', undefined, 'connect', 'remote'],
		['plugins', 'capabilities', 'plugins', 'capabilities'],
		['upkeep-storage', undefined, 'upkeep', 'upkeep-storage'],
	];
	for (const [section, card, shown, pointed] of cases) {
		await openAt(page, section, card);
		await expect(dialog.locator(`nav [data-section="${shown}"]`)).toHaveAttribute('aria-current', 'page');
		await expect(pointedAt(page, pointed)).toBeVisible();
		await expect(pointedAt(page, pointed)).toHaveClass(/is-pointed/u);
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	}
	// The AI panel's 设置 › AI (no card): the AI page, nothing pointed at; 插件 alone: its page.
	await openAt(page, 'ai-models');
	await expect(dialog.locator('nav [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	await expect(dialog.locator('.is-pointed')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await openAt(page, 'plugins');
	await expect(dialog.locator('#settings-plugins .plugin-row').first()).toBeVisible();
	await expect(dialog.locator('[data-fold-trigger="plugins-advanced"]')).toHaveAttribute('aria-expanded', 'false');
	// Asked again while open, for another card of the same part: there.
	await openAt(page, 'ai-models', 'codex');
	await expect(dialog.locator('[data-config-key="codex"]')).toHaveAttribute('aria-current', 'true');
	await openAt(page, 'ai-models', 'pi');
	await expect(dialog.locator('[data-config-key="pi"]')).toHaveAttribute('aria-current', 'true');
	await expect(pointedAt(page, 'pi')).toHaveClass(/is-pointed/u);
});

test('自动帮你做 says what it needs: a cheap model (自动: DeepSeek’s, by a DeepSeek service of 设置 › AI); 去填 key goes there (pi’s services)', async ({ page }) => {
	await openRetainNote(page);
	const auto = await openSettings(page, 'auto');
	const note = auto.locator('#cheap-model-line');
	await expect(note).toHaveAttribute('data-ready', 'false');
	await expect(note).toContainText('还没有便宜的模型');
	// How to get one, said under 用哪个.
	await expect(auto.locator('#cheap-model-use-row')).toContainText('DeepSeek 的 API key');
	await note.locator('#settings-cheap-model-go').click();
	await expect(page.locator('#settings-dialog nav [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('[data-config-key="pi"]')).toHaveAttribute('aria-current', 'true');
	await expect(page.getByTestId('agent-services-pi')).toHaveClass(/is-pointed/u);
});

test('设置 › AI: the AIs beside pi in the AI panel, each on or off from the head of its page', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	await dialog.locator('nav [data-section="ai"]').click();
	const rows = dialog.locator('#agents-list li');
	await expect(rows.locator('strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex']);
	// No switch in the list (one line each); pi is always there: none on its page either.
	await expect(rows.locator('[role="switch"]')).toHaveCount(0);
	await expect(dialog.locator('[data-config-pane="pi"] header [role="switch"]')).toHaveCount(0);
	// Nothing saved: as the tests start (RETAINNOTE_AGENTS_ON), both on.
	await dialog.locator('[data-config-key="codex"]').click();
	const codex = dialog.getByRole('switch', { name: '在 AI 面板里用 Codex' });
	await expect(codex).toBeChecked();
	await codex.click();
	await expect(codex).not.toBeChecked();
	await expect(dialog.locator('#agents-status')).toContainText('已保存');
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).agents).toEqual({ on: ['claude'] });
	// The panel's AIs: pi first, Claude still, Codex no longer.
	await page.keyboard.press('Escape');
	await page.reload();
	await page.locator('#side-tab-ai').click();
	const listed = await page.evaluate(async () => ((await (await fetch('/api/retainnote/conversations')).json()) as { agents: Array<{ id: string }> }).agents.map((agent) => agent.id));
	expect(listed).toEqual(['pi', 'claude']);
});
