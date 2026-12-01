import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, workspaceMenu } from './retainnote.ts';

// 设置 › AI as one place for the AIs (shell/dialogs/ModelsSettings.tsx): the AIs listed at the left, each
// with where it stands in a word and its switch; the one chosen set up at the right; pi's services as a gallery
// (PiSettings.tsx). The AIs are the tests' stand-ins (RETAINNOTE_AGENTS_ON: Claude Code and Codex on); no key is
// ever sent anywhere: a key saved here only goes to the test server's settings.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const saved = () => JSON.parse(readFileSync(settingsFile(), 'utf8'));
const shots = process.env.E2E_CONFIG_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(async ({ request }) => {
	// A sign-in begun by a deep link: given up (it is the test server's, shared by the tests after), signed out.
	await request.post('/api/retainnote/deepseek-account/cancel', { data: {} });
	await request.post('/api/retainnote/deepseek-account/sign-out', { data: {} });
	rmSync(settingsFile(), { force: true });
});

async function openCenter(page: Page): Promise<Locator> {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	await page.locator('#settings-dialog nav [data-section="ai"]').click();
	const center = page.locator('#settings-dialog #config-center');
	await expect(center).toBeVisible();
	return center;
}

const row = (center: Locator, agent: string) => center.locator(`#agents-list li[data-agent="${agent}"]`);
const standing = (center: Locator, agent: string) => row(center, agent).locator('[data-standing]');
const choose = (center: Locator, agent: string) => row(center, agent).locator('[data-config-key]').click();

test('the AIs at the left, each where it stands in a word; one chosen, its settings at the right; turned on and off', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 860 });
	const center = await openCenter(page);
	await expect(center.locator('#agents-list > li strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex']);
	// The tests turn on Claude Code and Codex only; pi uses this machine's own settings until a service is chosen.
	await expect(standing(center, 'opencode')).toHaveText('没打开');
	await expect(standing(center, 'deepseek-harness')).toHaveText('没打开');
	await expect(standing(center, 'pi')).toHaveText('用本机设置');
	await expect(standing(center, 'claude')).not.toHaveText('');
	await expect(standing(center, 'codex')).not.toHaveText('');
	// pi is always in the panel: no switch for it.
	await expect(row(center, 'pi').getByRole('switch')).toHaveCount(0);
	// OpenCode first, at the right: off, its own button the one way to use it (no second 「打开」 saying the same).
	const opencode = center.locator('[data-config-pane="opencode"]');
	await expect(opencode).toBeVisible();
	await expect(opencode.locator('h3')).toHaveText('OpenCode');
	await expect(opencode).not.toContainText('AI 面板里还没有 OpenCode');
	await expect(opencode.getByRole('button', { name: '在 AI 面板里用它' })).toBeVisible();
	if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-opencode.png') });

	// On from its row: there (the stand-in), it can answer.
	await row(center, 'opencode').getByRole('switch', { name: '在 AI 面板里用 OpenCode' }).click();
	await expect(standing(center, 'opencode')).toHaveText('能用');
	await expect(center.locator('#agents-status')).toContainText('已保存');
	expect(saved().agents.on).toEqual(['claude', 'codex', 'opencode']);

	// Another chosen: its settings, the first's hidden; on from its own pane.
	await choose(center, 'deepseek-harness');
	const deepseek = center.locator('[data-config-pane="deepseek"]');
	await expect(deepseek).toBeVisible();
	await expect(opencode).toBeHidden();
	await expect(row(center, 'deepseek-harness').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(deepseek.locator('h3')).toHaveText('DeepSeek推荐');
	await expect(center.getByTestId('deepseek-account')).toBeVisible();
	// (Signing in turns it on; here from its row's switch.)
	await expect(deepseek.getByRole('button', { name: '打开', exact: true })).toHaveCount(0);
	await row(center, 'deepseek-harness').getByRole('switch').click();
	await expect(standing(center, 'deepseek-harness')).toHaveText('要登录');
	await expect(deepseek.locator('header [data-standing]')).toHaveText('要登录');
	await expect(row(center, 'deepseek-harness').getByRole('switch')).toBeChecked();

	// Off from its row: said there and at the right.
	await choose(center, 'codex');
	await expect(center.getByTestId('models-codex')).toBeVisible();
	await row(center, 'codex').getByRole('switch').click();
	await expect(standing(center, 'codex')).toHaveText('没打开');
	await expect(center.locator('[data-config-pane="codex"]')).toContainText('AI 面板里还没有 Codex');
	expect(saved().agents.on).toEqual(['claude', 'deepseek-harness', 'opencode']);

	// The foot of the list: 通用 (重启后接着做 under 更多), 识别图片, 按意思搜, 用量, 接入更多 AI (the registry).
	await expect(center.locator('#config-foot [data-config-key]')).toHaveText(['通用', '识别图片', '按意思搜', '用量', '接入更多 AI']);
	await center.locator('[data-config-key="general"]').click();
	await center.locator('[data-fold-trigger="agents-more"]').click();
	await expect(center.locator('#agents-go-on').getByRole('switch', { name: '重启后接着做' })).toBeChecked();
	await center.locator('[data-config-key="ai-vision"]').click();
	await expect(center.locator('#settings-ai-vision #ai-provider')).toBeVisible();
	await center.locator('[data-config-key="ai-search"]').click();
	await expect(center.locator('#settings-ai-search #semantic-base-url')).toBeVisible();
	await center.locator('[data-config-key="ai-usage"]').click();
	await expect(center.locator('#settings-ai-usage #usage-settings')).toBeVisible();
	await center.locator('[data-config-key="catalog"]').click();
	await expect(center.locator('#agents-catalog [data-catalog-agent]').first()).toBeVisible();
	if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-catalog.png') });
});

