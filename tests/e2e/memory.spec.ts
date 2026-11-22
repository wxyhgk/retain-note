import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openStudio, resetFixture } from './studio.ts';

// 记忆: the AIs' memory (the tests' copy: <blog>-agents/memory), seen and changed in its window (⌘K › 记忆); 整理记忆's
// proposals, asked of a stand-in for DeepSeek on this machine, 同意 applied to the file.

const memoryFolder = () => join(`${process.env.STUDIO_BLOG_DIR}-agents`, 'memory');
const chats = () => `${process.env.STUDIO_BLOG_DIR}-chats`;
const CHAT = 'chat-20261122-101500';
const OLD = '- 2026-11-01 计算用 xtb 6.6（来源 chat-20261101-090000；已确认）';
const NEW = '- 2026-11-22 计算用 xtb 6.7（来源 chat-20261122-101500；已确认）';
const INDEX = `# 记忆\n\n${OLD}\n`;
const dialog = (page: Page) => page.locator('#memory-dialog');
const text = (page: Page) => page.locator('#memory-text');

function seed(): void {
	rmSync(memoryFolder(), { recursive: true, force: true });
	mkdirSync(memoryFolder(), { recursive: true });
	writeFileSync(join(memoryFolder(), 'MEMORY.md'), INDEX);
	writeFileSync(join(memoryFolder(), 'preferences.md'), '# 作者的偏好\n\n- 2026-10-24 回复一律用中文。\n');
	rmSync(join(chats(), 'memory-dream.json'), { force: true });
	rmSync(join(chats(), CHAT), { recursive: true, force: true });
}

async function openMemory(page: Page): Promise<void> {
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>记忆');
	await page.locator('#quick-find-dialog .quick-find-item', { hasText: '记忆' }).first().click();
	await expect(dialog(page)).toBeVisible();
}

test.beforeEach(() => {
	resetFixture();
	seed();
});

test.afterAll(() => {
	rmSync(memoryFolder(), { recursive: true, force: true });
	rmSync(join(chats(), 'memory-dream.json'), { force: true });
	rmSync(join(chats(), CHAT), { recursive: true, force: true });
});

test('记忆 window: its files (the index first), one changed and saved; changed by an AI meanwhile: said, loaded again; a new file, one deleted', async ({ page }) => {
	await openStudio(page);
	await openMemory(page);
	await expect(page.locator('#memory-files .memory-file')).toHaveText(['MEMORY.md', 'preferences.md']);
	await expect(text(page)).toHaveValue(INDEX);
	await expect(page.locator('#memory-chats')).toContainText('chat-20261101-090000');

	await text(page).fill(`${INDEX}- 2026-11-22 图都放在 assets/\n`);
	await page.locator('#memory-save').click();
	await expect(page.locator('#memory-status')).toHaveText('已保存');
	expect(readFileSync(join(memoryFolder(), 'MEMORY.md'), 'utf8')).toBe(`${INDEX}- 2026-11-22 图都放在 assets/\n`);

	// An AI writes it meanwhile: not written over.
	writeFileSync(join(memoryFolder(), 'MEMORY.md'), `${INDEX}- AI 写的\n`);
	await text(page).fill('# 我的');
	await page.locator('#memory-save').click();
	await expect(page.locator('#memory-status')).toHaveText('这个文件刚被 AI 改过');
	expect(readFileSync(join(memoryFolder(), 'MEMORY.md'), 'utf8')).toBe(`${INDEX}- AI 写的\n`);
	await page.locator('#memory-reload').click();
	await expect(text(page)).toHaveValue(`${INDEX}- AI 写的\n`);

	// A new file, asked its name; then deleted (asked first).
	page.once('dialog', (asked) => void asked.accept('projects/xtb'));
	await page.locator('#memory-new').click();
	await text(page).fill('# xtb\n');
	await page.locator('#memory-save').click();
	await expect(page.locator('#memory-files .memory-file')).toHaveText(['MEMORY.md', 'preferences.md', 'projects/xtb.md']);
	expect(readFileSync(join(memoryFolder(), 'projects', 'xtb.md'), 'utf8')).toBe('# xtb\n');
	page.once('dialog', (asked) => void asked.accept());
	await page.locator('#memory-delete').click();
	await expect(page.locator('#memory-files .memory-file')).toHaveText(['MEMORY.md', 'preferences.md']);
	expect(existsSync(join(memoryFolder(), 'projects', 'xtb.md'))).toBe(false);
});

/** DeepSeek's stand-in: one proposal that holds and one that does not (its lines not in the file); what it is asked kept. */
async function fakeModel() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push(String(JSON.parse(body).messages?.[0]?.content ?? ''));
			const proposals = [
				{ file: 'MEMORY.md', action: 'replace', old: OLD, new: NEW, why: '作者说改用 6.7 了', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
				{ file: 'MEMORY.md', action: 'delete', old: '- 不在文件里的一行', why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
			];
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ proposals }) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test('整理: 现在整理 asks the model with the day’s conversation; only the proposal that holds listed; 同意 changes the file', async ({ page }) => {
	mkdirSync(join(chats(), CHAT), { recursive: true });
	writeFileSync(join(chats(), CHAT, 'index.md'), '---\ntitle: "xtb"\n---\n\n```ask\n现在改用 xtb 6.7 了\n```\n\n好的。\n');
	const model = await fakeModel();
	try {
		await openStudio(page);
		expect(await put(page, '/api/studio/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/studio/panel-models', { provider: 'claude-account' })).toBe(true);
		await openMemory(page);
		await page.locator('#memory-tab-tidy').click();
		await expect(page.locator('#memory-proposals')).toContainText('没有等你看的建议');
		await page.locator('#memory-dream-run').click();

		const proposal = page.locator('#memory-proposals .memory-proposal');
		await expect(proposal).toHaveCount(1, { timeout: 15_000 });
		await expect(proposal.locator('.memory-proposal-why')).toHaveText('作者说改用 6.7 了');
		await expect(proposal.locator('.memory-proposal-evidence')).toContainText('「现在改用 xtb 6.7 了」');
		// (Other tests' conversations, on the same test server, read too.)
		await expect(page.locator('#memory-last-run')).toContainText('提了 1 条建议');
		await expect(page.locator('#memory-tab-tidy')).toHaveText('整理（1）');
		expect(model.asked).toHaveLength(1);
		expect(model.asked[0]).toContain('<conversation id="chat-20261122-101500">');
		expect(readFileSync(join(memoryFolder(), 'MEMORY.md'), 'utf8')).toBe(INDEX);

		await proposal.locator('.memory-accept').click();
		await expect(proposal).toHaveCount(0);
		await expect(page.locator('#memory-tidy-status')).toHaveText('已改好');
		expect(readFileSync(join(memoryFolder(), 'MEMORY.md'), 'utf8')).toBe(`# 记忆\n\n${NEW}\n`);
		await page.locator('#memory-tab-files').click();
		await expect(text(page)).toHaveValue(`# 记忆\n\n${NEW}\n`);
	} finally {
		await put(page, '/api/studio/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/studio/panel-models', { provider: 'claude-account' }).catch(() => {});
		await model.close();
	}
});
