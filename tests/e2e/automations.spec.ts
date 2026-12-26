import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 定时任务 (the AI panel's 对话记录 menu): a task made, run now (立即运行): the AI (the stand-in,
// tests/e2e/fake-agents/fake-acp.mjs) told its prompt in a conversation named after it; the run in its history, its
// conversation opened in the panel; paused, deleted.

const pane = (page: Page) => page.locator('#side-ai');
const dialog = (page: Page) => page.locator('#automations-dialog');

test.beforeEach(() => {
	resetFixture();
	// The tasks of a test before (beside the test blog's chats).
	rmSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats/automations.json`, { force: true });
});

test('a task made and run now: the AI told its prompt; the run in its history; its conversation opened in the panel; paused, deleted', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();

	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await expect(dialog(page)).toContainText('补跑一次');
	await expect(dialog(page).locator('#automations-list')).toContainText('还没有定时任务');

	// Every day at 08:00 by default, with the panel's AI and model.
	await page.locator('#automation-new').click();
	await page.locator('#automation-name').fill('晨读新论文');
	const preview = page.locator('#automation-preview time');
	await expect(preview).toHaveCount(3);
	await page.locator('#automation-preset').selectOption('monthly');
	await page.locator('#automation-month-day').fill('31');
	// Node and the isolated scheduler share a clock. The browser may be in a different zone.
	await expect.poll(async () => {
		const times = await preview.evaluateAll(nodes => nodes.map(node => node.getAttribute('datetime')!));
		return times.map(time => {
			const date = new Date(time);
			return date.getDate() === new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
		});
	}).toEqual([true, true, true]);
	expect((await (await page.request.get('/api/retainnote/automations')).json()).tasks).toEqual([]);
	await page.locator('#automation-prompt').fill('上下文：扫一下 ChemRxiv 上新的论文');
	await expect(page.locator('#automation-agent')).toHaveValue('claude');
	await expect(page.locator('#automation-model')).toHaveValue('small');
	// 工作日: Monday to Friday pressed.
	await page.locator('#automation-preset').selectOption('weekdays');
	await expect(page.locator('.automation-weekday[aria-pressed="true"]')).toHaveCount(5);
	await page.locator('#automation-preset').selectOption('daily');
	await page.locator('#automation-save').click();

	const task = dialog(page).locator('.automation', { hasText: '晨读新论文' });
	await expect(task).toContainText('每天 08:00');
	await expect(task.locator('.automation-when')).toContainText('下次：');

	await task.locator('.automation-run').click();
	await task.locator('.automation-name').click();
	const run = task.locator('.automation-run-entry').first();
	await expect(run).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 });
	await expect(run).toContainText('手动');
	await expect(task.locator('.automation-when')).toContainText('上次：');

	await run.locator('.automation-open-chat').click();
	await expect(dialog(page)).toHaveCount(0);
	await expect(pane(page).locator('.ai-title')).toHaveText('晨读新论文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('扫一下 ChemRxiv 上新的论文');

	// Paused, then deleted (asked first).
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await task.locator('.automation-pause').click();
	await expect(task.locator('.automation-when')).toContainText('已暂停');
	await task.locator('.automation-delete').click();
	await page.locator('#ask-confirm [data-confirm="yes"]').click();
	await expect(dialog(page).locator('#automations-list')).toContainText('还没有定时任务');
});

test('a run that found nothing new ([quiet]): its answer one gray line with when it ended, opened to what it said', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();
	await page.locator('#automation-new').click();
	await page.locator('#automation-name').fill('看新论文');
	// The stand-in, told how to say there is nothing new, begins its answer with [quiet].
	await page.locator('#automation-prompt').fill('看看有没有新的论文');
	await page.locator('#automation-save').click();
	const task = dialog(page).locator('.automation', { hasText: '看新论文' });
	await task.locator('.automation-run').click();
	await task.locator('.automation-name').click();
	const run = task.locator('.automation-run-entry').first();
	await expect(run).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 });
	await run.locator('.automation-open-chat').click();

	const quiet = pane(page).locator('.ai-quiet-line');
	await expect(quiet).toHaveText(/^查过了，没有新东西 · \d\d:\d\d$/u);
	await expect(pane(page).locator('.ai-quiet .ai-message')).toHaveCount(0);
	await expect(pane(page)).not.toContainText('[quiet]');
	await quiet.click();
	await expect(pane(page).locator('.ai-quiet .ai-message')).toHaveText('查过了 ChemRxiv，没有新的。');
});

test('an AI’s own timer and watched page (set_timer, watch_page): listed with the tasks, marked as the AI’s, its conversation to open, not edited in the form', async ({ page }) => {
	const now = Date.now();
	const rule = (unit: string, extra = {}) => ({ unit, interval: 1, hour: 0, minute: 0, weekdays: null, monthDays: null, ...extra });
	const timer = (id: string, name: string, more: Record<string, unknown>) => ({ id, name, prompt: '看看计算算完没有', agent: 'claude', options: {}, reuse: true, enabled: true, conversationId: 'chat-timer', created: now, updated: now, lastRunAt: null, ...more });
	mkdirSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, { recursive: true });
	writeFileSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats/automations.json`, JSON.stringify({
		tasks: [
			timer('timer-a', '看计算', { rule: rule('once', { at: now + 3_600_000 }), nextRunAt: now + 3_600_000, timer: { conversation: 'chat-timer', setAt: now } }),
			timer('timer-b', '盯着 项目', { rule: rule('watch'), nextRunAt: null, timer: { conversation: 'chat-timer', setAt: now, watch: { slug: 'project', subtree: true, quiet: 10, pending: [] } } }),
		],
		runs: [],
	}));
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '定时任务…' }).click();

	const once = dialog(page).locator('.automation', { hasText: '看计算' });
	await expect(once).toContainText(/一次：\d+-\d+ \d\d:\d\d/u);
	await expect(once.locator('.automation-by-ai')).toHaveText('AI 自己设的');
	await expect(once.locator('.automation-when')).toContainText('下次：');
	await expect(once.locator('.automation-edit')).toHaveCount(0);
	await expect(once.locator('.automation-open-timer-chat')).toBeVisible();

	const watch = dialog(page).locator('.automation', { hasText: '盯着 项目' });
	await expect(watch).toContainText('页面有改动时');
	await expect(watch.locator('.automation-when')).toContainText('盯着 project，等它有改动');
	// Deleted as any task (asked first).
	await watch.locator('.automation-delete').click();
	await page.locator('#ask-confirm [data-confirm="yes"]').click();
	await expect(dialog(page).locator('.automation')).toHaveCount(1);
});

