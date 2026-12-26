import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { editor, openRetainNote, resetFixture, savedMarkdown, workspaceMenu } from './retainnote.ts';

test('[SET-01] Pi changes live settings in both windows, with undo and the draft intact', async ({ page, browser }, testInfo) => {
	test.skip(process.env.E2E_RUNTIME_CONTROLS !== '1', 'Run with the isolated Pi fixture (npm run test:ai-capabilities -- phase1).');
	resetFixture();
	const calls: string[] = [];
	const reads: string[] = [];
	const service = createServer(async (request, response) => {
		let body = '';
		for await (const part of request) body += part;
		const { messages } = JSON.parse(body);
		const prior = messages.slice(messages.findLastIndex((message: { role: string }) => message.role === 'user') + 1)
			.filter((message: { role: string }) => message.role === 'tool');
		const sequence = [
			['list_capabilities', { path: '/settings' }],
			['read_control', { path: '/settings/text-size' }],
			// Replay the JSON-encoded strings returned by the real model.
			['write_control', { path: '/settings/text-size', value: '18' }],
			['write_control', { path: '/settings/theme', value: '"dark"' }],
		] as const;
		if (prior.length === 2) reads.push(prior[1].content);
		const next = sequence[prior.length];
		const delta = next
			? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + prior.length, type: 'function', function: { name: next[0], arguments: JSON.stringify(next[1]) } }] }
			: { role: 'assistant', content: '外观已调整。' };
		if (next) calls.push(next[0]);
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.end('data: ' + JSON.stringify({ id: 'settings', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: next ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
	});
	await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
	const other = await browser.newContext();
	try {
		const piDir = process.env.RETAINNOTE_BLOG_DIR + '-pi';
		await mkdir(piDir, { recursive: true });
		await writeFile(join(piDir, 'models.json'), JSON.stringify({
			providers: { fixture: { baseUrl: 'http://127.0.0.1:' + (service.address() as import('node:net').AddressInfo).port + '/v1',
				api: 'openai-completions', apiKey: 'fixture-key', authHeader: true, models: [{ id: 'fixture', name: 'Fixture' }] } },
		}));
		await writeFile(join(piDir, 'settings.json'), JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'fixture' }));
		await openRetainNote(page);
		const settings = await page.request.put('/api/retainnote/settings/appearance', { data: { appearance: { theme: 'light', textSize: 16 } } });
		expect(settings.ok()).toBeTruthy();
		const second = await other.newPage();
		await second.goto(page.url());
		await expect(editor(second)).toHaveCSS('font-size', '16px');
		const bodySize = await page.locator('body').evaluate((element) => getComputedStyle(element).fontSize);
		const draft = 'Runtime control draft';
		await editor(page).locator('p').first().click();
		await page.keyboard.press('End');
		await page.keyboard.insertText(' ' + draft);
		await expect(editor(page)).toContainText(draft);
		expect(savedMarkdown()).not.toContain(draft);

		await page.locator('#side-tab-ai').click();
		const panel = page.locator('#side-ai');
		await panel.locator('.ai-agent').click();
		await page.getByRole('menuitemradio', { name: 'pi', exact: true }).click();
		const input = panel.locator('.ai-input .ProseMirror');
		await input.fill('把正文字号调到 18，再切成暗色。');
		const prompted = page.waitForResponse((response) => response.request().method() === 'POST' &&
			/\/conversations\/[^/]+\/prompt$/u.test(new URL(response.url()).pathname));
		await input.press('Enter');
		const asked = await prompted;
		expect(asked.status()).toBe(202);
		const { id } = await asked.json();
		await testInfo.attach('conversation-id', { body: id, contentType: 'text/plain' });
		await expect(panel.getByText('外观已调整。')).toBeVisible();
		for (const tab of [page, second]) {
			await expect(tab.locator('html')).toHaveAttribute('data-theme', 'dark');
			await expect(editor(tab)).toHaveCSS('font-size', '18px');
		}
		await expect(page.locator('body')).toHaveCSS('font-size', bodySize);
		expect(calls).toEqual(['list_capabilities', 'read_control', 'write_control', 'write_control']);
		expect(reads.map((value) => JSON.parse(value))).toEqual([16]);
		// On the 助手 page (each notice put in its conversation as it came), the latest last: undone there.
		await workspaceMenu(second, 'open-assistant');
		const changes = second.locator('#chat-view .ai-notified[data-notice="settings-change"]');
		await expect(changes.filter({ hasText: '正文字号' }).last()).toContainText('16 → 18');
		const undo = second.locator('#chat-view').getByRole('button', { name: '撤销设置修改' });
		await expect(undo).toHaveCount(2);
		await undo.last().click();
		await expect(second.locator('html')).toHaveAttribute('data-theme', 'light');
		await undo.last().click();
		await workspaceMenu(second, 'sidebar-pages');
		for (const tab of [page, second]) {
			await expect(tab.locator('html')).toHaveAttribute('data-theme', 'light');
			await expect(editor(tab)).toHaveCSS('font-size', '16px');
		}
		await expect(editor(page)).toContainText(draft);
		expect(savedMarkdown()).not.toContain(draft);
		await editor(page).locator('p').first().click();
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(savedMarkdown).toContain(draft);
		await page.reload();
		await expect(editor(page)).toContainText(draft);
		await expect(editor(page)).toHaveCSS('font-size', '16px');
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	} finally {
		await other.close();
		service.closeAllConnections();
		await new Promise<void>((resolve) => service.close(() => resolve()));
	}
});
