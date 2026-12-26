import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openSettings, openRetainNote, resetFixture, slug, deepSeekStandIn } from './retainnote.ts';

// 设置 › AI › 对话整理: its switches kept; 现在整理所有对话 run against DeepSeek's stand-in on this machine (the test
// server asks no other) over conversations seeded in chats/: each titled, filed into a folder there or a new one, one
// left where it was; what it did said, and seen in the library.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const SCF = 'chat-20261101-090000';
const MEETING = 'chat-20261101-091000';
const IDLE = 'chat-20261101-092000';
const SEEDED = [SCF, MEETING, IDLE];

/** A conversation kept in chats/ as the RetainNote keeps one. */
function seed(id: string, asked: string, { article = null as string | null } = {}): void {
	const at = '2026-11-01T09:00:00.000Z';
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	const record = { id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: article, title: '看看这篇文章', created: at, updated: at, service: null, configOptions: [], items: [{ kind: 'user', id: 'u1', text: asked }, { kind: 'message', id: 'm1', text: '好的，我看了。' }], pageThrough: 'm1' };
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify(record));
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: "看看这篇文章"\n---\n\n\`\`\`ask\n${asked}\n\`\`\`\n\n好的，我看了。\n`);
}

/** DeepSeek's stand-in: answers by what the conversation is about (others', left untitled and unfiled); what it is asked kept. */
async function standIn() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const content = (JSON.parse(body) as { messages: Array<{ content: string }> }).messages[0].content;
			asked.push(content);
			const hf = content.match(/- (f-[0-9a-f]+)：HF 推导/u)?.[1] ?? null;
			const answer = content.includes('SCF 为什么不收敛')
				? { title: 'HF 推导：SCF 收敛问题', folder: hf, why: '在推 HF' }
				: content.includes('组会的幻灯片')
					? { title: '组会幻灯片准备', folder: null, newFolder: { name: '组会', parent: null }, why: '组会' }
					: content.includes('随便试试')
						? { title: '试一下功能', folder: null, why: '闲聊' }
						: {};
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, close: () => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())) };
}

const call = (page: Page, method: string, path: string, body?: object) =>
	page.evaluate(
		async ([method, path, body]) => {
			const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
			return response.json();
		},
		[method, path, body] as const,
	);

type Library = { folders: Array<{ id: string; name: string; parent: string | null }>; chats: Record<string, { folder?: string | null; by?: string; tidied?: number }> };

test.beforeEach(() => {
	resetFixture();
	for (const id of SEEDED) rmSync(join(chats(), id), { recursive: true, force: true });
});

