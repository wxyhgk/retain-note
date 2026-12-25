import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote } from './retainnote.ts';

// 用 DeepSeek 账号登录 (server/ai/deepseek-account.mjs): DeepSeek Harness's stand-in here (fake-agents/dsh.mjs): its web
// server's sign-in, DeepSeek's login page a page of its own with one 登录, and its ACP agent (fake-acp.mjs, as dsh).

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const card = (page: Page) => page.getByTestId('deepseek-account');

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(async ({ request }) => {
	// Signed out, as the next test expects (its grant is in the test server's own .retainnote-cache).
	await request.post('/api/retainnote/deepseek-account/sign-out', { data: {} });
	rmSync(settingsFile(), { force: true });
});

/** ⚙ › 设置 › AI, DeepSeek chosen in its list of AIs: its account's card at the right. */
async function chooseDeepSeek(page: Page): Promise<void> {
	await pane(page).getByRole('button', { name: '更多', exact: true }).click();
	await page.getByRole('menuitem', { name: '设置 › AI' }).click();
	await page.locator('#agents-list li[data-agent="deepseek-harness"] [data-config-key]').click();
	await expect(card(page)).toBeVisible();
}

async function openModels(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await chooseDeepSeek(page);
}

test('用 DeepSeek 账号登录: one click opens DeepSeek’s page; back from it, signed in, and the AI panel goes on with DeepSeek on the account’s models', async ({ page, context }) => {
	await openModels(page);
	// Right after OpenCode (free, no login), before the services with a key; dsh is there already (the stand-in), not signed in.
	await expect(page.locator('#agents-list > li').nth(1)).toHaveAttribute('data-agent', 'deepseek-harness');
	await expect(page.locator('[data-config-pane="deepseek"] h3')).toHaveText('DeepSeek推荐');
	await expect(card(page).locator('p.font-medium')).toHaveText('DeepSeek 账号');
	await expect(card(page).getByRole('status').first()).toHaveText('还没有登录。');

	const opened = context.waitForEvent('page');
	await card(page).getByRole('button', { name: '用 DeepSeek 账号登录' }).click();
	const login = await opened;
	await expect(login.getByRole('heading')).toHaveText('DeepSeek 登录（测试）');
	await expect(card(page).getByRole('status').first()).toHaveText('在浏览器里登录你的 DeepSeek 账号；登录好了会自动回到这里。');
	// The page again, should the browser not have opened it.
	await expect(card(page).getByRole('link', { name: '浏览器没有自动打开？点这里打开登录页' })).toHaveAttribute('href', /fake-deepseek-login/u);

	await login.getByRole('link', { name: '登录' }).click();
	await expect(login.locator('#done')).toBeVisible();
	await expect(card(page).getByRole('status').first()).toHaveText(/^已登录 DeepSeek 账号/u);
	await expect(card(page).getByRole('link', { name: '充值' })).toHaveAttribute('href', 'https://platform.deepseek.com/top_up');
	await expect(card(page).getByRole('link', { name: '查看用量' })).toHaveAttribute('href', 'https://platform.deepseek.com/usage');
	await expect(page.locator('.retainnote-toast')).toContainText('已登录DeepSeek 账号：AI 面板现在用它');

	// The panel's AI is DeepSeek now, on the account's models (the API key's route not offered).
	await page.keyboard.press('Escape');
	await expect(modelButton(page)).toHaveAttribute('title', /（DeepSeek 运行）$/u);
	await input(page).fill('环境');
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('DeepSeek 模型 deepseek-account deepseek-v4-pro 家 有');
	await modelButton(page).click();
	await expect(page.locator('.ai-picker .ai-pick-name')).toHaveText(['V4 Pro', 'V4 Flash']);
	await page.keyboard.press('Escape');

	// Signed out: the button again.
	await chooseDeepSeek(page);
	await card(page).getByRole('button', { name: '退出登录' }).click();
	await expect(card(page).getByRole('status').first()).toHaveText('还没有登录。');
	await expect(card(page).getByRole('button', { name: '用 DeepSeek 账号登录' })).toBeEnabled();
});

test('DeepSeek without its sign-in: a conversation with it is refused in words that say where to sign in', async ({ page, request }) => {
	await openModels(page);
	await page.keyboard.press('Escape');
	const begun = await request.post('/api/retainnote/conversations', { data: { agent: 'deepseek-harness' } });
	expect(begun.status()).toBe(409);
	expect((await begun.json()).error).toContain('还没有登录 DeepSeek 账号：在 设置 › AI 里点「用 DeepSeek 账号登录」');
});
