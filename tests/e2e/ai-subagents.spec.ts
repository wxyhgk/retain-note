import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// Subagents an AI runs (pi's subagent extension, reported by the RetainNote's pi: pi-agent.mjs subagentsOf), as Claude
// Code, opencode and Cline show theirs: a card in the conversation, not folded in with the steps; a row each, what it
// is doing now, how many tools, tokens, how long; the status line counting those at work; opened, its steps and what
// it said; one that failed says why.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

test.beforeEach(() => resetFixture());

test('subagents at work: a row each, what it is doing, how much, how long; done or failed; opened, its steps and what it said', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('子代理');
	await input(page).press('Enter');

	const card = pane(page).locator('.ai-subagents');
	await expect(card.locator('.ai-subagents-title')).toContainText('2 个子代理并行');
	// On its turn's timeline as the card it is (codeg's hosted row): a moving glyph while at work (the bot once done), the card beside it.
	const hosted = pane(page).locator('.activity-item[data-kind="subagents"]');
	await expect(hosted.locator('.ai-subagents')).toHaveCount(1);
	await expect(hosted.locator('> .activity-marker .ai-glyph')).toHaveCount(1);
	const [scout, planner] = [card.locator('.ai-subagent').nth(0), card.locator('.ai-subagent').nth(1)];
	await expect(scout).toHaveAttribute('data-status', 'running');
	await expect(scout.locator('.ai-subagent-name')).toHaveText('scout');
	await expect(scout.locator('.ai-subagent-task')).toHaveText('找认证代码');
	await expect(scout.locator('.ai-subagent-doing')).toHaveText('grep -rn auth src');
	await expect(scout.locator('.ai-subagent-facts')).toHaveText('1 次工具 · 1.8k tokens');
	await expect(scout.locator('.ai-subagent-time')).toContainText('1 分 0');
	await expect(planner.locator('.ai-subagent-doing')).toHaveText('准备中…');
	await expect(pane(page).locator('.ai-status')).toContainText('2 个子代理在跑');

	// Done: the turn folded to its capsule (its answer left); opened from it: one finished, one failed (why, in red), the
	// time stopped; nothing at work said.
	await expect(pane(page).locator('.ai-message').last()).toHaveText('分头做完了。');
	await expect(pane(page).locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await pane(page).locator('.activity-capsule-label').click();
	await expect(scout).toHaveAttribute('data-status', 'completed');
	await expect(hosted.locator('> .activity-marker .rail-glyph')).toHaveClass(/lucide-bot/u);
	await expect(card.locator('.ai-subagents-count')).toHaveText('1/2 完成 · 1 个失败');
	await expect(scout.locator('.ai-subagent-facts')).toHaveText('1 次工具 · 3.5k tokens · $0.004');
	await expect(scout.locator('.ai-subagent-time')).toHaveText('1 分 12 秒');
	await expect(scout.locator('.ai-subagent-doing')).toHaveCount(0);
	await expect(planner).toHaveAttribute('data-status', 'failed');
	await expect(planner.locator('.ai-subagent-error')).toHaveText('模型拒绝了请求');
	await expect(pane(page).locator('.ai-status')).not.toContainText('子代理');

	// Opened: what it was given, its steps, what it said.
	await scout.locator('.ai-subagent-row').click();
	await expect(scout.locator('.ai-subagent-steps li')).toHaveText(['grep -rn auth src']);
	await expect(scout.locator('.ai-subagent-steps li .ai-tool-icon svg')).toHaveClass(/lucide-square-terminal/u);
	await expect(scout.locator('.ai-subagent-output strong')).toHaveText('src/auth.ts');
	await expect(scout.locator('.ai-subagent-model')).toHaveText('fake/m1');
});

