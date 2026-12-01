import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, openSettings, resetFixture } from './retainnote.ts';

// 设置 › 自动帮你做 › 便宜的模型 (server/ai/cheap-model.mjs): 自动 with no key says so; a service with a key (识别图片's,
// OpenAI's API, a stand-in on this machine: the test server asks no other) and a model typed, tried; one of the AI
// panel's AIs (the Claude Code stand-in), its models listed and one chosen, tried (asked once, what it asked leave for
// refused); 设置 › AI › 通用 says which and goes there.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');

/** OpenAI's chat completions, stood in for: 「好」, what it was asked kept. */
async function standIn() {
	const asked: Array<{ url: string; body: { model: string; messages: Array<{ role: string; content: string }> } }> = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push({ url: request.url ?? '', body: JSON.parse(body) });
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '好' } }] }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, asked, close: () => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())) };
}

const call = (page: Page, method: string, path: string, body?: object) =>
	page.evaluate(
		async ([method, path, body]) => {
			const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
			return response.json();
		},
		[method, path, body] as const,
	);

test.beforeEach(() => resetFixture());

test('便宜的模型: 自动, a service with a key and a model typed, one of the panel’s AIs and its model; each tried; 设置 › AI says which', async ({ page }) => {
	const stand = await standIn();
	await openRetainNote(page);
	try {
		await call(page, 'PUT', '/api/retainnote/ai/settings', { provider: 'openai', baseUrl: stand.url, apiKey: 'test-key', model: 'vision-m' });
		const auto = await openSettings(page, 'auto');
		const card = auto.locator('#cheap-model-line');
		const now = auto.locator('#cheap-model-now');
		// 自动, no DeepSeek key: none, nothing to try.
		await expect(card).toHaveAttribute('data-ready', 'false');
		await expect(now).toHaveText('还没有便宜的模型');
		await expect(auto.locator('#cheap-model-test')).toBeDisabled();
		await expect(auto.locator('#cheap-model-privacy')).toHaveCount(0);

		// A service with a key: 识别图片's (OpenAI's API), a model typed.
		await auto.locator('#cheap-model-use').selectOption('service');
		await auto.locator('#cheap-model-service').selectOption('vision');
		await expect(now).toHaveText('识别图片用的服务 · vision-m');
		await auto.locator('#cheap-model-model').fill('tiny-m');
		await auto.locator('#cheap-model-model').press('Enter');
		await expect(now).toHaveText('识别图片用的服务 · tiny-m');
		await expect(card).toHaveAttribute('data-ready', 'true');
		await expect(auto.locator('#cheap-model-privacy')).toContainText('发给这个服务');
		await auto.locator('#cheap-model-test').click();
		await expect(auto.locator('#cheap-model-tried')).toHaveText(/^「好」· \d+\.\d 秒$/u);
		expect(stand.asked.at(-1)?.url).toBe('/v1/chat/completions');
		expect(stand.asked.at(-1)?.body.model).toBe('tiny-m');
		expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).cheapModel).toEqual({ use: 'service', service: 'vision', model: 'tiny-m' });
		await page.screenshot({ path: test.info().outputPath('cheap-service.png') });

		// One of the panel's AIs: the first on (the Claude Code stand-in), its models listed (it begun for that), one chosen.
		await auto.locator('#cheap-model-use').selectOption('agent');
		await expect(auto.locator('#cheap-model-agent')).toHaveValue('claude');
		await expect(auto.locator('#cheap-model-agent-model option')).toHaveText(['默认', 'Small', 'Large']);
		await auto.locator('#cheap-model-agent-model').selectOption('large');
		await expect(now).toHaveText('Claude Code · Large');
		await expect(auto.locator('#cheap-model-privacy')).toContainText('发给这个 AI');
		const conversations = async () => ((await call(page, 'GET', '/api/retainnote/conversations')) as { conversations: Array<{ id: string }> }).conversations.map((entry) => entry.id);
		const before = await conversations();
		await auto.locator('#cheap-model-test').click();
		// Its model asked; what it asked leave for (a command) refused: it only reads.
		await expect(auto.locator('#cheap-model-tried')).toContainText('收到（模型 large）', { timeout: 30_000 });
		await expect(auto.locator('#cheap-model-tried')).toContainText('不运行了');
		// Not one of the panel's conversations.
		expect(await conversations()).toEqual(before);
		await page.screenshot({ path: test.info().outputPath('cheap-agent.png') });

		// 设置 › AI › 通用 says which, and goes to it.
		const dialog = page.locator('#settings-dialog');
		await dialog.locator('nav [data-section="ai"]').click();
		await dialog.locator('#config-center [data-config-key="general"]').click();
		await expect(dialog.locator('#ai-cheap-model-now')).toHaveText('Claude Code · Large');
		await page.screenshot({ path: test.info().outputPath('cheap-ai-general.png') });
		await dialog.locator('#ai-cheap-model-go').click();
		await expect(dialog.locator('nav [data-section="auto"]')).toHaveAttribute('aria-current', 'page');
		await expect(dialog.locator('[data-settings-card="cheap-model"]')).toHaveClass(/is-pointed/u);

		// 自动 again: none, as at first.
		await dialog.locator('#cheap-model-use').selectOption('auto');
		await expect(dialog.locator('#cheap-model-now')).toHaveText('还没有便宜的模型');
		expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).cheapModel).toEqual({ use: 'auto' });
	} finally {
		await stand.close();
		if (existsSync(settingsFile())) {
			const { cheapModel, ai, ...rest } = JSON.parse(readFileSync(settingsFile(), 'utf8'));
			writeFileSync(settingsFile(), JSON.stringify(rest));
		}
	}
});
