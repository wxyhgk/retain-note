import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { ChatStore } from '@blog/agents/chat-store.mjs';
import { fileWorkspace, keepGeneratedFile } from '@blog/agents/attachments.mjs';
import type { ConversationRecord } from '@blog/agent-protocol/conversation.ts';

const pdfName = '计算结果 (终稿).pdf';
const csvName = '数据.csv';
const csv = 'step,energy\n1,-76.41\n';
const report = new URL('./fixtures/office/report.pdf', import.meta.url);
const workbook = new URL('./fixtures/office/report.docx', import.meta.url);
const picture = new URL('./fixtures/plot.png', import.meta.url);

test('a restored turn shows its generated files under the answer, with preview and download', async ({ page }) => {
	const cwd = process.env.RETAINNOTE_BLOG_DIR!;
	const store = new ChatStore(`${cwd}-chats`);
	const id = store.newId();
	const note = store.page(id);
	const content = await readFile(report);
	const name = pdfName;
	try {
		const work = await fileWorkspace(note);
		await writeFile(join(work, name), content);
		await writeFile(join(work, csvName), csv);
		await writeFile(join(work, '图.png'), await readFile(picture));
		await writeFile(join(work, '损坏.png'), 'not a png');
		await writeFile(join(work, '摘要.docx'), await readFile(workbook));
		await writeFile(join(work, '结果.txt'), '计算完成');
		const attachment = await keepGeneratedFile(note, name);
		const table = await keepGeneratedFile(note, csvName);
		const image = await keepGeneratedFile(note, '图.png');
		const brokenImage = await keepGeneratedFile(note, '损坏.png');
		const document = await keepGeneratedFile(note, '摘要.docx');
		const textFile = await keepGeneratedFile(note, '结果.txt');
		const now = new Date().toISOString();
		const record: ConversationRecord = {
			id, cwd, title: '对话附件测试', named: true, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null,
			created: now, updated: now, configOptions: [], slug: null, service: null, pageThrough: null,
			items: [{ kind: 'user', id: 'user', text: '发一份报告' }, attachment, { kind: 'message', id: 'progress', text: '正在整理数据。' }, table, image, brokenImage, document, textFile, { kind: 'message', id: 'answer', text: '报告已生成。' }],
		};
		await store.save(record);
		await page.goto(`/retainnote?chat=${encodeURIComponent(id)}`);
		await checkFiles(page, content);
	} finally {
		await rm(dirname(note), { recursive: true, force: true });
	}
});

