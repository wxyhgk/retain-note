import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { blogHasArticle, openRetainNote, removeArticle, resetFixture, slug } from './retainnote.ts';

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

	// /goal typed alone is in the commands' list: closed, then said.
	await input(page).fill('/goal');
	await input(page).press('Escape');
	await input(page).press('Enter');
	await expect(page.locator('.retainnote-toast')).toContainText('目标：clear the build cache');
	await goalLine(page).getByRole('button', { name: '清除目标' }).click();
	await expect(goalLine(page)).toHaveCount(0);
	await tell(page, '上下文 再来');
	await expect(pane(page).locator('.ai-message').last()).toContainText('收到的是');
	await expect(pane(page).locator('.ai-message').last()).not.toContainText('<goal>');
});

test('整理成笔记: how and under which page asked (the page open first); a new conversation makes the note, then it is offered to be opened', async ({ page }) => {
	removeArticle('organized-note');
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
		await expect(pane(page).locator('.ai-message').last()).toHaveText('新页面是《HF 推导笔记》。');

		// The page made, under the page open; offered, and opened.
		await expect.poll(() => blogHasArticle('organized-note')).toBe(true);
		const made = readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, 'organized-note', 'index.md'), 'utf8');
		expect(made).toContain(`parent: ${slug}`);
		expect(made).toContain('整理了 1 句话');
		const offer = page.locator('.retainnote-toast', { hasText: '整理好了：《HF 推导笔记》' });
		await expect(offer).toBeVisible();
		await offer.locator('.retainnote-toast-action', { hasText: '打开' }).click();
		await expect(page).toHaveURL(/article=organized-note/u);
	} finally {
		removeArticle('organized-note');
	}
});
