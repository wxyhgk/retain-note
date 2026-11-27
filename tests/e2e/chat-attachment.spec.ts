import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';

import { ChatStore } from '@blog/agents/chat-store.mjs';
import { fileWorkspace, keepGeneratedFile } from '@blog/agents/attachments.mjs';
import type { ConversationRecord } from '@blog/agent-protocol/conversation.ts';

test('a restored turn shows its generated files under the answer, with preview and download', async ({ page }) => {
	const cwd = process.env.RETAINNOTE_BLOG_DIR!;
	const store = new ChatStore(`${cwd}-chats`);
	const id = store.newId();
	const note = store.page(id);
	const content = await readFile(new URL('./fixtures/office/report.pdf', import.meta.url));
	const name = '计算结果 (终稿).pdf';
	const csv = 'step,energy\n1,-76.41\n';
	const csvName = '数据.csv';
	try {
		const work = await fileWorkspace(note);
		await writeFile(join(work, name), content);
		await writeFile(join(work, csvName), csv);
		const attachment = await keepGeneratedFile(note, name);
		const table = await keepGeneratedFile(note, csvName);
		const now = new Date().toISOString();
		const record: ConversationRecord = {
			id, cwd, title: '对话附件测试', named: true, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null,
			created: now, updated: now, configOptions: [], slug: null, service: null, pageThrough: null,
			items: [{ kind: 'user', id: 'user', text: '发一份报告' }, attachment, { kind: 'message', id: 'progress', text: '正在整理数据。' }, table, { kind: 'message', id: 'answer', text: '报告已生成。' }],
		};
		await store.save(record);
		await page.goto(`/retainnote?chat=${encodeURIComponent(id)}`);
		const chat = page.locator('#chat-view');
		const results = chat.getByRole('group', { name: '本轮产物' });
		await expect(chat.locator('.ai-answer[data-item="answer"] + .ai-answer-files')).toBeVisible();
		await expect(results.getByRole('link')).toHaveCount(2);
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
		expect((await page.request.get(`${csvUrl}?inline=1`)).headers()['content-disposition']).toMatch(/^attachment;/u);

		const download = page.waitForEvent('download');
		await link.click();
		const file = await download;
		expect(file.suggestedFilename()).toBe(name);
		expect(await readFile(await file.path())).toEqual(content);
		const csvDownload = page.waitForEvent('download');
		await results.getByRole('link', { name: `下载 ${csvName}` }).click();
		expect(await readFile(await (await csvDownload).path(), 'utf8')).toBe(csv);
		expect((await page.request.get(href.replace(attachment.id, 'other-file'))).status()).toBe(404);
		await page.reload();
		await expect(link).toBeVisible();
		await expect(results.getByRole('link')).toHaveCount(2);
	} finally {
		await rm(dirname(note), { recursive: true, force: true });
	}
});
