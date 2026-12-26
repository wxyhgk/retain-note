import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// The files a conversation names, looked at in the AI panel (src/retainnote/ai/panel/FileView.tsx): a step's file
// (the lines read marked), a file changed (its diff, and the whole file), a path in what a command printed or the AI
// said, a folder, a picture, a file outside the notes (said so); one the panel cannot show (a PowerPoint: open it with
// its app, show it in Finder); paths said from where the AI works; what may not be read refused
// (server/ai/chat-file-view.mjs). The stand-in AI's 「看文件」: tests/e2e/fake-agents/fake-acp.mjs.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const view = (page: Page) => page.locator('.ai-file-view');

async function lookAtFiles(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('看文件');
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText('子 AI 的输出');
}

/** The turn's steps shown (its capsule opened if folded), the reads' group opened. */
async function openSteps(page: Page): Promise<void> {
	const capsule = pane(page).locator('.activity-capsule-label').last();
	if ((await capsule.count()) && (await capsule.getAttribute('aria-expanded')) === 'false') await capsule.click();
	const group = pane(page).locator('[data-kind="explore"] > .activity-row-toggle').last();
	if ((await group.getAttribute('aria-expanded')) === 'false') await group.click();
}

test.beforeEach(() => {
	resetFixture();
	// The note an earlier test's 「看文件」 changed, taken away: this turn makes it anew (改了 N 个文件 lists it). (The others
	// it writes where it works: a folder of each conversation's own.)
	rmSync(join(process.env.RETAINNOTE_BLOG_DIR as string, 'view-edit.md'), { force: true });
});

test('a file read, clicked: looked at over the conversation, the lines read marked and in sight; Esc back to the conversation', async ({ page }) => {
	await lookAtFiles(page);
	await openSteps(page);
	// Said from where the AI works, not whole; the lines it read beside it.
	const read = pane(page).locator('[data-kind="read"]', { has: page.locator('.activity-target', { hasText: 'view-demo.ts' }) });
	await expect(read.locator('.activity-target')).toHaveText('view-demo.ts');
	await expect(read.locator('.activity-words')).toHaveText('L10–40');
	await read.locator('.activity-path.is-file').click();
	await expect(view(page)).toBeVisible();
	// Over the conversation in the column; the row it was clicked in not opened by it.
	await expect(view(page)).toHaveClass(/is-over/u);
	await expect(read).not.toHaveAttribute('data-open', /.*/u);
	await expect(view(page).locator('.ai-file-name')).toHaveText('view-demo.ts');
	await expect(view(page).locator('.ai-file-lines')).toHaveText('L10–40');
	await expect(view(page).locator('.ai-file-line.is-marked')).toHaveCount(31);
	await expect(view(page).locator('.ai-file-line.is-marked').first()).toHaveAttribute('data-line', '10');
	await expect(view(page).locator('.ai-file-line.is-marked').first()).toBeInViewport();
	// In its language's colours.
	await expect(view(page).locator('.ai-file-code [class^="tok-"]').first()).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(view(page)).toHaveCount(0);
	await expect(pane(page).locator('.ai-message').last()).toBeVisible();
});

test('a file changed: its change, then the whole file; from 改了 N 个文件 too (its texts before and after the turn)', async ({ page }) => {
	await lookAtFiles(page);
	await openSteps(page);
	await pane(page).locator('[data-kind="edit"] .activity-path.is-file', { hasText: 'view-edit.md' }).click();
	await expect(view(page).getByRole('tab', { name: '改动' })).toHaveAttribute('aria-selected', 'true');
	await expect(view(page).locator('.ai-diff-line.is-added')).toHaveText([/新的一行/u, /加了一行/u]);
	await expect(view(page).locator('.ai-diff-line.is-removed')).toHaveText([/旧的一行/u]);
	await view(page).getByRole('tab', { name: '完整文件' }).click();
	await expect(view(page).locator('.ai-file-line')).toHaveText(['1# 标题', '2', '3新的一行', '4加了一行', '5结尾']);
	await view(page).getByRole('button', { name: '关上' }).click();
	await expect(view(page)).toHaveCount(0);

	const changes = pane(page).locator('.ai-changes').last();
	await changes.locator('.ai-changes-head').click();
	await changes.getByRole('button', { name: '查看 view-edit.md' }).click();
	// Made in this turn: all of it put in.
	await expect(view(page).locator('.ai-diff-line.is-added')).toHaveCount(5);
	await expect(view(page).locator('.ai-diff-line.is-added').nth(3)).toContainText('加了一行');
});

