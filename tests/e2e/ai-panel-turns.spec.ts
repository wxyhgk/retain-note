import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { richConversation } from './long-chat.ts';
import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

/**
 * The AI panel's turns (after DeepSeek Harness and opencode, both MIT; THIRD_PARTY_NOTICES.md): while one goes on, how
 * long so far at the end; finished, a row over its work saying how it went and how long it took, folding all of it
 * (folded as the turn ends, only its answer shown; opened from the row); under its answer, who answered, how long, what it used (the cache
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

test('a turn: its clock while it goes; done, its capsule (执行过程 · how many steps · how long, codeg’s) over its steps, folded as it ends (its answer left), opened from the capsule; its answer’s details and what it used; kept after a reload', async ({ page }) => {
	await openAi(page);
	await tell(page, '干点活 久一点');
	// Going on: 进行中 on its capsule and how long so far beside it, ticking (not a second clock at the conversation's end,
	// that line only before anything of the turn is shown); its steps shown as they come.
	const clock = pane(page).locator('.ai-running-clock');
	const reply = pane(page).locator('.activity-reply').first();
	await expect(reply).toHaveClass(/is-live/u);
	await expect(reply.locator('.activity-capsule-label')).toHaveText('进行中');
	await expect(reply.locator('.activity-capsule-time')).toHaveText(/^ · [12] 秒$/u);
	await expect(reply.locator('.activity-capsule-time')).toHaveText(/^ · [23] 秒$/u);
	await expect(clock).toHaveText('');
	const answer = pane(page).locator('.ai-answer', { hasText: '读完了' });
	await expect(answer).toBeVisible();
	// Over: the clock gone (its place kept, empty); the turn folded to its capsule at once, its answer left (the author's
	// call: not left open till something more is said, as codeg's is); opened from the capsule.
	await expect(clock).toHaveText('');
	const label = reply.locator('.activity-capsule-label');
	await expect(label).toHaveText('执行过程');
	await expect(reply.locator('.activity-capsule-summary')).toHaveText('2 步');
	// The fake waits 3.2 s, but streaming and scheduling can take this turn into another second.
	const id = await page.evaluate(() => localStorage.getItem('retainnote.ai.conversation'));
	const record = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id ?? '', 'ai', 'conversation.json');
	const savedSeconds = () => {
		if (!existsSync(record)) return 0;
		const { items } = JSON.parse(readFileSync(record, 'utf8')) as { items: Array<{ kind: string; turn?: { startedAt: number; endedAt?: number } }> };
		const turn = items.find((item) => item.kind === 'user')?.turn;
		return turn?.endedAt ? Math.floor((turn.endedAt - turn.startedAt) / 1000) : 0;
	};
	await expect.poll(savedSeconds).toBeGreaterThanOrEqual(3);
	const seconds = savedSeconds();
	await expect(reply.locator('.activity-capsule-time')).toHaveText(` · ${seconds} 秒`);
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(answer).toBeVisible();
	await label.click();
	await expect(label).toHaveAttribute('aria-expanded', 'true');
	// The two reads one after another, one row: 查看 2 个文件.
	const reads = reply.locator('.activity-item[data-kind="explore"]');
	await expect(reads.locator('> .activity-head .activity-label')).toHaveText('查看2 个文件');
	// Under its answer: who answered, how long (with steps: no rate), what it used.
	await expect(answer.locator('.ai-answer-meta')).toHaveText(`Claude · Small · ${seconds}秒`);
	const pill = answer.locator('.ai-usage-pill');
	await expect(pill).toHaveText('12.4K');
	await expect(pill).toHaveAttribute('aria-label', '消耗 12.4K');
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

	// Something more said: the turn before, opened, folded again to its capsule and its answer (codeg's rounds); opened
	// by its capsule.
	await tell(page, '用量');
	await expect(pane(page).locator('.ai-answer', { hasText: '用了不少' })).toBeVisible();
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(answer).toBeVisible();
	// A turn that only answered: no capsule; how fast it wrote said.
	await expect(pane(page).locator('.activity-capsule')).toHaveCount(1);
	await expect(pane(page).locator('.ai-answer', { hasText: '用了不少' }).locator('.ai-answer-meta')).toHaveText(/^Claude · Small · \d+秒 · \d+(\.\d)? tok\/s$/u);
	// The whole capsule opens it (not only its words).
	await reply.locator('.activity-capsule-summary').click();
	await expect(label).toHaveAttribute('aria-expanded', 'true');
	await expect(reply.locator('.activity-timeline')).toHaveCount(1);
	await label.click();
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(answer).toBeVisible();

	// Another model: a line saying so, before what was said with it.
	await modelButton(page).click();
	await pick(page, 'Large').click();
	await expect(picker(page)).toHaveCount(0);
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-switched')).toHaveText('换成了 Claude · Large');
	await expect(pane(page).locator('.ai-row:has(.ai-switched) + .ai-row')).toContainText('你好');

	// Kept: after a reload, as it was (not the latest: folded).
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.activity-capsule-summary')).toHaveText('2 步');
	await expect(pane(page).locator('.activity-capsule-time')).toHaveText(` · ${seconds} 秒`);
	await expect(pane(page).locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page).locator('.ai-switched')).toHaveText('换成了 Claude · Large');
	await expect(pane(page).locator('.ai-answer', { hasText: '读完了' }).locator('.ai-usage-pill')).toHaveText('12.4K');
});

test('a turn stopped on a step: folded as it stops (the author’s call: not left open, as codeg leaves it), 已停止 still shown; its capsule opens it, the step cut off there', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	const send = pane(page).locator('.ai-send');
	await expect(pane(page).locator('.activity-reply.is-live')).toBeVisible();
	await send.click();
	await expect(pane(page).locator('.ai-stop')).toContainText('已停止');
	const reply = pane(page).locator('.activity-reply');
	// (The fake AI says its command failed as it is stopped.)
	await expect(reply.locator('.activity-capsule-summary')).toHaveText('1 步 · 1 次失败');
	const capsule = reply.locator('button.activity-capsule-label');
	await expect(capsule).toHaveAttribute('aria-expanded', 'false');
	const step = reply.locator('.activity-timeline > .activity-item[data-tool]');
	await expect(step).toHaveCount(0);
	await capsule.click();
	await expect(capsule).toHaveAttribute('aria-expanded', 'true');
	await expect(step).toHaveCount(1);
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-answer').last()).toBeVisible();
	// Something said after it: folded again, 已停止 still there.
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
		const answer = pane(page).locator('.ai-message').last();
		await expect(answer).toContainText('第 199 个回答');
		// Its last answer whole as it is first drawn, though the conversation changed seconds ago (written just now):
		// not let out from its start as one just come (Items.tsx), the list a frame behind it as it grew, short of its end.
		expect(await answer.textContent()).toContain('说明这一步做了什么。'.repeat(10));
		// At its end (not short of it with ↓ showing), and kept there: nothing scrolled it.
		await expect.poll(left).toBeLessThan(5);
		await page.waitForTimeout(500);
		expect(await left()).toBeLessThan(5);
		await expect(pane(page).locator('.ai-latest')).toHaveCount(0);
	}
});

test('one scroll to the end of an idle sidebar conversation stays there through the virtual row swap', async ({ page }) => {
	richConversation('chat-20261118-110000', '滚动到底', 85);
	await page.setViewportSize({ width: 1386, height: 779 });
	await openAi(page);
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /滚动到底/u }).first().click();
	const log = pane(page).locator('.ai-transcript');
	await expect(log.locator('.ai-message').last()).toContainText('第 84 个回答');
	await log.hover();
	await page.mouse.wheel(0, -100_000);
	await expect(log.locator('.ai-user').first()).toContainText('第 0 个问题');
	// Wait out the initial settling and recent-end windows. One wheel movement must suffice.
	await page.waitForTimeout(3200);
	await page.mouse.wheel(0, 100_000);
	await expect(log.locator('.ai-message').last()).toContainText('第 84 个回答');
	const gaps = await log.evaluate(async (node) => {
		const samples = [];
		for (let i = 0; i < 30; i++) {
			await new Promise(requestAnimationFrame);
			samples.push(node.scrollHeight - node.scrollTop - node.clientHeight);
		}
		return samples;
	});
	expect(Math.max(...gaps.slice(2))).toBeLessThan(4);
	// With both ends measured and the server's answer cached, even the first frame
	// must show the end. A correction on the next frame can hide a full-turn flash.
	await expect(log.locator('.ai-message').last()).toHaveAttribute('data-rn-answer', '');
	await log.evaluate((node) => { node.scrollTop = 0; });
	await expect(log.locator('.ai-user').first()).toContainText('第 0 个问题');
	const firstGap = await log.evaluate(async (node) => {
		await new Promise(requestAnimationFrame);
		node.scrollTop = node.scrollHeight;
		await new Promise(requestAnimationFrame);
		return node.scrollHeight - node.scrollTop - node.clientHeight;
	});
	expect(firstGap).toBeLessThan(4);
	await page.mouse.wheel(0, -800);
	await expect.poll(() => log.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeGreaterThan(400);
});

test('a sidebar conversation keeps the end across layout changes and small downward wheel steps', async ({ page }) => {
	richConversation('chat-20261118-110100', '侧栏换行', 21);
	await page.setViewportSize({ width: 1440, height: 900 });
	await openAi(page);
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /侧栏换行/u }).first().click();
	const log = pane(page).locator('.ai-transcript');
	const gap = () => log.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
	await expect(log.locator('.ai-message').last()).toContainText('第 20 个回答');
	await expect.poll(gap).toBeLessThan(4);
	await page.waitForTimeout(3200); // the initial follow has stopped
	const width = await log.evaluate((node) => node.clientWidth);
	await page.locator('#toggle-side-panel').click();
	await expect(page.locator('#side-panel')).toHaveCSS('opacity', '0');
	expect(await log.evaluate((node) => node.clientWidth)).toBe(width);
	await page.locator('#toggle-side-panel').click();
	await expect(page.locator('#side-panel')).toHaveCSS('opacity', '1');
	await expect.poll(gap).toBeLessThan(4);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page.locator('#chat-view .ai-transcript')).toBeVisible();
	await expect.poll(gap).toBeLessThan(4);
	await workspaceMenu(page, 'sidebar-pages');
	await expect(page.locator('#side-panel .ai-transcript')).toBeVisible();
	await expect.poll(gap).toBeLessThan(4);

	await log.hover();
	await page.mouse.wheel(0, -360);
	await expect.poll(gap).toBeGreaterThan(300);
	await page.waitForTimeout(300);
	// Simulate a late layout above the last answer during the virtual list's redraw.
	// One wheel tick must still make progress, without jumping straight to the end.
	await log.evaluate((node) => {
		node.addEventListener('scroll', () => {
			const previous = node.querySelector<HTMLElement>('.ai-row:nth-last-child(2)')!;
			previous.style.paddingTop = '460px';
		}, { once: true });
	});
	const before = await gap();
	await page.mouse.wheel(0, 92);
	await expect(log.locator('.ai-row').nth(-2)).toHaveCSS('padding-top', '460px');
	await expect.poll(gap).toBeLessThan(before - 30);
	expect(await gap()).toBeGreaterThan(100);
	for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 92);
	await expect.poll(gap).toBeLessThan(4);
	await page.mouse.wheel(0, -450);
	await expect.poll(gap).toBeGreaterThan(300);
});

test('an idle sidebar keeps the last answer in place through late reflow and same-frame replacement', async ({ page }) => {
	richConversation('chat-20261118-110200', '静止重排', 21);
	await page.setViewportSize({ width: 1536, height: 915 });
	await openAi(page);
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /静止重排/u }).first().click();
	const log = pane(page).locator('.ai-transcript');
	await expect(log.locator('.ai-message').last()).toContainText('第 20 个回答');
	await page.waitForTimeout(3400); // past the opening and wheel follow windows
	const { samples, drift } = await log.evaluate(async (node) => {
		const frame = () => new Promise(requestAnimationFrame);
		const gap = () => node.scrollHeight - node.clientHeight - node.scrollTop;
		const samples = [gap()];
		const bottom = () => node.querySelector('.ai-row:last-child')!.getBoundingClientRect().bottom;
		const start = bottom();
		const previous = node.querySelector<HTMLElement>('.ai-row:nth-last-child(2)')!;
		previous.style.paddingTop = '1px';
		await frame();
		await frame();
		const drift = Math.abs(bottom() - start);
		previous.style.paddingTop = '';
		await frame();
		for (let i = 0; i < 3; i++) {
			// A row above the answer grows and shrinks, e.g. as a preview is drawn.
			const row = node.querySelector<HTMLElement>('.ai-row:nth-last-child(2)')!;
			row.style.paddingTop = '401px';
			await frame();
			await frame();
			samples.push(gap());
			row.style.paddingTop = '';
			await frame();
			await frame();
			samples.push(gap());
		}
		// A synchronous layout between removing and restoring the answer can clamp
		// scrollTop even though the final list height is identical. No resize follows.
		const answer = node.querySelector<HTMLElement>('.ai-row:last-child .ai-message')!;
		answer.style.display = 'none';
		void node.scrollHeight;
		answer.style.display = '';
		samples.push(gap());
		await frame();
		samples.push(gap());
		return { samples, drift };
	});
	expect(Math.max(...samples), JSON.stringify(samples)).toBeLessThan(4);
	expect(drift).toBeLessThan(0.5);
	await log.hover();
	await page.mouse.wheel(0, -500);
	await expect.poll(() => log.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeGreaterThan(300);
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

for (const moved of [false, true]) {
	test(moved ? 'put back where it was read after a reload, then scrolled by the reader: said anew, left there, ↓ with a dot' : 'put back where it was read after a reload: said anew at once, what is said and its answer followed to the end', async ({ page }) => {
		await openAi(page);
		for (let count = 1; count <= 3; count += 1) {
			await tell(page, '折叠样张');
			// (Only the rows near the screen are on the page: counted by what was said.)
			await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', String(count));
			await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
			await expect(pane(page).locator('.ai-answer').last()).toContainText('希望对你有帮助');
		}
		const scroller = pane(page).locator('.ai-transcript');
		const left = () => scroller.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
		const top = () => scroller.evaluate((node) => node.scrollTop);
		// Up to its start by the wheel, further from its end than the rows drawn beyond the screen: a new answer there is
		// on the page only if it is followed.
		await scroller.hover();
		await expect(async () => {
			await page.mouse.wheel(0, -10_000);
			expect(await top()).toBeLessThan(5);
			expect(await left()).toBeGreaterThan(1800);
		}).toPass();
		// That place kept, and gone back to.
		await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('retainnote.ai-reading') ?? '{}')).length)).toBe(1);
		await page.reload();
		await page.locator('#side-tab-ai').click();
		await expect(scroller.locator('[data-index="1"] .ai-answer')).toBeVisible();
		await expect.poll(left).toBeGreaterThan(1800);
		if (moved) {
			await scroller.hover();
			await page.mouse.wheel(0, 120);
			await expect.poll(top).toBeGreaterThan(60);
		}
		await tell(page, '折叠样张 慢慢');
		await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', '4');
		const live = pane(page).locator('.ai-answer', { hasText: '好的！下面是' }).last();
		const latest = pane(page).locator('.ai-latest');
		if (moved) {
			await expect(latest).toHaveClass(/is-fresh/u);
			await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
			expect(await top()).toBeLessThan(400);
			return;
		}
		await expect(pane(page).locator('.ai-user .ai-bubble').last()).toHaveText('折叠样张 慢慢');
		await expect(live).toBeVisible();
		// As it grows, and once it is whole.
		await expect.poll(left).toBeLessThan(5);
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
		await expect(pane(page).locator('.ai-answer').last()).toContainText('希望对你有帮助');
		await expect.poll(left).toBeLessThan(5);
		await expect(latest).toBeHidden();
	});
}