test('pi’s services as a gallery: grouped, found by name, pinyin or English, one chosen and its key saved (never shown back)', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 860 });
	const center = await openCenter(page);
	await choose(center, 'pi');
	const pi = center.getByTestId('models-pi');
	const gallery = pi.getByRole('radiogroup', { name: 'pi 的模型来源' });
	await expect(gallery.locator('[data-provider-group] h4')).toHaveText(['国内', '国外', '中转', '本机']);
	await expect(gallery.getByRole('radio', { name: 'DeepSeek', exact: true })).toBeVisible();
	await expect(gallery.locator('[data-provider="openai"] svg')).toHaveCount(1);
	// The one in use (this machine's own settings, at first) chosen.
	await expect(gallery.getByRole('radio', { checked: true })).toHaveAttribute('data-provider', 'pi-own');
	if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-pi.png') });

	const search = pi.getByRole('textbox', { name: '搜索模型服务商' });
	const found = gallery.getByRole('radio');
	// By pinyin, by English, by its other names.
	await search.fill('zhipu');
	await expect(found).toHaveAttribute('data-provider', 'zai-coding-cn');
	await search.fill('qianwen');
	await expect(found).toHaveAttribute('data-provider', 'qwen-token-plan-cn');
	await search.fill('gemini');
	await expect(found).toHaveAttribute('data-provider', 'google');
	await search.fill('月之暗面');
	await expect(found).toHaveCount(2);
	await search.fill('没有这家');
	await expect(found).toHaveCount(0);
	await expect(gallery).toContainText('没有找到「没有这家」');
	await search.fill('kimi');
	await gallery.getByRole('radio', { name: 'Kimi（月之暗面，国内）' }).click();

	// Chosen: its key below, saved to the test server's settings.
	const key = pi.getByLabel('API key');
	await expect(key).toHaveAttribute('placeholder', '粘贴 API key（pi 从 MOONSHOT_API_KEY 读）');
	await expect(pi.getByRole('link', { name: '去哪里拿 key' })).toHaveAttribute('href', 'https://platform.moonshot.cn/console/api-keys');
	await key.fill('sk-config-center-test');
	await pi.getByRole('button', { name: '保存' }).click();
	await expect(pi.locator('.ai-sheet-result')).toHaveText('已保存；新开的 pi 对话会用它。');
	expect(saved().panelModels.pi).toEqual({ provider: 'moonshotai-cn', keys: { 'moonshotai-cn': 'sk-config-center-test' } });
	await expect(standing(center, 'pi')).toHaveText('能用');
	await expect(gallery.locator('[data-provider="moonshotai-cn"]')).toContainText('pi 现在用它');
	await expect(key).toHaveValue('');
	await expect(key).toHaveAttribute('placeholder', '已保存（不改就留空）');
	expect(await page.content()).not.toContain('sk-config-center-test');

	// Another chosen but not saved: pi still uses the one saved.
	await search.fill('');
	await gallery.getByRole('radio', { name: 'OpenAI' }).click();
	await expect(key).toHaveAttribute('placeholder', '粘贴 API key（pi 从 OPENAI_API_KEY 读）');
	await expect(standing(center, 'pi')).toHaveText('能用');
	expect(saved().panelModels.pi.provider).toBe('moonshotai-cn');
});

