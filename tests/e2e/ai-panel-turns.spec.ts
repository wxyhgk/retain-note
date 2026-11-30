import { expect, test, type Page } from '@playwright/test';

import { richConversation } from './long-chat.ts';
import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * The AI panel's turns (after DeepSeek Harness and opencode, both MIT; THIRD_PARTY_NOTICES.md): while one goes on, how
 * long so far at the end; finished, a row over its work saying how it went and how long it took, folding all of it
 * (the last turn open till something more is said); under its answer, who answered, how long, what it used (the cache
 * hit, each kind of token, the cost); a line where the model changed; all kept after a reload.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const picker = (page: Page) => page.locator('.ai-picker');
const pick = (page: Page, name: string) => picker(page).locator('.ai-pick', { has: page.locator('.ai-pick-name', { hasText: new RegExp(`^${name}$`, 'u') }) }).first();

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('a turn: its clock while it goes; finished, its row (✓ 已完成 · how long · how many steps), folded to its answer till opened; its answer’s details and what it used; kept after a reload', async ({ page }) => {
	await openAi(page);
	await tell(page, '干点活 久一点');
	// Going on: how long so far, at the end, ticking; its steps shown as they come.
	const clock = pane(page).locator('.ai-running-clock');
	await expect(clock).toContainText(/正在做 · [12]秒/u);
	await expect(pane(page).locator('.ai-steps.is-going')).toBeVisible();
	await expect(clock).toContainText(/正在做 · [23]秒/u);
	const answer = pane(page).locator('.ai-answer', { hasText: '读完了' });
	await expect(answer).toBeVisible();
	// Over: the clock gone (its place kept, empty).
	await expect(clock).toHaveText('');
	const head = pane(page).locator('.ai-turn-head');
	await expect(head).toHaveText(/^已完成 · 3秒 · 2 步$/u);
	await expect(head).toHaveAttribute('data-ended', 'done');
	// Done: folded to its answer at once (Open Vetta's AgentMessageFold), opened from its row.
	await expect(head).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page).locator('.ai-steps')).toHaveCount(0);
	await head.click();
	await expect(head).toHaveAttribute('aria-expanded', 'true');
	await expect(pane(page).locator('.ai-steps')).toHaveCount(1);
	// The two reads one after another, as one: 读了 2 个文件, their names beside it.
	const reads = pane(page).locator('.ai-steps .ai-step-group[data-kind="read"]');
	await expect(reads.locator('> .ai-tool-row .ai-tool-title')).toHaveText('读了 2 个文件');
	await expect(reads.locator('> .ai-tool-row .ai-tool-sub')).toHaveText('a.md、b.md');
	// Under its answer: who answered, how long (with steps: no rate), what it used.
	await expect(answer.locator('.ai-answer-meta')).toHaveText('Claude · Small · 3秒');
	const pill = answer.locator('.ai-usage-pill');
	await expect(pill).toHaveText('消耗 12.4K');
	await pill.click();
	const panel = page.locator('.ai-usage-panel');
	await expect(panel).toContainText('12,420');
	await expect(panel.locator('dt', { hasText: '模型' }).locator('+ dd')).toHaveText('Small（claude-small-20261101）');
	await expect(panel.locator('dt', { hasText: '缓存命中' }).locator('+ dd')).toHaveText('93.3%');
	await expect(panel.locator('dt', { hasText: '输入（没命中缓存）' }).locator('+ dd')).toHaveText('800');
	await expect(panel.locator('dt', { hasText: '从缓存读' }).locator('+ dd')).toHaveText('11,200');
	await expect(panel.locator('dt', { hasText: '输出' }).locator('+ dd')).toHaveText('420');
	await expect(panel.locator('dt', { hasText: '花费' }).locator('+ dd')).toHaveText('$0.012');
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);

	// Something more said: the turn before kept as the author left it (open), its answer there; folded by its row.
	await tell(page, '用量');
	await expect(pane(page).locator('.ai-answer', { hasText: '用了不少' })).toBeVisible();
	await expect(head).toHaveAttribute('aria-expanded', 'true');
	await expect(answer).toBeVisible();
	// A turn that only answered: no row over it; how fast it wrote said.
	await expect(pane(page).locator('.ai-turn-head')).toHaveCount(1);
	await expect(pane(page).locator('.ai-answer', { hasText: '用了不少' }).locator('.ai-answer-meta')).toHaveText(/^Claude · Small · \d+秒 · \d+(\.\d)? tok\/s$/u);
	await head.click();
	await expect(head).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page).locator('.ai-steps')).toHaveCount(0);
	await expect(answer).toBeVisible();

	// Another model: a line saying so, before what was said with it.
	await modelButton(page).click();
	await pick(page, 'Large').click();
	await expect(picker(page)).toHaveCount(0);
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-switched')).toHaveText('换成了 Claude · Large');
	await expect(pane(page).locator('.ai-row:has(.ai-switched) + .ai-row')).toContainText('你好');

	// Kept: after a reload, as it was (done: folded).
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-turn-head')).toHaveText(/^已完成 · 3秒 · 2 步$/u);
	await expect(pane(page).locator('.ai-turn-head')).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page).locator('.ai-switched')).toHaveText('换成了 Claude · Large');
	await expect(pane(page).locator('.ai-answer', { hasText: '读完了' }).locator('.ai-usage-pill')).toHaveText('消耗 12.4K');
});

