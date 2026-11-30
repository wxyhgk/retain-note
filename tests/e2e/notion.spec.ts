import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { FakeNotion, rich } from '../../src/retainnote/server/notion/fake-notion.mjs';
import { editor, openSettings, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 连接 Notion (server/notion/): its key in 设置 › Notion; a page of Notion's brought in; a page sent there and sent
// again. Notion is a stand-in on this machine (fake-notion.mjs), its address in the RetainNote's settings.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
let server: Server;
let notion: FakeNotion;

/** The stand-in, over HTTP: what the RetainNote's server asks it, answered as Notion would. */
test.beforeEach(async () => {
	resetFixture();
	notion = new FakeNotion({ base: 'http://placeholder/v1' });
	server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const url = `${notion.base.replace(/\/v1$/u, '')}${request.url}`;
		const headers = Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key, String(value)]));
		const multipart = headers['content-type']?.startsWith('multipart/');
		const body = chunks.length ? (multipart ? await new Request(url, { method: 'POST', headers, body: Buffer.concat(chunks) }).formData() : Buffer.concat(chunks).toString()) : undefined;
		const answer = await notion.fetch(url, { method: request.method, headers: { Authorization: headers.authorization ?? '' }, body });
		response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/json' });
		response.end(Buffer.from(await answer.arrayBuffer()));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	notion.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, notion: { api: notion.base } }));
});

test.afterEach(async () => {
	await new Promise((done) => server.close(done));
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete kept.notion;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

const keyIn = () => {
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, notion: { ...kept.notion, token: notion.token } }));
};

test('设置 › 连接 › Notion: a key Notion does not take, said so; one it does, whom it lets in; never shown again', async ({ page }) => {
	await openRetainNote(page);
	const shown = await openSettings(page, 'notion');
	await shown.locator('#notion-token').fill('wrong');
	await shown.locator('#notion-settings-save').click();
	await expect(shown.locator('#notion-settings-status')).toHaveText(/Notion 不认这个密钥/u);
	await expect(shown.locator('#notion-settings-status')).toHaveClass(/is-error/u);
	await shown.locator('#notion-token').fill(notion.token);
	await shown.locator('#notion-settings-save').click();
	await expect(shown.locator('#notion-settings-status')).toHaveText('已连上 Notion：我的工作区（集成「RetainNote」）');
	await expect(shown.locator('#notion-token')).toHaveValue('');
	await expect(shown.locator('#notion-token')).toHaveAttribute('placeholder', '已保存（不改就空着）');
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).notion.token).toBe(notion.token);
});

test('从 Notion 导入: without a key, sent to 设置; with one, a page shared with it found and brought in, its sub-page and picture with it', async ({ page }) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'import-notion');
	const dialog = page.locator('#notion-dialog');
	await expect(dialog).toContainText('还没有连上 Notion');
	await dialog.locator('#notion-open-settings').click();
	await expect(page.locator('#settings-notion')).toBeVisible();
	await page.keyboard.press('Escape');

	keyIn();
	notion.downloads.set(`${notion.base.replace(/\/v1$/u, '')}/files/plot.png`, { bytes: readFileSync(new URL('./fixtures/plot.png', import.meta.url)), type: 'image/png' });
	const top = notion.addPage({ title: '组会记录', icon: '📓', blocks: [{ type: 'paragraph', paragraph: { rich_text: rich('这周算了水。') } }, { type: 'image', image: { type: 'file', file: { url: `${notion.base.replace(/\/v1$/u, '')}/files/plot.png` }, caption: rich('能量') } }] });
	notion.addPage({ title: '第二周', parent: top.id, blocks: [{ type: 'paragraph', paragraph: { rich_text: rich('第二周的话') } }] });
	notion.addPage({ title: '别的页面' });
	await workspaceMenu(page, 'import-notion');
	await expect(dialog.locator('.notion-result')).toHaveCount(3);
	await dialog.locator('#notion-search').fill('组会');
	await expect(dialog.locator('.notion-result')).toHaveCount(1);
	await dialog.locator('.notion-result', { hasText: '组会记录' }).click();
	await expect(page.locator('#breadcrumb-title')).toHaveText('组会记录');
	await expect(page.getByText('从 Notion 导入了 2 个页面、1 个文件')).toBeVisible();
	await expect(editor(page).getByText('这周算了水。')).toBeVisible();
	await expect.poll(() => editor(page).locator('img[alt="能量"]').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
	await expect(editor(page).locator('a', { hasText: '第二周' })).toBeVisible();
	await expect(page.locator('#article-list .page-row', { hasText: '第二周' })).toHaveCount(1);
	// Found again: here already.
	await workspaceMenu(page, 'import-notion');
	await dialog.locator('#notion-search').fill('组会');
	await expect(dialog.locator('.notion-result', { hasText: '组会记录' })).toContainText('已在 RetainNote');
});

test('⋯ › 发送到 Notion: the first time under a page chosen; again, that page changed; changed there since, asked first', async ({ page }) => {
	keyIn();
	const inbox = notion.addPage({ title: '收件箱' });
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '发送到 Notion', exact: true }).click();
	const dialog = page.locator('#notion-dialog');
	await dialog.locator('.notion-result', { hasText: '收件箱' }).click();
	await expect(page.getByText('已发送到 Notion')).toBeVisible();
	const sent = [...notion.objects.values()].find((thing) => thing.object === 'page' && thing.parent?.page_id === inbox.id)!;
	expect(sent.properties.title.title[0].plain_text).toBe('RetainNote 测试夹具');
	const blocks = notion.tree(sent.id);
	expect(blocks.length).toBeGreaterThan(3);
	expect(blocks.some((block) => block.type === 'code' && block.code.caption?.[0]?.text?.content === 'xyz')).toBe(true);

	// Again: no asking where; the same page, its blocks anew.
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '发送到 Notion', exact: true }).click();
	await expect(page.getByText('已更新 Notion 里的这一页')).toBeVisible();
	await expect(dialog).toHaveCount(0);
	expect(notion.tree(sent.id).length).toBe(blocks.length);

	// Changed in Notion since: asked; no, nothing sent.
	notion.touch(sent.id);
	const asked: string[] = [];
	page.once('dialog', (shown) => {
		asked.push(shown.message());
		void shown.dismiss();
	});
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '发送到 Notion', exact: true }).click();
	await expect.poll(() => asked).toEqual([expect.stringMatching(/Notion 里的这一页在上次发送后改过/u)]);
	page.once('dialog', (shown) => void shown.accept());
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '发送到 Notion', exact: true }).click();
	await expect(page.getByText('已更新 Notion 里的这一页')).toBeVisible();
});
