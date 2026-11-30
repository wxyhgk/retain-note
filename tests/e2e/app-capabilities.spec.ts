import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

import { openFunction, openFold, openRetainNote, openSettings } from './retainnote.ts';

test('a persisted CSV batch is shared by the app and the same Pi conversation after the window closes', async ({ page }) => {
	test.skip(process.env.E2E_ISOLATED !== '1' || process.env.E2E_RUNTIME_CONTROLS !== '1', 'Requires the in-process Pi and a local model fixture.');
	const appId = 'research-csv';
	const path = '/apps/' + appId;
	const action = 'app.research-csv.preflight';
	const fixture = JSON.parse(await readFile(new URL('../fixtures/research-csv-rule.json', import.meta.url), 'utf8'));
	const reports = new Map<string, { children?: string[]; batch?: unknown; result?: unknown; failed?: boolean }>();
	const service = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const part of request) chunks.push(part);
		type Message = { role: string; content?: string | unknown[] };
		const { messages }: { messages: Message[] } = JSON.parse(Buffer.concat(chunks).toString());
		const turn = messages.slice(messages.findLastIndex(({ role }) => role === 'user'));
		const toolResults = turn.filter(({ role }) => role === 'tool');
		const prompt = JSON.stringify(turn[0]?.content ?? '');
		const enabled = prompt.includes('预检批次');
		const steps: Array<[string, object]> = enabled ? [
			['list_capabilities', { path }],
			['read_control', { path: path + '/batch' }],
			['invoke_capability', { id: action, args: {} }],
		] : [
			['list_capabilities', { path: '/' }],
			['invoke_capability', { id: action, args: {} }],
		];
		const call = steps[toolResults.length];
		if (!call) {
			if (enabled) {
				const [children, batch, result] = toolResults.map(({ content }) => JSON.parse(String(content)));
				reports.set('enabled', { children: children.map(({ path }: { path: string }) => path), batch, result });
			} else {
				const root = JSON.parse(String(toolResults[0].content));
				reports.set('disabled', {
					children: root.map(({ path }: { path: string }) => path),
					failed: String(toolResults[1].content).includes('当前不可用'),
				});
			}
		}
		const delta = call
			? { role: 'assistant', tool_calls: [{ index: 0, id: 'app_' + toolResults.length, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }
			: { role: 'assistant', content: enabled ? '已预检。' : '能力已停用。' };
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.end('data: ' + JSON.stringify({ id: 'app-controls', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
	});
	await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
	try {
		const folder = process.env.RETAINNOTE_BLOG_DIR + '-pi';
		await mkdir(folder, { recursive: true });
		await writeFile(join(folder, 'models.json'), JSON.stringify({
			providers: { fixture: { baseUrl: 'http://127.0.0.1:' + (service.address() as AddressInfo).port + '/v1', api: 'openai-completions',
				apiKey: 'fixture-key', authHeader: true, models: [{ id: 'fixture', name: 'Fixture' }] } },
		}));
		await writeFile(join(folder, 'settings.json'), JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'fixture' }));
		await openRetainNote(page);

		const app = page.locator('.mini-app-window[data-app="research-csv"]');
		const openApp = async () => {
			await openFunction(page, '#open-apps');
			const card = page.locator('.app-card', { has: page.getByText('科研 CSV 预检', { exact: true }) });
			await card.locator('.app-card-window').click();
			return app.frameLocator('iframe');
		};
		const closeApp = async () => {
			await app.getByRole('button', { name: '关闭 科研 CSV 预检' }).click();
			await expect(app).toHaveCount(0);
		};
		let frame = await openApp();
		const input = frame.getByLabel('导入 CSV');
		await expect(input).toBeEnabled();
		await input.setInputFiles({ name: 'results.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture.examples[1].csv) });
		await expect(frame.getByRole('status')).toHaveText('results.csv · 2 条记录 · 3 项问题');
		const rows = [ ['3', 'run_id', '计算编号重复'], ['3', 'energy_hartree', '值不是有限数字'], ['3', 'imaginary_modes', '值不是整数'] ];
		expect(await frame.locator('tbody tr').evaluateAll((entries) => entries.map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent)))).toEqual(rows);
		await closeApp();
		frame = await openApp();
		await expect(frame.getByRole('status')).toHaveText('results.csv · 2 条记录 · 3 项问题');
		await closeApp();

		const conversations = '/api/retainnote/conversations';
		const other = await page.request.post(conversations, { data: { agent: 'claude' } });
		expect(other.status()).toBe(201);
		const created = await page.request.post(conversations, { data: { agent: 'pi' } });
		expect(created.status()).toBe(201);
		const { id } = await created.json();
		await page.goto('/retainnote?chat=' + encodeURIComponent(id));
		const chat = page.locator('#chat-view');
		const prompt = (text: string) => page.request.post(conversations + '/' + id + '/prompt', { data: { text } });
		expect((await prompt('预检批次')).status()).toBe(202);
		await expect(chat.getByText('已预检。')).toBeVisible();
		const report = reports.get('enabled');
		expect(report?.children).toEqual([path + '/batch', path + '/preflight', path + '/status']);
		expect(report?.batch).toMatchObject({ name: 'results.csv', revision: expect.any(String), checkDuplicates: true });
		expect(report?.result).toMatchObject({ ok: false, rows: 2, issueCount: 3, issues: [
			{ code: 'unique', row: 3, column: 'run_id' },
			{ code: 'number', row: 3, column: 'energy_hartree' },
			{ code: 'integer', row: 3, column: 'imaginary_modes' },
		] });
		const checkedInApp = await page.request.get('/api/retainnote/apps/' + appId + '/csv-preflight');
		expect(await checkedInApp.json()).toEqual(report?.result);

		const settings = await openSettings(page, 'plugins');
		// Under 高级.
		await openFold(page, 'plugins-advanced');
		const toggle = settings.getByRole('switch', { name: '启用能力包 app.research-csv' });
		await expect(toggle).toBeChecked();
		await toggle.click();
		await expect(toggle).not.toBeChecked();
		await page.keyboard.press('Escape');
		expect((await prompt('重新检查能力')).status()).toBe(202);
		await expect(chat.getByText('能力已停用。')).toBeVisible();
		expect(reports.get('disabled')).toMatchObject({ failed: true });
		expect(reports.get('disabled')?.children).not.toContain('/apps');
		const isolatedApps = join(process.env.E2E_ROOT_PARENT!, basename(fileURLToPath(new URL('../..', import.meta.url))), 'apps');
		const liveApp = join(isolatedApps, 'live-app');
		const packages = async () => {
			const response = await page.request.get('/api/retainnote/capability-packages');
			expect(response.ok()).toBe(true);
			const { packages } = await response.json();
			return packages.find(({ id }: { id: string }) => id === 'app.live-app') ?? null;
		};
		await mkdir(liveApp);
		try {
			const manifest = join(liveApp, 'app.json');
			await writeFile(manifest, JSON.stringify({ name: 'Live app', capabilities: ['status'] }));
			await expect.poll(packages).toMatchObject({ enabled: true, version: 1 });
			await writeFile(manifest, JSON.stringify({ name: 'Live app', capabilities: ['status', 'csv-preflight'] }));
			await expect.poll(packages).toMatchObject({ enabled: true, version: 2 });
			await writeFile(manifest, JSON.stringify({ name: 'Live app' }));
			await expect.poll(packages).toBeNull();
		} finally {
			await rm(liveApp, { recursive: true, force: true });
		}
	} finally {
		service.closeAllConnections();
		await new Promise<void>((resolve) => service.close(() => resolve()));
	}
});
