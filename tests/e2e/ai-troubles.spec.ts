import { expect, test, type Page } from '@playwright/test';

import { openRetainNote } from './retainnote.ts';

// What went wrong with the AI, in words anyone follows (ai/panel/troubles.ts): what to do about it, and where to go
// (模型和账号, at the AI's card, pointed at); the service's own words folded. And what could not be sent, kept.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

async function say(page: Page, words: string): Promise<void> {
	await input(page).click();
	await page.keyboard.type(words);
	await page.keyboard.press('Enter');
}

test('a wrong key, said plainly: what to do, 模型和账号 first and at the AI’s card; the service’s words folded under', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await say(page, '报错：401 Authentication Fails, Your api key: ****abcd is invalid');
	const card = pane(page).locator('.ai-failed');
	await expect(card.locator('.ai-failed-title')).toHaveText('钥匙不对，或者没有权限');
	await expect(card).toContainText('重新粘贴一遍');
	// The service's words: there, folded.
	const raw = card.locator('.ai-failed-raw .ai-error');
	await expect(raw).toBeHidden();
	await card.getByText('查看原始报错').click();
	await expect(raw).toHaveText(/401 Authentication Fails/u);
	// Its fix first: the settings, at the card of this AI, pointed at.
	const actions = card.locator('.ai-failed-actions button');
	await expect(actions.first()).toHaveText('模型和账号');
	await actions.first().click();
	const dialog = page.locator('#settings-dialog');
	await expect(dialog.locator('nav [data-section="ai-models"]')).toHaveAttribute('aria-current', /page|true/u);
	// This AI (the Claude stand-in) chosen in the list of AIs, its card shown and pointed at.
	await expect(dialog.locator('#agents-list li[data-agent="claude"] [data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(dialog.locator('[data-settings-card].is-pointed')).toHaveCount(1);
	await expect(dialog.getByTestId('models-claude')).toBeVisible();
});

test('too many requests: wait and 重试, no settings to go to first', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await say(page, '报错：429 Rate Limit Reached');
	const card = pane(page).locator('.ai-failed');
	await expect(card.locator('.ai-failed-title')).toHaveText('请求太频繁了');
	await expect(card.locator('.ai-failed-actions button').first()).toHaveText('重试');
});

test('its AI could not start: said plainly in the status line, and what was written is back in the input', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(input(page)).toBeVisible();
	// Every new conversation refused, as the server refuses one with no key.
	await page.route('**/api/retainnote/conversations', (route) =>
		route.request().method() === 'POST'
			? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: '还没有填 pi 用的 DeepSeek 的 API key：在 AI 面板右上角「⋯ › 模型和账号」里填' }) })
			: route.fallback(),
	);
	await pane(page).getByRole('button', { name: '新对话' }).click();
	await say(page, '解释一下熵');
	const status = pane(page).locator('.ai-status.is-error');
	await expect(status.locator('.ai-status-trouble')).toHaveText('还没填这家 AI 的钥匙（API key）');
	await expect(input(page)).toHaveText('解释一下熵');
});
