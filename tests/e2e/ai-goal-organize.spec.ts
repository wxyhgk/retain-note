import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { blogHasArticle, editor, openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

// The AI panel's /goal (a goal kept with the conversation, told the AI each turn) and 整理成笔记 (the conversation made a
// note by the AI, in a new conversation), with the stand-in agent (tests/e2e/fake-agents/fake-acp.mjs).

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const goalLine = (page: Page) => pane(page).locator('.ai-goal');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('写入笔记: preview, verified append, undo and retry-safe create under a page', async ({ page }) => {
	const source = (id: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, id, 'index.md'), 'utf8');
	let made = '';
	try {
		await openAi(page);
		await tell(page, '你好');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
		const write = pane(page).getByRole('button', { name: '写入笔记', exact: true }).last();
		const dialog = page.locator('#ai-write-note');
		const before = source(slug);
		await write.click();
		await expect(dialog.locator('[data-note-preview]')).toContainText('你好。');
		await expect(dialog.locator('[data-note-preview]')).toContainText('来自对话');
		await dialog.getByRole('combobox', { name: '写入位置' }).selectOption(slug);
		await expect(dialog.getByRole('button', { name: '确认追加' })).toBeEnabled();
		expect(source(slug)).toBe(before);
		await dialog.getByRole('button', { name: '确认追加' }).click();
		await expect(dialog.locator('[data-note-slug]')).toHaveAttribute('data-note-slug', slug);
		expect(source(slug)).toContain('你好。');
		expect(source(slug)).toMatch(/来自对话.*\]\(\/retainnote\?chat=.+&item=.+\)/u);
		await dialog.getByRole('button', { name: '撤销追加' }).click();
		await expect(dialog).toHaveCount(0);
		expect(source(slug)).toBe(before);

		await write.click();
		await dialog.getByRole('textbox', { name: '笔记标题' }).fill('问答写入测试');
		await dialog.getByRole('combobox', { name: '上级页面' }).selectOption(slug);
		await dialog.getByRole('button', { name: '确认新建' }).click();
		await expect(dialog.locator('[data-note-slug]')).toBeVisible();
		made = (await dialog.locator('[data-note-slug]').getAttribute('data-note-slug'))!;
		expect(made).toMatch(/^answer-[a-z0-9-]+$/u);
		const created = source(made);
		expect(created).toContain('问答写入测试');
		expect(created).toContain('你好。');
		expect(created).toContain(`parent: ${slug}`);
		await dialog.getByRole('button', { name: '关闭', exact: true }).last().click();
		await write.click();
		await dialog.getByRole('button', { name: '确认新建' }).click();
		await expect(dialog).toContainText('没有重复添加');
		expect(source(made)).toBe(created);
		await dialog.getByRole('button', { name: '打开笔记' }).click();
		await expect.poll(() => new URL(page.url()).searchParams.get('article')).toBe(made);
		const origin = editor(page).locator('a[href^="/retainnote?chat="]');
		await expect(origin).toBeVisible();
		const url = new URL((await origin.getAttribute('href'))!, page.url());
		await origin.click();
		await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(url.searchParams.get('chat'));
		await expect(pane(page).locator('.ai-answer[data-item="' + url.searchParams.get('item') + '"]')).toBeVisible();
		await page.goto(url.href);
		await expect(pane(page).locator('.ai-answer[data-item="' + url.searchParams.get('item') + '"]')).toBeVisible();
	} finally {
		if (/^answer-[a-z0-9-]+$/u.test(made)) removeArticle(made);
	}
});

test('写入笔记: appending elsewhere requires a new preview after an external edit and undo respects later edits', async ({ page }) => {
	const target = 'answer-note-other';
	const original = '---\ntitle: 目标页\n---\n\n原文不会丢失。\n';
	const updated = original + '\n有人改了目标页。\n';
	const read = () => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, target, 'index.md'), 'utf8');
	try {
		writeArticle(target, original);
		await openAi(page);
		await tell(page, '你好');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
		await pane(page).getByRole('button', { name: '写入笔记', exact: true }).last().click();
		const dialog = page.locator('#ai-write-note');
		await dialog.getByRole('combobox', { name: '写入位置' }).selectOption(target);
		await expect(dialog.locator('[data-note-preview]')).toContainText('原文不会丢失');
		writeArticle(target, updated);
		await dialog.getByRole('button', { name: '确认追加' }).click();
		await expect(dialog).toContainText('预览后页面已变化');
		expect(read()).toBe(updated);
		await dialog.getByRole('button', { name: '刷新预览' }).click();
		await expect(dialog.locator('[data-note-preview]')).toContainText('有人改了目标页');
		await dialog.getByRole('button', { name: '确认追加' }).click();
		await expect(dialog.locator('[data-note-slug]')).toHaveAttribute('data-note-slug', target);
		expect(read()).toContain(updated + '\n你好。');
		const later = read() + '\n后来又补充了几句话。\n';
		writeArticle(target, later);
		await dialog.getByRole('button', { name: '撤销追加' }).click();
		await expect(dialog).toContainText('页面已有新改动');
		expect(read()).toBe(later);
	} finally {
		removeArticle(target);
	}
});