test.describe('a run in a conversation not on screen', () => {
	test.setTimeout(90_000);

	/** Every toast shown from now on (one goes in a few seconds: looked for at the end, it would be missed), its words. */
	async function heard(page: Page): Promise<() => Promise<string[]>> {
		await page.evaluate(() => {
			const said: string[] = [];
			(window as unknown as { toastsSaid: string[] }).toastsSaid = said;
			const note = () => {
				for (const toast of document.querySelectorAll('.retainnote-toast')) {
					const text = toast.textContent ?? '';
					if (said.at(-1) !== text) said.push(text);
				}
			};
			new MutationObserver(note).observe(document.body, { childList: true, subtree: true, characterData: true });
		});
		return () => page.evaluate(() => [...(window as unknown as { toastsSaid: string[] }).toastsSaid]);
	}

	/** A task of `prompt` made, run twice in its one conversation (the list knows it by the second); the list read since. */
	async function ranTwice(page: Page, request: APIRequestContext, name: string, prompt: string): Promise<void> {
		const task = (await (await request.post('/api/retainnote/automations', { data: { name, prompt, agent: 'claude', options: {}, rule: { unit: 'daily', hour: 8, minute: 0 }, reuse: true } })).json()) as { id: string };
		const runs = async () => ((await (await request.get('/api/retainnote/automations')).json()) as { tasks: Array<{ id: string; runs: Array<{ status: string }> }> }).tasks.find((each) => each.id === task.id)!;
		for (const count of [1, 2]) {
			await request.post(`/api/retainnote/automations/${encodeURIComponent(task.id)}/run`, { data: {} });
			await expect.poll(async () => (await runs()).runs.filter((run) => run.status === 'succeeded').length, { timeout: 15_000 }).toBe(count);
			// The list read again since (the first reading maybe asked before the run was over): it knows the conversation,
			// and, the second time, how its turn ended: what would be said of it, said by now.
			for (const _ of [1, 2]) await page.waitForResponse((response) => response.url().endsWith('/api/retainnote/conversations/live'), { timeout: 30_000 });
		}
		await page.waitForTimeout(1000);
	}

	test('one that found nothing new ([quiet]): no toast at all', async ({ page, request }) => {
		await openRetainNote(page);
		const toasts = await heard(page);
		await ranTwice(page, request, '看新论文', '看看有没有新的论文');
		expect(await toasts()).toEqual([]);
	});

	test('one that found something: said by the task (消息), not again as the AI done', async ({ page, request }) => {
		await openRetainNote(page);
		const toasts = await heard(page);
		await ranTwice(page, request, '晨读新论文', '上下文：扫一下 ChemRxiv 上新的论文');
		const said = await toasts();
		expect(said.some((text) => text.includes('定时任务：晨读新论文'))).toBe(true);
		expect(said.filter((text) => text.includes('做完了'))).toEqual([]);
	});
});