test('对话整理: switches kept; 现在整理所有对话 titles the seeded conversations and files them (into a folder there, a new one, none)', async ({ page }) => {
	seed(SCF, `SCF 为什么不收敛`, { article: slug });
	seed(MEETING, '帮我准备组会的幻灯片');
	seed(IDLE, '随便试试');
	const stand = await standIn();
	const made: string[] = [];
	try {
		await openRetainNote(page);
		// Those other tests left on this test server: gone over one by one with a pause between, they would take minutes.
		const { conversations: there } = (await call(page, 'GET', '/api/retainnote/conversations')) as { conversations: Array<{ id: string }> };
		for (const { id } of there) if (!SEEDED.includes(id)) await call(page, 'POST', `/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, {});
		deepSeekStandIn(stand.url);
		const hf = (await call(page, 'POST', '/api/retainnote/library/folders', { name: 'HF 推导' })) as { id: string };
		made.push(hf.id);

		const shown = (await openSettings(page, 'ai-chats')).locator('#chat-tidy-settings');
		await expect(shown.locator('#chat-tidy-model')).toContainText('DeepSeek');
		// All on, filed directly; 先问我 chosen and back, kept.
		for (const id of ['title', 'file', 'archive']) await expect(shown.locator(`#chat-tidy-${id} [role="switch"]`)).toHaveAttribute('aria-checked', 'true');
		await expect(shown.locator('#chat-tidy-mode')).toHaveValue('move');
		await shown.locator('#chat-tidy-mode').selectOption('ask');
		await expect.poll(() => JSON.parse(readFileSync(settingsFile(), 'utf8')).chatTidy?.mode).toBe('ask');
		await shown.locator('#chat-tidy-mode').selectOption('move');
		await expect.poll(() => JSON.parse(readFileSync(settingsFile(), 'utf8')).chatTidy?.mode).toBe('move');
		await shown.locator('#chat-tidy-archive [role="switch"]').click();
		await expect(shown.locator('#chat-tidy-archive [role="switch"]')).toHaveAttribute('aria-checked', 'false');
		expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).chatTidy.archive).toBe(false);

		await shown.locator('#chat-tidy-run').click();
		await expect(shown.locator('#chat-tidy-run-line')).toContainText('起了 3 个标题，放好 2 个，新建 1 个文件夹', { timeout: 30_000 });
		await expect(shown.locator('#chat-tidy-error')).toHaveCount(0);

		// The article it began on told the model.
		expect(stand.asked.find((content) => content.includes('SCF 为什么不收敛'))).toContain('《RetainNote 测试夹具》');
		const library = (await call(page, 'GET', '/api/retainnote/library')) as Library;
		const meeting = library.folders.find((folder) => folder.name === '组会');
		expect(meeting).toBeTruthy();
		made.push(meeting!.id);
		expect(library.chats[SCF]).toMatchObject({ folder: hf.id, by: 'ai' });
		expect(library.chats[MEETING]).toMatchObject({ folder: meeting!.id, by: 'ai' });
		expect(library.chats[IDLE]?.folder ?? null).toBeNull();
		const { conversations } = (await call(page, 'GET', '/api/retainnote/conversations')) as { conversations: Array<{ id: string; title: string; titledBy?: string }> };
		const titles = Object.fromEntries(conversations.filter((entry) => SEEDED.includes(entry.id)).map((entry) => [entry.id, [entry.title, entry.titledBy]]));
		expect(titles).toEqual({ [SCF]: ['HF 推导：SCF 收敛问题', 'ai'], [MEETING]: ['组会幻灯片准备', 'ai'], [IDLE]: ['试一下功能', 'ai'] });

		// Undone (撤销): back where it was, and not filed again (nor asked of the model again). Other conversations of
		// this test server (other tests') may be gone over meanwhile: only this one is looked at.
		await call(page, 'POST', `/api/retainnote/library/chats/${SCF}/undo`);
		const asked = stand.asked.length;
		const clicked = Date.now();
		await shown.locator('#chat-tidy-run').click();
		// That run over (begun after the click, not running any more).
		await expect
			.poll(async () => {
				const tidy = (await call(page, 'GET', '/api/retainnote/chat-tidy')) as { running: boolean; run: { started: number; state: string } | null };
				return !tidy.running && (tidy.run?.started ?? 0) >= clicked - 1000;
			}, { timeout: 30_000 })
			.toBe(true);
		expect(stand.asked.slice(asked).some((content) => content.includes('SCF 为什么不收敛'))).toBe(false);
		expect(((await call(page, 'GET', '/api/retainnote/library')) as Library).chats[SCF].folder ?? null).toBeNull();
	} finally {
		for (const id of SEEDED) await call(page, 'POST', `/api/retainnote/conversations/${id}/delete`).catch(() => {});
		for (const id of made) await call(page, 'DELETE', `/api/retainnote/library/folders/${id}`).catch(() => {});
		deepSeekStandIn(false);
		if (existsSync(settingsFile())) {
			const { chatTidy, ...rest } = JSON.parse(readFileSync(settingsFile(), 'utf8'));
			writeFileSync(settingsFile(), JSON.stringify(rest));
		}
		await stand.close();
	}
});
