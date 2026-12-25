import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, workspaceMenu } from './retainnote.ts';

// OpenCode on its free models, no login (server/ai/opencode-program.mjs): the tests' stand-in (fake-agents/opencode),
// never the OpenCode on this machine.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');
const welcome = (page: Page) => pane(page).locator('.ai-welcome');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const shots = process.env.E2E_WELCOME_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(() => rmSync(settingsFile(), { force: true }));

test('nothing that can answer yet: 免费用 OpenCode, one click, and the panel goes on with it on a free model, no login', async ({ page, request }) => {
	// pi's new conversations on a service deleted since (not there): nothing can answer.
	writeFileSync(settingsFile(), JSON.stringify({ aiServices: { services: [], last: { pi: { service: 'svc-gone' } } } }));
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await welcome(page).getByRole('radio', { name: 'pi' }).click();
	const free = welcome(page).getByRole('button', { name: /^免费用 OpenCode/u });
	await expect(free).toBeVisible();
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-opencode.png') });
	await free.click();
	await expect(page.locator('.retainnote-toast')).toContainText('AI 面板现在用 OpenCode 的免费模型');
	// Asked at once: OpenCode answers, on its free model.
	await expect(welcome(page).getByRole('radio', { name: 'OpenCode' })).toHaveAttribute('aria-checked', 'true');
	await input(page).click();
	await page.keyboard.type('环境');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('OpenCode 模型 opencode/mimo-v2.6-flash-free');
});

test('设置 › AI: OpenCode first, found on this machine with its version; what a free model is given, said', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	await page.locator('#settings-dialog nav [data-section="ai"]').click();
	const card = page.getByTestId('models-opencode');
	// First in the list of AIs, and shown as 设置 › AI opens.
	await expect(page.locator('#agents-list > li').first()).toHaveAttribute('data-agent', 'opencode');
	await expect(card).toBeVisible();
	await expect(card.getByRole('status')).toHaveText('已装好 OpenCode 2.0.16。');
	await expect(card).toContainText('可能会用你发过去的内容改进模型');
	if (shots) await card.screenshot({ path: join(shots, 'settings-opencode.png') });
	await card.getByRole('button', { name: '在 AI 面板里用它' }).click();
	await expect(card).toContainText('好了：AI 面板现在用 OpenCode。');
});

test('not on this machine yet: 免费用 OpenCode downloads RetainNote’s own (its progress shown), then the panel is on it', async ({ page, request }) => {
	writeFileSync(settingsFile(), JSON.stringify({ aiServices: { services: [], last: { pi: { service: 'svc-gone' } } } }));
	// The server as on a machine with none, downloading it (opencode-program.mjs downloads; its own tests try that):
	// none, then two looks while it comes, then there. Once there, the stand-in is what runs.
	let installAsked = false;
	let looksSince = 0;
	const base = { site: 'https://opencode.ai', downloadable: true, size: '80 MB', version: null, source: null };
	await page.route('**/api/retainnote/opencode/use', async (route) => {
		installAsked = true;
		// The actual use route also enables the agent in the persisted list.
		const response = await route.fetch();
		return route.fulfill({ response, json: { ...base, installed: false, installing: { phase: 'downloading', since: 1, bytes: 0, total: null, registry: 'npmmirror' } } });
	});
	await page.route('**/api/retainnote/opencode', (route) => {
		if (!installAsked) return route.fulfill({ json: { ...base, installed: false, installing: null } });
		looksSince += 1;
		if (looksSince <= 3) return route.fulfill({ json: { ...base, installed: false, installing: { phase: 'downloading', since: 1, bytes: 40_000_000, total: 77_000_000, registry: 'npmmirror' } } });
		return route.fulfill({ json: { ...base, installed: true, source: 'retainnote', version: '2.0.16', installing: null } });
	});
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await welcome(page).getByRole('radio', { name: 'pi' }).click();
	await welcome(page).getByRole('button', { name: /^免费用 OpenCode/u }).click();
	// Installation stays inside the panel, and never requires a second click.
	const card = page.getByTestId('welcome-opencode');
	await expect(page.locator('#settings-dialog')).toBeHidden();
	await expect(card.getByRole('status')).toHaveText('正在下载 OpenCode：40 / 77 MB （国内镜像）');
	await expect(card).toBeHidden();
	await expect(welcome(page).getByRole('radio', { name: 'OpenCode' })).toHaveAttribute('aria-checked', 'true');
	await input(page).click();
	await page.keyboard.type('环境');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('OpenCode 模型 opencode/mimo-v2.6-flash-free');
});

