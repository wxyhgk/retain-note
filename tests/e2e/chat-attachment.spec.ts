import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';

import { ChatStore } from '@blog/agents/chat-store.mjs';
import { fileWorkspace, keepGeneratedFile } from '@blog/agents/attachments.mjs';
import type { ConversationRecord } from '@blog/agent-protocol/conversation.ts';
import { openRetainNote, resetFixture } from './retainnote.ts';

test('a generated file can be downloaded from a restored conversation', async ({ page }) => {
	resetFixture();
	const cwd = process.env.RETAINNOTE_BLOG_DIR!;
	const store = new ChatStore(`${cwd}-chats`);
	const id = store.newId();
	const note = store.page(id);
	const content = '%PDF-1.4\n';
	const name = '计算结果 (终稿).pdf';
	try {
		const work = await fileWorkspace(note);
		await writeFile(join(work, name), content);
		const attachment = await keepGeneratedFile(note, name);
		const now = new Date().toISOString();
		const record: ConversationRecord = {
			id, cwd, title: '对话附件测试', named: true, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null,
			created: now, updated: now, configOptions: [], slug: null, service: null, pageThrough: null,
			items: [{ kind: 'user', id: 'user', text: '发一份报告' }, attachment, { kind: 'message', id: 'answer', text: '报告已生成。' }],
		};
		await store.save(record);
		await openRetainNote(page);
		await page.getByRole('tab', { name: 'AI 问答' }).click();
		await page.locator('#chat-list').getByText(record.title!, { exact: true }).click();
		const link = page.locator('#chat-view').getByRole('link', { name });
		await expect(link).toBeVisible();
		const href = (await link.getAttribute('href'))!;
		const response = await page.request.get(href);
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toBe('application/pdf');
		expect(response.headers()['content-disposition']).toMatch(/^attachment;/u);
		const download = page.waitForEvent('download');
		await link.click();
		const file = await download;
		expect(file.suggestedFilename()).toBe(name);
		expect(await readFile(await file.path(), 'utf8')).toBe(content);
		expect((await page.request.get(href.replace(attachment.id, 'other-file'))).status()).toBe(404);
		await page.reload();
		await expect(link).toBeVisible();
	} finally {
		await rm(dirname(note), { recursive: true, force: true });
	}
});
