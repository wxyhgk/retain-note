import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openFold, openRetainNote, openSettings } from './retainnote.ts';

test('[EXT-01] the original Pi conversation can run a CSV rule after desktop approval', async ({ page }) => {
	const token = process.env.E2E_RULE_REVIEW_TOKEN;
	test.skip(!token || process.env.E2E_RUNTIME_CONTROLS !== '1', 'Requires the isolated Pi and desktop review fixtures.');
	const fixture = JSON.parse(await readFile(new URL('../fixtures/research-csv-rule.json', import.meta.url), 'utf8'));
	const base = '/api/retainnote/rule-extensions';
	const path = '/extensions/' + fixture.id;
	let attachment = '';
	let preflight: unknown;
	const service = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const part of request) chunks.push(part);
		const { messages } = JSON.parse(Buffer.concat(chunks).toString());
		const turn = messages.slice(messages.findLastIndex(({ role }: { role: string }) => role === 'user'));
		const tools = turn.filter(({ role }: { role: string }) => role === 'tool');
		const proposing = JSON.stringify(turn[0]?.content ?? '').includes('提交规则');
		let call: [string, object] | undefined;
		if (proposing && !tools.length) call = ['invoke_capability', { id: 'extensions.propose', args: fixture }];
		if (!proposing && !tools.length) call = ['list_capabilities', { path }];
		if (!proposing && tools.length === 1) {
			try {
				const [node] = JSON.parse(tools[0].content);
				if (node?.path === path + '/preflight') call = ['invoke_capability', { id: node.id, args: { attachment } }];
			} catch {}
		}
		if (!proposing && tools.length === 2) preflight = JSON.parse(tools[1].content);
		const delta = call
			? { role: 'assistant', tool_calls: [{ index: 0, id: 'rule_' + tools.length, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }
			: { role: 'assistant', content: proposing ? '规则已提交。' : '预检已完成。' };
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.end('data: ' + JSON.stringify({ id: 'rules', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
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
		await page.addInitScript((token) => { window.retainNoteReviewToken = token; }, token);
		await openRetainNote(page);
		const conversations = '/api/retainnote/conversations';
		// Preparing another agent drops the spare Pi from the previous test's model server.
		const other = await page.request.post(conversations, { data: { agent: 'claude' } });
		expect(other.status()).toBe(201);
		const created = await page.request.post(conversations, { data: { agent: 'pi' } });
		expect(created.status()).toBe(201);
		const { id } = await created.json();
		const conversation = conversations + '/' + id;
		const prompt = (text: string, files: string[] = []) => page.request.post(conversation + '/prompt', { data: { text, files } });
		expect((await prompt('提交规则')).status()).toBe(202);

		await expect.poll(async () => (await (await page.request.get(base)).json()).pending.length).toBe(1);
		const { pending: [{ digest }] } = await (await page.request.get(base)).json();
		expect((await page.request.post(base + '/approve', { data: { id: fixture.id, digest } })).status()).toBe(403);
		const settings = await openSettings(page, 'plugins');
		// Under 高级.
		await openFold(page, 'plugins-advanced');
		const review = settings.getByRole('region', { name: 'CSV 规则扩展' });
		await review.getByText(fixture.title, { exact: false }).click();
		await expect(review.getByText(digest, { exact: false })).toBeVisible();
		await expect(review.getByText('TS01,missing,1.5', { exact: false })).toBeVisible();
		await review.getByRole('button', { name: '批准并启用' }).click();
		await expect(review.getByRole('button', { name: '停用' })).toBeVisible();

		await page.goto('/retainnote?chat=' + encodeURIComponent(id));
		const chat = page.locator('#chat-view');
		await expect(chat.getByText('规则已提交。')).toBeVisible();
		const upload = await page.request.post(conversation + '/files?name=result.csv', {
			headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(fixture.examples[1].csv),
		});
		expect(upload.status()).toBe(201);
		attachment = (await upload.json()).path;
		expect((await prompt('预检刚上传的 CSV', [attachment])).status()).toBe(202);
		await expect(chat.getByText('预检已完成。')).toBeVisible();
		expect(preflight).toMatchObject({ ok: false, rows: 2, issueCount: 3, issues: [
			{ code: 'unique', row: 3, column: 'run_id' },
			{ code: 'number', row: 3, column: 'energy_hartree' },
			{ code: 'integer', row: 3, column: 'imaginary_modes' },
		] });
	} finally {
		service.closeAllConnections();
		await new Promise<void>((resolve) => service.close(() => resolve()));
	}
});