test('paths in what a command printed and in what the AI said; a folder and a file in it (← back); a picture; one outside the notes said so', async ({ page }) => {
	await lookAtFiles(page);
	await openSteps(page);
	// A command's output: `view-demo.ts:12:14`, at its line.
	await pane(page).locator('[data-kind="execute"] .activity-row-toggle').last().click();
	await pane(page).locator('.activity-file-ref', { hasText: 'view-demo.ts:12:14' }).click();
	await expect(view(page).locator('.ai-file-lines')).toHaveText('L12');
	await expect(view(page).locator('.ai-file-line.is-marked')).toHaveAttribute('data-line', '12');
	await page.keyboard.press('Escape');

	const answer = pane(page).locator('.ai-message').last();
	// Code that is a path, with its line.
	await answer.locator('code.ai-file-ref', { hasText: 'view-demo.ts:12' }).click();
	await expect(view(page).locator('.ai-file-line.is-marked')).toHaveAttribute('data-line', '12');
	await page.keyboard.press('Escape');
	// A link to a file.
	await answer.getByRole('link', { name: '编辑后的文件' }).click();
	await expect(view(page).locator('.ai-file-name')).toHaveText('view-edit.md');
	await expect(view(page).getByRole('tab', { name: '渲染' })).toBeVisible();
	await view(page).getByRole('tab', { name: '渲染' }).click();
	await expect(view(page).locator('.ai-file-drawn h1')).toHaveText('标题');
	await page.keyboard.press('Escape');
	// A folder (a 子 AI's output): its files; one opened over it, ← back to it.
	await answer.locator('code.ai-file-ref', { hasText: 'view-out/' }).click();
	await expect(view(page).locator('.ai-file-entry-name')).toHaveText(['data.csv', 'report.md']);
	await view(page).locator('.ai-file-entry', { hasText: 'report.md' }).click();
	await expect(view(page).locator('.ai-file-code')).toContainText('子 AI 的报告');
	await view(page).getByRole('button', { name: '返回' }).click();
	await expect(view(page).locator('.ai-file-entry-name')).toHaveText(['data.csv', 'report.md']);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(view(page)).toHaveCount(0);

	// Outside the notes (named in the conversation): shown, and said to be outside.
	await answer.locator('code.ai-file-ref', { hasText: 'preferences.md' }).click();
	await expect(view(page).locator('.ai-file-outside')).toHaveText('笔记文件夹外');
	await expect(view(page).locator('.ai-file-code')).toContainText('回复用中文');
	await expect(view(page).locator('.ai-file-path')).toHaveAttribute('title', /\/deep\/nested\/folder\/preferences\.md$/u);
	await page.keyboard.press('Escape');

	// A PowerPoint outside the notes: what it is, open it with its app (the test server opens nothing), show it in Finder.
	await answer.locator('code.ai-file-ref', { hasText: '组会_瑞士风格.pptx' }).click();
	await expect(view(page).locator('.ai-file-outside')).toHaveText('笔记文件夹外');
	const card = view(page).locator('.ai-file-unshown');
	await expect(card.locator('.ai-file-unshown-name')).toHaveText('组会_瑞士风格.pptx');
	await expect(card.locator('.ai-file-unshown-facts')).toContainText('12 B');
	await expect(card.locator('.ai-file-unshown-facts')).toContainText('修改于');
	const opened = page.waitForResponse((response) => response.url().endsWith('/file/open') && response.request().method() === 'POST');
	await card.getByRole('button', { name: '用默认应用打开' }).click();
	expect((await opened).status()).toBe(200);
	expect(((await (await opened).json()) as { path: string }).path).toMatch(/\/组会_瑞士风格\.pptx$/u);
	const revealed = page.waitForResponse((response) => response.url().endsWith('/file/reveal'));
	await card.getByRole('button', { name: /在 (?:Finder|文件管理器) 中显示/u }).click();
	expect((await revealed).status()).toBe(200);
	await expect(card).toBeVisible();
	await page.keyboard.press('Escape');

	// A picture it read.
	await pane(page).locator('[data-kind="read"] .activity-path.is-file', { hasText: 'plot.png' }).click();
	const picture = view(page).locator('.ai-file-picture img');
	await expect(picture).toBeVisible();
	await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test('AI 问答: the file beside the conversation; outside the notes, any file opens on this machine (named or not), none from another device; keys never', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await lookAtFiles(page);
	await workspaceMenu(page, 'sidebar-chats');
	const whole = page.locator('#side-ai.is-full');
	await expect(whole).toBeVisible();
	await whole.locator('.ai-message').last().locator('code.ai-file-ref', { hasText: 'view-demo.ts:12' }).click();
	await expect(view(page)).toHaveClass(/is-side/u);
	// The conversation beside it, not under it.
	const box = (await view(page).boundingBox())!;
	const said = (await whole.locator('.ai-message').last().boundingBox())!;
	expect(said.x + said.width).toBeLessThanOrEqual(box.x + 1);

	const id = new URL(page.url()).searchParams.get('chat')!;
	// Through 其他设备访问 the request comes with `x-retainnote-remote` (remote-access.mjs adds it).
	const status = (path: string, remote = false) => page.evaluate(async ([conversation, asked, elsewhere]) => (await fetch(`/api/retainnote/conversations/${conversation}/file?path=${encodeURIComponent(asked as string)}`, { headers: elsewhere ? { 'x-retainnote-remote': '1' } : {} })).status, [id, path, remote] as const);
	const preferences = await whole.locator('.ai-message').last().locator('code.ai-file-ref', { hasText: 'preferences.md' }).getAttribute('data-file-path');
	const unsaid = preferences!.replace(/preferences\.md$/u, 'unsaid.md');
	expect(await status('view-demo.ts')).toBe(200);
	// Outside the notes, named in the conversation or not, by `..` too: the author's own computer.
	expect(await status(unsaid)).toBe(200);
	expect(await status('../../../../../../../../etc/hosts')).toBe(200);
	expect(await status('/etc/hosts')).toBe(200);
	expect(await status('/etc')).toBe(200);
	// From another device: only the notes'.
	expect(await status('view-demo.ts', true)).toBe(200);
	expect(await status(unsaid, true)).toBe(403);
	expect(await status('/etc/hosts', true)).toBe(403);
	const opens = (remote: boolean) => page.evaluate(async ([conversation, asked, elsewhere]) => (await fetch(`/api/retainnote/conversations/${conversation}/file/open`, { method: 'POST', headers: { 'content-type': 'application/json', ...(elsewhere ? { 'x-retainnote-remote': '1' } : {}) }, body: JSON.stringify({ path: asked }) })).status, [id, unsaid, remote] as const);
	expect(await opens(false)).toBe(200);
	expect(await opens(true)).toBe(403);
	// Keys: never, wherever.
	expect(await status('~/.ssh/id_ed25519')).toBe(403);
	expect(await status('.env')).toBe(403);
	expect(await status('nothing-here.md')).toBe(404);
});