test('the built-in agent retries in the panel without losing a draft or changing the active conversation', async ({ page }) => {
	writeFileSync(settingsFile(), JSON.stringify({ agents: { on: ['opencode', 'claude'] } }));
	const base = { site: 'https://opencode.ai', downloadable: true, size: '92 MB', version: null, source: null, installed: false };
	let retries = 0;
	await page.route('**/api/retainnote/opencode', route => route.fulfill({ json: retries
		? { ...base, installed: true, source: 'retainnote', version: '2.0.16', installing: null }
		: { ...base, installing: { phase: 'failed', since: 1, bytes: 0, registry: null, total: null, error: '暂时离线' } },
	}));
	await page.route('**/api/retainnote/opencode/install', route => {
		retries++;
		return route.fulfill({ json: { ...base, installing: { phase: 'downloading', since: 2, bytes: 0, registry: 'npmjs', total: null } } });
	});
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await welcome(page).getByRole('radio', { name: 'OpenCode' }).click();
	const card = page.getByTestId('welcome-opencode');
	await expect(card.getByRole('status')).toContainText('暂时离线');
	await input(page).fill('环境');
	await card.getByRole('button', { name: '再下载一次' }).click();
	await expect.poll(() => retries).toBe(1);
	await expect(card).toBeHidden();
	await expect(input(page)).toHaveText('环境');
	expect(retries).toBe(1);
	await expect(page.locator('#settings-dialog')).toBeHidden();
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('OpenCode 模型 opencode/mimo-v2.6-flash-free');
});

test('its models in the menu by their makers, with their logos: Muse Spark through Cloudflare’s gateway is Meta’s, a name that says no maker’s under 其他', async ({ page, request }) => {
	writeFileSync(settingsFile(), JSON.stringify({ aiServices: { services: [], last: { pi: { service: 'svc-gone' } } } }));
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await welcome(page).getByRole('radio', { name: 'pi' }).click();
	await welcome(page).getByRole('button', { name: /^免费用 OpenCode/u }).click();
	await expect(page.locator('.retainnote-toast')).toContainText('AI 面板现在用 OpenCode 的免费模型');
	await input(page).click();
	await page.keyboard.type('环境');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('OpenCode 模型 opencode/mimo-v2.6-flash-free');
	const button = pane(page).locator('.ai-model');
	await expect(button).toHaveAttribute('aria-label', '模型：MiMo V2.6 Flash Free');
	await expect(button.locator('.ai-logo svg')).toHaveCount(1);
	await button.click();
	const picker = page.locator('.ai-picker');
	await expect(picker.locator('.ai-picker-label')).toHaveText(['Meta', '小米 MiMo', 'Mistral', '腾讯混元', 'NVIDIA', 'Cloudflare', '其他']);
	const group = (name: string) => picker.getByRole('group', { name, exact: true });
	// Named without the gateway they are had through, said apart (and fainter); not when it is the group they are under.
	await expect(group('Meta').locator('.ai-pick-name')).toHaveText(['Muse Spark', 'Llama 4 Maverick']);
	await expect(group('Meta').locator('.ai-pick-route')).toHaveText(['cloudflare-ai-gateway', 'openrouter']);
	await expect(group('Mistral').locator('.ai-pick-name')).toHaveText(['Large 3 Instruct 2512 Preview']);
	await expect(group('腾讯混元').locator('.ai-pick-name')).toHaveText(['Hy4']);
	await expect(group('Cloudflare').locator('.ai-pick-name')).toHaveText(['Beam']);
	await expect(group('Cloudflare').locator('.ai-pick-route')).toHaveCount(0);
	await expect(group('其他').locator('.ai-pick-name')).toHaveText(['Big Pickle', 'Ember 1']);
	// Each maker's logo; the square, only for those no one's.
	await expect(picker.locator('.ai-pick .ai-logo svg')).toHaveCount(7);
	await expect(picker.locator('.ai-pick .ai-logo.is-none')).toHaveCount(2);
	const shots = process.env.E2E_LOGO_SHOTS;
	if (shots) {
		await picker.screenshot({ path: join(shots, 'model-menu-light.png') });
		await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
		await picker.screenshot({ path: join(shots, 'model-menu-dark.png') });
		await picker.locator('.ai-picker-list').evaluate((list) => list.scrollTo(0, list.scrollHeight));
		await picker.screenshot({ path: join(shots, 'model-menu-dark-end.png') });
		await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
	}
	// Found by its maker's name too.
	await picker.getByRole('textbox', { name: '搜索模型' }).fill('meta');
	await expect(picker.locator('.ai-pick .ai-pick-name')).toHaveText(['Muse Spark', 'Llama 4 Maverick']);
});