test('/goal: shown over the input, not said; told the AI with what is said next; paused from its line, told so', async ({ page }) => {
	await openAi(page);
	// Offered among the commands.
	await input(page).fill('/go');
	await expect(pane(page).locator('.ai-command', { hasText: '/goal' })).toBeVisible();
	await tell(page, '/goal 把 HF 推导写完整');
	await expect(goalLine(page)).toContainText('目标：把 HF 推导写完整');
	// Not said to the AI: nothing in the conversation.
	await expect(pane(page).locator('.ai-user')).toHaveCount(0);

	// What the AI is told next carries it (the stand-in says back what it was told); what the author said, as said.
	await tell(page, '上下文');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer).toContainText('这段对话的目标（作者用 /goal 定的，以这里为准）：进行中');
	await expect(answer).toContainText('<goal>');
	await expect(answer).toContainText('把 HF 推导写完整');
	// Its answer whole (what is said while it works is taken in between).
	await expect(answer).toContainText('</retainnote-context>');
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['上下文']);

	// Paused from its line: told so next.
	await goalLine(page).getByRole('button', { name: '暂停' }).click();
	await expect(goalLine(page)).toHaveClass(/is-paused/u);
	await expect(goalLine(page)).toContainText('目标（已暂停）：把 HF 推导写完整');
	await tell(page, '上下文 再来');
	await expect(pane(page).locator('.ai-message').last()).toContainText('不要接着做它');
});

test('/goal: a goal beginning with clear is a goal; kept when the RetainNote is opened again; /goal alone says it; cleared by its ×', async ({ page }) => {
	await openAi(page);
	await tell(page, '/goal clear the build cache');
	await expect(goalLine(page)).toContainText('目标：clear the build cache');
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');

	// Kept with the conversation: there when the RetainNote is opened again.
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['你好']);
	await expect(goalLine(page)).toContainText('目标：clear the build cache');

	// An exact /goal should show its status with one Enter even when the command picker is open.
	await tell(page, '/goal');
	await expect(page.locator('.retainnote-toast')).toContainText('目标：clear the build cache');
	await goalLine(page).getByRole('button', { name: '清除目标' }).click();
	await expect(goalLine(page)).toHaveCount(0);
	await tell(page, '上下文 再来');
	await expect(pane(page).locator('.ai-message').last()).toContainText('收到的是');
	await expect(pane(page).locator('.ai-message').last()).not.toContainText('<goal>');
});

test('整理成笔记: how and under which page asked (the page open first); a new conversation makes the note, then it is offered to be opened', async ({ page }) => {
	let organized = '';
	try {
		await openAi(page);
		// Not offered (under ···) before anything is said.
		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await expect(page.getByRole('menuitem', { name: '设置 › AI' })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: '整理成笔记' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await page.locator('#page-menu').click();
		await page.getByRole('menuitem', { name: '问这篇', exact: true }).click();
		await tell(page, '你好');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
		const first = await page.evaluate(() => localStorage.getItem('retainnote.ai.conversation'));

		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await page.getByRole('menuitem', { name: '整理成笔记' }).click();
		const dialog = page.locator('#organize-dialog');
		await expect(dialog).toBeVisible();
		// The explicitly attached page is the default destination.
		await expect(dialog.locator('#organize-parent')).toHaveValue(slug);
		await dialog.getByRole('radio', { name: /^问答/u }).click();
		await dialog.locator('#organize-start').click();
		await expect(dialog).toHaveCount(0);

		// A new conversation, shown: what it was asked, the conversation pasted with it.
		await expect.poll(() => page.evaluate(() => localStorage.getItem('retainnote.ai.conversation'))).not.toBe(first);
		await expect(pane(page).locator('.ai-user .ai-bubble')).toContainText('整理成一篇笔记，问答式');
		organized = /新页面的 slug 必须是 (chat-[a-z0-9-]+)/u.exec(await pane(page).locator('.ai-user .ai-bubble').innerText())?.[1] ?? '';
		expect(organized).toMatch(/^chat-[a-z0-9-]+$/u);
		await expect(pane(page).locator('.ai-message').last()).toHaveText('新页面是《HF 推导笔记》。');

		// The page made, under the page open; offered, and opened.
		await expect.poll(() => blogHasArticle(organized)).toBe(true);
		const made = readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, organized, 'index.md'), 'utf8');
		expect(made).toContain(`parent: ${slug}`);
		expect(made).toContain('整理了 1 句话');
		const offer = page.locator('.retainnote-toast', { hasText: '整理好了：《HF 推导笔记》' });
		await expect(offer).toBeVisible();
		await offer.locator('.retainnote-toast-action', { hasText: '打开' }).click();
		await expect.poll(() => new URL(page.url()).searchParams.get('article')).toBe(organized);
	} finally {
		if (organized) removeArticle(organized);
	}
});