test('opened for an AI (the welcome’s ways to connect): that one chosen at the left, its card pointed at', async ({ page, request, context }) => {
	// pi set to DeepSeek's service, no key given: the welcome offers the ways to connect.
	expect((await request.put('/api/retainnote/panel-models/pi', { data: { provider: 'deepseek' } })).ok()).toBe(true);
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const welcome = page.locator('#side-ai .ai-welcome');
	await welcome.getByRole('radio', { name: 'pi' }).click();
	const center = page.locator('#settings-dialog #config-center');

	// openSettings('ai-models', 'deepseek', true): DeepSeek chosen, its sign-in begun.
	const opened = context.waitForEvent('page');
	await welcome.getByRole('button', { name: /^用 DeepSeek 账号登录/u }).click();
	await expect(row(center, 'deepseek-harness').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(center.getByTestId('deepseek-account')).toBeVisible();
	await expect(center.getByTestId('models-opencode')).toBeHidden();
	await opened;
	await page.keyboard.press('Escape');

	// openSettings('ai-models', 'pi'): pi chosen, where its key goes; it says a key is wanted.
	await welcome.getByRole('button', { name: /^我有 API key/u }).click();
	await expect(row(center, 'pi').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(center.getByTestId('models-pi')).toHaveClass(/is-pointed/u);
	await expect(standing(center, 'pi')).toHaveText('要填 key');
	await expect(center.getByTestId('models-pi').getByRole('radio', { checked: true })).toHaveAttribute('data-provider', 'deepseek');
});

test('many AIs: found by a search; one connected from the registry shown with what it says of itself', async ({ page }) => {
	writeFileSync(
		settingsFile(),
		JSON.stringify({
			agents: {
				on: ['claude', 'codex', 'gemini'],
				list: [
					{ id: 'gemini', name: 'Gemini CLI', acp: 'npx --yes @example/gemini-acp@1.0.0', description: 'Google 的编程 AI（测试）', repository: 'https://example.org/gemini' },
					{ id: 'cline', name: 'Cline', acp: 'npx --yes @example/cline@1.0.0' },
				],
			},
		}),
	);
	const center = await openCenter(page);
	await expect(center.locator('#agents-list > li strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex', 'Gemini CLI', 'Cline']);
	await expect(standing(center, 'gemini')).toHaveText('已打开');
	await expect(standing(center, 'cline')).toHaveText('没打开');
	const search = center.getByRole('textbox', { name: '搜索 AI' });
	await search.fill('gem');
	await expect(center.locator('#agents-list > li strong')).toHaveText(['Gemini CLI']);
	await choose(center, 'gemini');
	const gemini = center.locator('[data-config-pane="gemini"]');
	// What it says of itself, in ⓘ beside its name.
	await gemini.locator('header [data-hint]').hover();
	await expect(page.locator('[data-slot="tooltip-content"]:not([data-state="closed"])')).toContainText('Google 的编程 AI（测试）');
	await page.mouse.move(0, 0);
	await expect(gemini.getByRole('link', { name: 'https://example.org/gemini' })).toBeVisible();
	await search.fill('没有这个');
	await expect(center.locator('#agents-list > li')).toHaveCount(0);
	await expect(center).toContainText('没有找到「没有这个」');
});

test('a narrow window: the list above, what is chosen under it', async ({ page }) => {
	// Opened at the usual size (the workspace's menu is in the left column, hidden in a narrow window), then narrowed.
	const center = await openCenter(page);
	await page.setViewportSize({ width: 620, height: 900 });
	const list = await center.locator('aside').boundingBox();
	const shown = await center.locator('[data-config-pane="opencode"]').boundingBox();
	expect(list && shown && list.y + list.height <= shown.y).toBe(true);
	// Nothing wider than the dialog.
	const overflow = await page.locator('#settings-ai-models').evaluate((section) => section.scrollWidth - section.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
	// Chosen: its settings, under the list, scrolled to.
	await choose(center, 'pi');
	await expect(center.getByTestId('models-pi').getByRole('radio', { name: 'DeepSeek', exact: true })).toBeVisible();
	await expect(center.locator('[data-config-pane="pi"] h3')).toBeInViewport();
	if (shots) await page.screenshot({ path: join(shots, 'config-center-narrow.png'), fullPage: false });
});

test('通用 › 新对话默认用: those in the panel to choose from; one chosen, kept, and the panel on it now', async ({ page }) => {
	const center = await openCenter(page);
	await center.locator('[data-config-key="general"]').click();
	const picker = center.getByRole('combobox', { name: '新对话默认用' });
	// The tests turn on Claude Code and Codex, and the default is the first of them (the tests'); pi always there.
	await expect(picker.locator('option')).toHaveText(['pi', 'Claude', 'Codex']);
	await picker.selectOption('codex');
	await expect(center.locator('#agents-status')).toContainText('已保存：新对话默认用 Codex');
	expect(saved().agents.panelDefault).toBe('codex');
	await expect(page.locator('.retainnote-toast')).toContainText('新对话默认用 Codex，AI 面板现在用它');
	await page.keyboard.press('Escape');
	await page.locator('#side-tab-ai').click();
	await expect(page.locator('#side-ai .ai-welcome-agent.is-on')).toHaveText('Codex');
});