test('a turn stopped: its row says so (gray), open, its work and the step cut off shown; folded by its row as any', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	const send = pane(page).locator('.ai-send');
	await expect(pane(page).locator('.ai-steps.is-going')).toBeVisible();
	await send.click();
	await expect(pane(page).locator('.ai-stop')).toContainText('已停止');
	const head = pane(page).locator('.ai-turn-head');
	// (The fake AI says its command failed as it is stopped.)
	await expect(head).toHaveText(/^已停止 · \d+秒 · 1 步1 步失败$/u);
	await expect(head).toHaveAttribute('data-ended', 'stopped');
	await expect(head).toHaveAttribute('aria-expanded', 'true');
	const step = pane(page).locator('.ai-steps .ai-tool');
	await expect(step).toHaveCount(1);
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-answer').last()).toBeVisible();
	// Not folded with something said after it either; folded from its row.
	await expect(step).toHaveCount(1);
	await head.click();
	await expect(step).toHaveCount(0);
	await expect(pane(page).locator('.ai-stop')).toContainText('已停止');
});

test('a long conversation of turns (their rows, formulas, tables) opened: at its very end at once, and so again after another', async ({ page }) => {
	richConversation('chat-20261118-090000', '一轮轮甲', 200);
	richConversation('chat-20261118-100000', '一轮轮乙', 200);
	await openAi(page);
	const transcript = pane(page).locator('.ai-transcript');
	const left = () => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
	for (const name of ['一轮轮甲', '一轮轮乙', '一轮轮甲']) {
		await pane(page).getByRole('button', { name: '对话记录' }).click();
		await page.getByRole('menuitem', { name: new RegExp(name, 'u') }).first().click();
		await expect(pane(page).locator('.ai-title')).toContainText(name);
		await expect(pane(page).locator('.ai-message').last()).toContainText('第 199 个回答');
		// At its end (not short of it with ↓ showing), and kept there: nothing scrolled it.
		await expect.poll(left).toBeLessThan(5);
		await page.waitForTimeout(500);
		expect(await left()).toBeLessThan(5);
		await expect(pane(page).locator('.ai-latest')).toHaveCount(0);
	}
});

test('a long answer coming in a new conversation is followed to its end as it grows, the input typed in meanwhile', async ({ page }) => {
	// A window where its first words make the list longer than it by more than “at the end” at once (WebKit: not followed).
	await page.setViewportSize({ width: 1440, height: 900 });
	await openAi(page);
	await tell(page, '压测');
	const transcript = pane(page).locator('.ai-transcript');
	const left = () => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
	// Typed in while it comes (focus in the input, not the conversation): still followed.
	await input(page).click();
	await page.keyboard.type('还没写完的话', { delay: 30 });
	// While it comes: never far from its end (its words come below, in sight).
	for (let look = 0; look < 6; look += 1) {
		await page.waitForTimeout(700);
		expect(await left()).toBeLessThan(400);
	}
	await expect(pane(page).locator('.ai-message', { hasText: '第 6 部分' })).toHaveCount(1, { timeout: 30_000 });
	await expect(pane(page).locator('.ai-answer-meta')).toHaveCount(1, { timeout: 30_000 });
	await expect.poll(left).toBeLessThan(5);
	await expect(pane(page).locator('.ai-latest')).toHaveCount(0);
});