async function checkFiles(page: Page, content: Buffer) {
	const name = pdfName;
	const chat = page.locator('#chat-view');
	const results = chat.getByRole('group', { name: '本轮产物' });
	await expect(chat.locator('.ai-answer', { hasText: '报告已生成。' }).locator('xpath=following-sibling::*[1]').and(chat.locator('.ai-answer-files'))).toBeVisible();
	await expect(results.getByRole('link')).toHaveCount(6);
	const link = results.getByRole('link', { name: `下载 ${name}`, exact: true });
	await expect(link).toBeVisible();
	const href = (await link.getAttribute('href'))!;
	const response = await page.request.get(href);
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toBe('application/pdf');
	expect(response.headers()['content-disposition']).toMatch(/^attachment;/u);
	const pdfPreview = page.waitForResponse((response) => new URL(response.url()).searchParams.get('inline') === '1');
	await results.getByRole('button', { name: name, exact: false }).click();
	const sheet = page.getByRole('dialog', { name });
	await expect(sheet.locator('iframe')).toBeVisible();
	const inline = await pdfPreview;
	expect(inline.ok()).toBe(true);
	expect(inline.headers()['content-disposition']).toMatch(/^inline;/u);
	await sheet.getByRole('button', { name: '关闭' }).click();

	await results.getByRole('button', { name: csvName, exact: false }).click();
	const csvSheet = page.getByRole('dialog', { name: csvName });
	await expect(csvSheet.getByRole('columnheader', { name: 'energy' })).toBeVisible();
	await expect(csvSheet.getByRole('cell', { name: '-76.41' })).toBeVisible();
	await csvSheet.getByRole('button', { name: '关闭' }).click();
	const csvUrl = (await results.getByRole('link', { name: `下载 ${csvName}` }).getAttribute('href'))!;
	expect((await page.request.get(`${csvUrl}?inline=1`)).headers()['content-disposition']).toMatch(/^inline;/u);
	const imageUrl = (await results.getByRole('link', { name: '下载 图.png' }).getAttribute('href'))!;
	const imageResponse = await page.request.get(`${imageUrl}?inline=1`);
	expect(imageResponse.headers()['content-disposition']).toMatch(/^inline;/u);
	expect(imageResponse.headers()['content-type']).toBe('image/png');
	await results.getByRole('button', { name: /图\.png/u }).click();
	await expect.poll(() => page.getByRole('dialog', { name: '图.png' }).locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
	await page.getByRole('dialog', { name: '图.png' }).getByRole('button', { name: '关闭' }).click();
	await results.getByRole('button', { name: /损坏\.png/u }).click();
	await expect(page.getByRole('dialog', { name: '损坏.png' })).toContainText('读不到图片 损坏.png');
	await page.getByRole('dialog', { name: '损坏.png' }).getByRole('button', { name: '关闭' }).click();
	await results.getByRole('button', { name: /摘要\.docx/u }).click();
	await expect(page.getByRole('dialog', { name: '摘要.docx' }).locator('.office-document')).toBeVisible();
	await page.getByRole('dialog', { name: '摘要.docx' }).getByRole('button', { name: '关闭' }).click();
	await results.getByRole('button', { name: /结果\.txt/u }).click();
	await expect(page.getByRole('dialog', { name: '结果.txt' }).locator('.file-preview-text')).toHaveText('计算完成');
	await page.getByRole('dialog', { name: '结果.txt' }).getByRole('button', { name: '关闭' }).click();

	const download = page.waitForEvent('download');
	await link.click();
	const file = await download;
	expect(file.suggestedFilename()).toBe(name);
	expect(await readFile(await file.path())).toEqual(content);
	const csvDownload = page.waitForEvent('download');
	await results.getByRole('link', { name: `下载 ${csvName}` }).click();
	expect(await readFile(await (await csvDownload).path(), 'utf8')).toBe(csv);
	expect((await page.request.get(href.replace(/\/attachments\/[^/]+\//u, '/attachments/other-file/'))).status()).toBe(404);
	await page.reload();
	await expect(link).toBeVisible();
	await expect(results.getByRole('link')).toHaveCount(6);
}

if (process.env.E2E_FILE_ACCEPTANCE === '1') {
	test('[FILE-01] Pi publishes two files while the reader switches conversations', async ({ page }, testInfo) => {
		const cwd = process.env.RETAINNOTE_BLOG_DIR!;
		const content = await readFile(report);
		const reportSource = join(cwd, 'report-fixture.pdf');
		const release = Promise.withResolvers<void>();
		const calls: string[] = [];
		const shellWord = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
		const service = createServer(async (request, response) => {
			let body = '';
			for await (const part of request) body += part;
			const { messages } = JSON.parse(body);
			const tools = messages.slice(messages.findLastIndex((message: { role: string }) => message.role === 'user') + 1)
				.filter((message: { role: string }) => message.role === 'tool');
			const next = () => {
				switch (tools.length) {
					case 0: return ['invoke_capability', { id: 'files.workspace', args: {} }] as const;
					case 1: {
						const { path } = JSON.parse(tools[0].content);
						const pdf = shellWord(join(path, pdfName));
						const table = shellWord(join(path, csvName));
						return ['bash', { command: 'cp ' + shellWord(reportSource) + ' ' + pdf + ' && printf %s ' + shellWord(csv) + ' > ' + table }] as const;
					}
					case 2: return ['invoke_capability', { id: 'files.show', args: { path: pdfName } }] as const;
					case 3: return ['invoke_capability', { id: 'files.show', args: { path: csvName } }] as const;
					default: return undefined;
				}
			};
			if (tools.length === 3) await release.promise;
			const call = next();
			const delta = call
				? { role: 'assistant', tool_calls: [{ index: 0, id: 'file_' + tools.length, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }
				: { role: 'assistant', content: '报告已生成。' };
			if (call) calls.push('id' in call[1] ? call[1].id : call[0]);
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			response.end('data: ' + JSON.stringify({ id: 'file', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
		});
		await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
		try {
			await writeFile(reportSource, content);
			const piDir = cwd + '-pi';
			await mkdir(piDir, { recursive: true });
			await writeFile(join(piDir, 'models.json'), JSON.stringify({
				providers: { fixture: { baseUrl: 'http://127.0.0.1:' + (service.address() as AddressInfo).port + '/v1',
					api: 'openai-completions', apiKey: 'fixture-key', authHeader: true, models: [{ id: 'fixture', name: 'Fixture' }] } },
			}));
			await writeFile(join(piDir, 'settings.json'), JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'fixture' }));

			const api = '/api/retainnote/conversations';
			// Preparing the other agent discards any spare Pi using the previous test's model server.
			const other = await page.request.post(api, { data: { agent: 'claude' } });
			expect(other.status()).toBe(201);
			const { id: otherId } = await other.json();
			const created = await page.request.post(api, { data: { agent: 'pi' } });
			expect(created.status()).toBe(201);
			const { id } = await created.json();
			const address = '/retainnote?chat=' + encodeURIComponent(id);
			await page.goto(address);
			const chat = page.locator('#chat-view');
			await expect(chat).toBeVisible();
			const sent = await page.request.post(api + '/' + id + '/prompt', { data: { text: '把这次计算整理成 PDF 和 CSV' } });
			expect(sent.status()).toBe(202);

			const pdf = chat.getByRole('link', { name: '下载 ' + pdfName, exact: true });
			await expect(pdf).toBeVisible();
			const firstUrl = await pdf.getAttribute('href');
			expect(firstUrl).toContain('/' + id + '/attachments/');
			await expect(chat.getByRole('link', { name: '下载 ' + csvName, exact: true })).toHaveCount(0);
			await page.goto('/retainnote?chat=' + encodeURIComponent(otherId));
			await expect(chat).toBeVisible();
			await expect(chat.getByRole('link', { name: /^下载 /u })).toHaveCount(0);
			release.resolve();
			const store = new ChatStore(cwd + '-chats');
			await expect.poll(async () => (await store.read(id))?.items.some((item) =>
				item.kind === 'message' && item.text === '报告已生成。')).toBe(true);
			await expect(chat.getByRole('link', { name: /^下载 /u })).toHaveCount(0);
			await page.goto(address);
			await expect(pdf).toHaveAttribute('href', firstUrl!);
			await checkFiles(page, content);
			const links = await chat.getByRole('group', { name: '本轮产物' }).getByRole('link').evaluateAll((nodes) =>
				nodes.map((node) => node.getAttribute('href')));
			expect(links).toHaveLength(2);
			expect(new Set(links).size).toBe(2);
			const kept = (await store.read(id))!.items.filter((item) => item.kind === 'attachment');
			expect(kept).toHaveLength(2);
			for (const item of kept) expect(links.some((href) => href?.includes('/attachments/' + item.id + '/'))).toBe(true);
			expect(calls).toEqual(['files.workspace', 'bash', 'files.show', 'files.show']);
			await testInfo.attach('attachment-ids', { body: JSON.stringify({ conversation: id, files: kept.map(({ id, name }) => ({ id, name })) }), contentType: 'application/json' });
		} finally {
			release.resolve();
			service.closeAllConnections();
			await new Promise<void>((resolve) => service.close(() => resolve()));
			await rm(reportSource, { force: true });
		}
	});
}
