import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 设置 › 自动帮你做 › AI 每天试用: turned on, one done now by a stand-in of a service that only says it is done, its report
// read in the page. The author's notes (the test's) are as they were.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');

test.beforeEach(() => resetFixture());

test('AI 每天试用: off at first; turned on, one done now, the problems met both times reported here', async ({ page }) => {
	test.setTimeout(120_000);
	const asked: string[] = [];
	const model = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push(body);
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			const chunk = (delta: object, finish: string | null = null) => response.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } } : {}) })}\n\n`);
			chunk({ role: 'assistant', content: '做好了。' });
			chunk({}, 'stop');
			response.end('data: [DONE]\n\n');
		});
	});
	await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve));
	try {
		await openRetainNote(page);
		const saved = JSON.parse(readFileSync(settingsFile(), 'utf8'));
		const service = { id: 'svc-trial', preset: 'custom', name: '本机模型', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`, apiKey: 'test-key', protocols: { chat: true }, models: ['m'], model: 'm' };
		writeFileSync(settingsFile(), JSON.stringify({ ...saved, aiServices: { services: [service] }, cheapModel: { use: 'service', service: 'svc-trial', model: 'm' } }));

		await workspaceMenu(page, 'open-settings');
		await page.locator('#settings-dialog nav [data-section="auto"]').click();
		const shown = page.locator('#settings-ai-trial #trial-settings');
		await expect(shown.locator('#trial-on')).toContainText('本机模型');
		const on = shown.locator('#trial-on [role="switch"]');
		await expect(on).toHaveAttribute('aria-checked', 'false');
		await on.click();
		await expect(on).toHaveAttribute('aria-checked', 'true');
		expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).aiTrial).toEqual({ on: true, at: '03:30' });

		await shown.locator('#trial-run').click();
		await expect(shown.locator('#trial-run')).toBeDisabled();
		await expect(shown.locator('#trial-last-run')).toContainText('做了 3 件事，新问题 3 个', { timeout: 90_000 });
		await shown.locator('#trial-latest').click();
		await expect(shown.locator('#trial-preview')).toContainText('没有新建恰好一篇笔记');
		await expect(shown.locator('#trial-preview')).toContainText('画反应路径」时结果不对');
		// Three things, each done twice; none told of the notes open here.
		expect(asked).toHaveLength(6);
		expect(asked.join('')).not.toContain(process.env.RETAINNOTE_BLOG_DIR!);
	} finally {
		// The server is the other tests' too: its services and cheap model as they were.
		const { aiServices: _services, cheapModel: _cheap, aiTrial: _trial, ...rest } = JSON.parse(readFileSync(settingsFile(), 'utf8'));
		writeFileSync(settingsFile(), JSON.stringify(rest));
		await new Promise<void>((resolve) => (model.close(() => resolve()), model.closeAllConnections()));
	}
});
