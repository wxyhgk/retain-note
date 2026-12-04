import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { resetFixture } from './retainnote.ts';

// A note named in AI 问答 (a link in an answer, a citation of its lines) clicked: opened beside the conversation, in a
// column at the right, written in as in the middle (wiring/note-beside-chat.ts); the conversation stays. ⤢ makes it the
// page, × closes it; a reload finds it there again (`?note=`).

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
let made: string[] = [];

function seed(): string {
	const id = `chat-19990808-000001-${Date.now()}`;
	const at = Date.parse('2026-12-04T06:00:00.000Z');
	const items = [
		{ kind: 'user', id: 'u1', text: '这篇笔记讲了什么', context: { article: null, selection: null, mentions: [] }, turn: { startedAt: at, endedAt: at + 5000, ended: 'done' } },
		{ kind: 'message', id: 'm1', text: '见《RetainNote 测试夹具》。开头一段 [retainnote-fixture#L9]。' },
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '旁边的笔记'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null, title: '旁边的笔记', named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	made.push(id);
	return id;
}

const shell = (page: Page) => page.locator('.retainnote-shell');
const chatView = (page: Page) => page.locator('#chat-view');
const note = (page: Page) => page.locator('.editor-panel');
const title = (page: Page) => page.locator('#article-title-input');
const answer = (page: Page) => chatView(page).locator('.ai-message').first();
const address = (page: Page) => new URL(page.url()).searchParams;

test.beforeEach(() => {
	resetFixture();
	made = [];
});
test.afterEach(() => {
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
});

test('a note named in AI 问答, clicked: beside the conversation (written in there), the conversation staying; again after a reload; × closes it, ⤢ makes it the page', async ({ page }) => {
	await page.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 600_000;
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	const id = seed();
	await page.goto(`/retainnote?${new URLSearchParams({ chat: id })}`);
	await expect(answer(page)).toBeVisible({ timeout: 20_000 });
	await expect(note(page)).toBeHidden();

	// The link in the answer: the note at the right, the conversation where it was, at the left.
	await answer(page).locator('a.ai-page-link[data-page]').click();
	await expect(shell(page)).toHaveAttribute('data-view', 'chat');
	await expect(shell(page)).toHaveAttribute('data-note-beside', '');
	await expect(note(page)).toBeVisible();
	await expect(title(page)).toHaveValue('RetainNote 测试夹具');
	await expect(answer(page)).toBeVisible();
	const left = await chatView(page).boundingBox();
	const right = await note(page).boundingBox();
	expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 1);
	expect(right!.width).toBeGreaterThan(400);
	expect(address(page).get('note')).toBe('retainnote-fixture');
	expect(address(page).get('chat')).toBe(id);
	await page.screenshot({ path: test.info().outputPath('beside.png') });

	// Written in there, as in the middle.
	const editor = note(page).locator('#crepe-editor .ProseMirror');
	await editor.locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
	await page.keyboard.type('旁边写的');
	await expect(editor).toContainText('旁边写的');

	// Again after a reload.
	await page.reload();
	await expect(answer(page)).toBeVisible({ timeout: 20_000 });
	await expect(shell(page)).toHaveAttribute('data-note-beside', '');
	await expect(title(page)).toHaveValue('RetainNote 测试夹具');

	// A citation of its lines: there too, at them.
	await answer(page).locator('a.ai-cite').first().click();
	await expect(shell(page)).toHaveAttribute('data-view', 'chat');
	await expect(page.locator('.search-flash.cite-flash').first()).toBeVisible();

	// ×: closed, the conversation the whole middle again.
	await page.getByRole('button', { name: '关闭', exact: true }).click();
	await expect(shell(page)).not.toHaveAttribute('data-note-beside', '');
	await expect(note(page)).toBeHidden();
	expect(address(page).get('note')).toBeNull();

	// ⤢: the note as the page (the conversation back in the side).
	await answer(page).locator('a.ai-page-link[data-page]').click();
	await expect(note(page)).toBeVisible();
	await page.getByRole('button', { name: '整页打开', exact: true }).click();
	await expect(shell(page)).toHaveAttribute('data-view', 'editor');
	await expect(title(page)).toHaveValue('RetainNote 测试夹具');
	await expect(chatView(page)).toBeHidden();
	await expect(shell(page)).not.toHaveAttribute('data-note-beside', '');
});
