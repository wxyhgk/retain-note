import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote } from './retainnote.ts';

// The AI panel with nothing said yet (panel/Welcome.tsx, after codeg's welcome): a greeting; what to ask (cards that put
// their words in the input) when the AI chosen can answer; the ways to connect one when it cannot; a tip.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');
const welcome = (page: Page) => pane(page).locator('.ai-welcome');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const shots = process.env.E2E_WELCOME_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(() => rmSync(settingsFile(), { force: true }));

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(welcome(page)).toBeVisible();
}

test('an AI that can answer: a greeting, what to ask as cards and a row (about the page once it is given), a tip; a card’s words go in the input', async ({ page }) => {
	await openAi(page);
	await expect(welcome(page).locator('.ai-welcome-title')).toHaveText('今天想让 AI 帮你 做些什么？');
	// No page given to it: anything.
	await expect(welcome(page).locator('.ai-welcome-card-title')).toHaveText(['解释一个概念', '帮我写一段', '整理我的笔记']);
	await expect(welcome(page).locator('.ai-welcome-bar')).toHaveText(['出个主意']);
	// The page given (问这篇): about it.
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '问这篇', exact: true }).click();
	await expect(welcome(page).locator('.ai-welcome-card-title')).toHaveText(['总结这一页', '检查公式和单位', '重新算一遍']);
	await expect(welcome(page).locator('.ai-welcome-bar')).toHaveText(['核对参考文献']);
	await expect(welcome(page).locator('.ai-welcome-tip')).toHaveText(/\S/u);
	// The AIs there are, one click from another: the one in use named, the others by their logo.
	const pills = welcome(page).locator('.ai-welcome-agent');
	await expect(pills).toHaveCount(3);
	await expect(welcome(page).locator('.ai-welcome-agent.is-on')).toHaveText('Claude');
	await expect(welcome(page).locator('.ai-welcome-agent:not(.is-on)')).toHaveText(['', '']);
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-side.png') });
	await welcome(page).getByRole('button', { name: /^检查公式和单位/u }).click();
	await expect(input(page)).toHaveText('检查这篇的公式和单位有没有错');
	// Nothing sent: the welcome stays until the author sends it.
	await expect(welcome(page)).toBeVisible();
	await welcome(page).getByRole('radio', { name: 'Codex' }).click();
	await expect(welcome(page).locator('.ai-welcome-agent.is-on')).toHaveText('Codex');
	await expect(pane(page).locator('.ai-model')).toHaveAttribute('title', /（Codex 运行）$/u);
});

test('an AI that cannot answer yet (pi with no key for its service): the ways to connect one first, each opening its setting (DeepSeek’s sign-in begun at once)', async ({ page, request, context }) => {
	// pi set to DeepSeek's service, no key given.
	expect((await request.put('/api/retainnote/panel-models/pi', { data: { provider: 'deepseek' } })).ok()).toBe(true);
	await openAi(page);
	await welcome(page).getByRole('radio', { name: 'pi' }).click();
	const cards = welcome(page).locator('.ai-welcome-cards.is-connect .ai-welcome-card-title');
	await expect(cards).toHaveText(['免费用 OpenCode推荐', '用 DeepSeek 账号登录', '用 ChatGPT 或 Claude 账号', '我有 API key']);
	await expect(welcome(page).locator('.ai-welcome-lead')).toHaveText('先连上一个 AI，它才能回答你。选一种：');
	// What to ask is not offered while nothing could answer it.
	await expect(welcome(page).locator('.ai-welcome-bar')).toHaveCount(0);
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-connect.png') });
	// One click: the DeepSeek card, pointed at, its sign-in begun (DeepSeek's page opened), not a second click there.
	const opened = context.waitForEvent('page');
	await welcome(page).getByRole('button', { name: /^用 DeepSeek 账号登录/u }).click();
	await expect(page.locator('#settings-dialog [data-section="ai-models"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.getByTestId('deepseek-account')).toHaveClass(/is-pointed/u);
	await expect((await opened).getByRole('heading')).toHaveText('DeepSeek 登录（测试）');
	await expect(page.getByTestId('deepseek-account').getByRole('status').first()).toHaveText('在浏览器里登录你的 DeepSeek 账号；登录好了会自动回到这里。');
	await page.keyboard.press('Escape');
	// 我有 API key: pi's card, where its key goes.
	await welcome(page).getByRole('button', { name: /^我有 API key/u }).click();
	await expect(page.getByTestId('models-pi')).toHaveClass(/is-pointed/u);
	await page.keyboard.press('Escape');
	// 用 ChatGPT 或 Claude 账号: Claude Code chosen (its account), Codex one click from there.
	await welcome(page).getByRole('button', { name: /^用 ChatGPT 或 Claude 账号/u }).click();
	await expect(page.locator('#settings-dialog [data-section="ai-models"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('#agents-list li[data-agent="claude"] [data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(page.getByTestId('models-claude')).toBeVisible();
	await page.locator('[data-config-pane="claude"]').getByRole('button', { name: '去 Codex 登录' }).click();
	await expect(page.getByTestId('models-codex')).toBeVisible();
});