test('a step still going when its turn is over (its end never told) says it was cut off, not turning', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('漏掉');
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('做完了。');
	// Done, folded to its capsule (an answer after its step); opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	const step = pane(page).locator('.activity-timeline > .activity-item[data-tool]');
	await expect(step).toHaveAttribute('data-status', 'cancelled');
	await expect(step.locator('.activity-figure')).toHaveText('已中断');
	await expect(pane(page).locator('.activity-capsule-summary')).toHaveText('1 步 · 1 次中断');
	// Gray, not the red of a failure, and not going on (its words not shining, its icon faded).
	expect(await step.locator('.activity-figure span').evaluate((node) => getComputedStyle(node).color)).not.toMatch(/rgb\(2\d\d, \d{1,2}, \d{1,2}\)/u);
	await expect(step.locator('.activity-shimmer')).toHaveCount(0);
	expect(Number(await step.locator('.rail-glyph').evaluate((node) => getComputedStyle(node).opacity))).toBeLessThan(1);
});

test('done while its panel is out of sight: a dot on its tab and in the window’s title, a message to go to it; gone once it is seen', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('长回答');
	await input(page).press('Enter');
	const tab = page.locator('#side-tab-ai');
	// Away to the files while it writes.
	await page.locator('#side-tab-files').click();
	await expect(tab).toHaveAttribute('data-attention', 'done', { timeout: 20_000 });
	await expect.poll(() => page.title()).toMatch(/^● /u);
	const message = page.getByRole('button', { name: '去看看' });
	await expect(message).toBeVisible();
	await message.click();
	await expect(pane(page)).toBeVisible();
	await expect(tab).not.toHaveAttribute('data-attention');
	await expect.poll(() => page.title()).not.toMatch(/^● /u);
});

test('done with the RetainNote behind another app’s window: in RetainNote.app, said in the Mac’s Notification Center too; not while it is in front', async ({ page }) => {
	// As in RetainNote.app (its page has __TAURI_INTERNALS__); what it asks of the app (a frame going to retainnote-action://notify) noted.
	// The least of Tauri's own (`invoke`, `transformCallback`, as Tauri 2 puts on every page): no command here is the app's,
	// so each is refused as Tauri refuses one it does not know (the sidebar browser then not offered).
	await page.addInitScript(() => {
		const kept = window as unknown as { __TAURI_INTERNALS__: object; notices: string[] };
		let callbacks = 0;
		kept.__TAURI_INTERNALS__ = {
			invoke: (command: string) => Promise.reject(`Command ${command} not found`),
			transformCallback: () => ++callbacks,
		};
		kept.notices = [];
		new MutationObserver((changes) => {
			for (const change of changes) for (const node of change.addedNodes) if (node instanceof HTMLIFrameElement && 'notice' in node.dataset) kept.notices.push(node.src);
		}).observe(document, { childList: true, subtree: true });
	});
	const notices = () => page.evaluate(() => (window as unknown as { notices: string[] }).notices.map((src) => Object.fromEntries(new URL(src).searchParams)));
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('长回答');
	await input(page).press('Enter');
	// In front, only away to the files: the dot and the message, no notification.
	await page.locator('#side-tab-files').click();
	await expect(page.locator('#side-tab-ai')).toHaveAttribute('data-attention', 'done', { timeout: 20_000 });
	const told = Date.now();
	expect(await notices()).toEqual([]);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	// Behind another app's window. A conversation is said to be done once in ten seconds (wiring/ai-chat.ts `tell`): past them.
	await page.waitForTimeout(Math.max(0, told + 10_000 - Date.now()));
	await input(page).fill('长回答，再来一遍');
	await input(page).press('Enter');
	await page.evaluate(() => {
		document.hasFocus = () => false;
	});
	await expect.poll(notices, { timeout: 20_000 }).toEqual([{ title: 'AI 做完了', body: expect.any(String) }]);
	expect((await notices())[0].body).not.toBe('');
});

test('at work a while, its capsule says for how long (the clock at the end empty once it is there); the status under it stays quiet', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('慢慢来');
	await input(page).press('Enter');
	const status = pane(page).locator('.ai-status');
	const clock = pane(page).locator('.ai-running-clock');
	const time = pane(page).locator('.activity-reply.is-live .activity-capsule-time');
	await expect(time).toHaveText(/^ · \d 秒$/u);
	await expect(time).toHaveText(/^ · 1\d 秒$/u, { timeout: 15_000 });
	await expect(clock).toHaveText('');
	await expect(status).toHaveText('');
	await pane(page).locator('.ai-send').click();
	await expect(clock).toHaveText('');
	await expect(status).toHaveText('');
});
