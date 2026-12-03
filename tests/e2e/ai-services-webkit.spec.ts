import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, webkit, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { fakeService } from './fake-agents/fake-service.mjs';

// 设置 › AI › Claude Code in WebKit (the Mac app's): a service added for it from the gallery (its tiles inside their
// boxes), what it speaks found, chosen in Claude Code's model menu, and the conversation going on with it.
// ai-services.spec.ts has the rest.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const picker = (page: Page) => page.locator('.ai-picker');

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

test('a service added from the gallery, tried by the three APIs; Claude Code’s menu offers it under its name, the conversation goes on with it', async ({ page }) => {
	const service = await fakeService({ name: '本机的', chat: true, anthropic: true, key: 'sk-webkit-1', models: ['claude-local'] });
	try {
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await page.getByRole('menuitem', { name: '设置 › AI' }).click();
		const center = page.locator('#settings-ai-models #config-center');
		await center.locator('#agents-list li[data-agent="claude"] [data-config-key]').click();
		const card = center.getByTestId('agent-services-claude');
		await card.getByRole('button', { name: '加一家' }).click();
		const gallery = card.getByTestId('service-gallery');
		// Each tile's name and address inside the tile (WebKit had them spill above and below it, 2026-12-03).
		const spilled = await gallery.locator('[data-provider]').evaluateAll((tiles) =>
			tiles.filter((tile) => {
				const box = tile.getBoundingClientRect();
				const text = tile.querySelector('[data-tile-text]')!.getBoundingClientRect();
				return text.top < box.top || text.bottom > box.bottom || text.right > box.right;
			}).map((tile) => tile.getAttribute('data-provider')),
		);
		expect(spilled).toEqual([]);
		await gallery.getByRole('textbox', { name: '搜索模型服务商' }).fill('custom');
		await gallery.getByRole('listitem', { name: '其他地址' }).click();
		const form = card.getByTestId('service-form');
		await form.getByLabel('名字').fill('本机的');
		await form.getByLabel('接口地址').fill(service.base);
		await form.getByLabel('API key').fill('sk-webkit-1');
		// Claude Code's API (Anthropic Messages: pi and OpenCode speak it too); its catalog; its first model tried.
		await expect(form.locator('[data-service-protocol]')).toContainText('Anthropic Messages');
		await expect(form.locator('[data-compatible]')).toHaveText('这个接口 pi、OpenCode 也能用');
		await form.getByRole('button', { name: '列出模型' }).click();
		await expect(form.locator('[data-catalog]')).toHaveText('它列出了 1 个模型');
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveText('claude-local 能用：回答了「好（claude-local）」');
		// Changed after it: the test stale until tried again.
		await form.getByLabel('API key').fill('sk-webkit-2');
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-stale', 'true');
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-test-result', 'unauthorized');
		await form.getByLabel('API key').fill('sk-webkit-1');
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-test-result', 'ok');
		await form.getByRole('button', { name: '保存' }).click();
		await expect(card.locator('[data-service] strong')).toHaveText(['本机的']);
		expect(await page.content()).not.toContain('sk-webkit-1');
		await page.keyboard.press('Escape');

		await modelButton(page).click();
		const group = picker(page).getByRole('group', { name: '本机的', exact: true });
		await expect(group.locator('.ai-picker-label')).toHaveText('本机的');
		await group.locator('.ai-pick').first().click();
		await expect(pane(page).locator('.ai-where')).toHaveText('本机的');
		const input = pane(page).locator('.ai-input .ProseMirror');
		await input.fill('问服务');
		await input.press('Enter');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('问到：本机的 收到（claude-local）');
	} finally {
		await page
			.evaluate(async () => {
				const shown = (await (await fetch('/api/retainnote/ai-services')).json()) as { services: Array<{ id: string }> };
				for (const entry of shown.services) await fetch(`/api/retainnote/ai-services/${entry.id}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
			})
			.catch(() => {});
		await service.close();
	}
});
