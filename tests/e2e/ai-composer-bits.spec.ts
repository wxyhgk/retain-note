import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

/**
 * The AI panel's bits after Kettu (AGPL-3.0, the author allowed; THIRD_PARTY_NOTICES.md): a queued word taken out and
 * put back (撤销, ⌘Z), the input's height dragged, when something was said by Copy, AI 问答's column dragged wider, a
 * plan to approve (what changed since the one before). The AI is a stand-in (fake-agents/fake-acp.mjs).
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const dock = (page: Page) => pane(page).locator('.ai-dock');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** Pressed at the middle of `grip`, moved by (dx, dy) in steps, let go. */
async function dragBy(page: Page, grip: Locator, dx: number, dy: number): Promise<void> {
	const box = (await grip.boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx, y + dy, { steps: 8 });
	await page.mouse.up();
}

const heightOf = (locator: Locator) => locator.evaluate((element) => element.getBoundingClientRect().height);
const widthOf = (locator: Locator) => locator.evaluate((element) => element.getBoundingClientRect().width);

test.beforeEach(() => resetFixture());

test('a queued word taken out (×) goes back where it was with 撤销, or ⌘Z', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
	// ⌘Enter: queued for after this turn, not said in between.
	for (const text of ['第一句', '第二句']) {
		await input(page).fill(text);
		await input(page).press('ControlOrMeta+Enter');
	}
	const queued = pane(page).locator('.ai-queued-text');
	// Two or more queued fold under their head row (ai-oc-composer.spec.ts); open it to take one out.
	await pane(page).locator('.ai-queue-head').click();
	await expect(queued).toHaveText(['第一句', '第二句']);
	await pane(page).locator('.ai-queued').first().getByRole('button', { name: '删掉这句' }).click();
	await expect(queued).toHaveText(['第二句']);
	const toast = page.locator('.retainnote-toast');
	await expect(toast).toContainText('已删掉排队的这句');
	await toast.getByRole('button', { name: '撤销' }).click();
	// Back first, where it was; not in the input.
	await expect(queued).toHaveText(['第一句', '第二句']);
	await expect(input(page)).toHaveText('');
	await expect(toast).toHaveCount(0);

	// ⌘Z outside a field: the same, its toast gone with it.
	await pane(page).locator('.ai-queued').last().getByRole('button', { name: '删掉这句' }).click();
	await expect(queued).toHaveText(['第一句']);
	await expect(toast).toContainText('已删掉排队的这句');
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await page.keyboard.press('ControlOrMeta+z');
	await expect(queued).toHaveText(['第一句', '第二句']);
	await expect(toast).toHaveCount(0);
	// Nothing held any more: ⌘Z does nothing to the queue.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(queued).toHaveText(['第一句', '第二句']);
});

test("the input's height dragged from the box's top edge: kept after a reload, under 展开, double-click back", async ({ page }) => {
	await openAi(page);
	const editor = pane(page).locator('.ai-input-editor');
	const grip = pane(page).locator('.ai-composer-grip');
	await expect(grip).toHaveAttribute('role', 'separator');
	const resting = await heightOf(editor);
	await dragBy(page, grip, 0, -120);
	await expect.poll(() => heightOf(editor)).toBeGreaterThan(resting + 100);
	const dragged = await heightOf(editor);
	expect(Math.abs(dragged - (resting + 120))).toBeLessThan(6);
	await expect(grip).toHaveAttribute('aria-valuenow', String(Math.round(dragged)));

	// Kept in this browser.
	await page.waitForTimeout(400);
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await expect.poll(() => heightOf(editor)).toBe(dragged);

	// 展开 goes over it, and gives it back once off.
	await input(page).fill('长一点的内容');
	const expand = pane(page).locator('.ai-input-expand');
	await expand.click();
	await expect(pane(page).locator('.ai-input')).toHaveClass(/is-expanded/u);
	await expect.poll(() => heightOf(editor)).toBeGreaterThan(dragged + 50);
	await expand.click();
	await expect.poll(() => heightOf(editor)).toBe(dragged);

	// Double-click: automatic again (and forgotten).
	await input(page).fill('');
	await grip.dblclick();
	await expect.poll(() => heightOf(editor)).toBe(resting);
	await expect(grip).not.toHaveAttribute('aria-valuenow', /./u);
	// Home on the focused grip does the same; ↑ a step.
	await grip.focus();
	await page.keyboard.press('ArrowUp');
	await expect.poll(() => heightOf(editor)).toBeGreaterThan(resting);
	await page.keyboard.press('Home');
	await expect.poll(() => heightOf(editor)).toBe(resting);
});

test('when something was said: by Copy as the pointer is on it, the whole date and time on hover', async ({ page }) => {
	await openAi(page);
	await tell(page, '你好');
	const answer = pane(page).locator('.ai-answer').last();
	await expect(answer.locator('.ai-message')).toBeVisible();
	const came = answer.locator('.ai-message-time');
	await answer.hover();
	await expect(came).toHaveText('刚刚');
	await expect(came).toHaveAttribute('title', /^\d{4}年\d{1,2}月\d{1,2}日 \d\d:\d\d:\d\d$/u);
	// Right after Copy in its row.
	await expect(answer.locator('.ai-answer-row > *').nth(1)).toHaveClass(/ai-message-time/u);
	// The latest answer's row is always there; its time only as the pointer is on it.
	await page.mouse.move(0, 0);
	await expect(came).toBeHidden();
	await answer.hover();
	await expect(came).toBeVisible();

	const said = pane(page).locator('.ai-user').last();
	await said.hover();
	await expect(said.locator('.ai-message-time')).toHaveText('刚刚');
	await expect(said.locator('.ai-user-actions > *').first()).toHaveClass(/ai-message-time/u);
});

test("AI 问答: the column's edges dragged wider, the other edge mirrored; kept; double-click back to the reading width", async ({ page }) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const whole = page.locator('.ai-pane.is-full');
	await expect(whole.locator('.ai-effort')).toBeVisible();
	const composer = whole.locator('.ai-composer');
	await expect.poll(() => widthOf(composer)).toBe(820);
	const right = whole.locator('.ai-column-grip[data-side="right"]');
	const left = whole.locator('.ai-column-grip[data-side="left"]');
	await expect(right).toHaveAttribute('aria-valuenow', '820');
	await dragBy(page, right, 60, 0);
	await expect.poll(() => widthOf(composer)).toBe(940);
	// The left edge, outward: wider by twice as much, still in the middle.
	await dragBy(page, left, -30, 0);
	await expect.poll(() => widthOf(composer)).toBe(1000);
	const box = (await composer.boundingBox())!;
	const room = (await whole.boundingBox())!;
	expect(Math.abs(box.x - room.x - (room.x + room.width - box.x - box.width))).toBeLessThan(24);

	await page.waitForTimeout(400);
	await page.reload();
	await expect(page.locator('.ai-pane.is-full .ai-effort')).toBeVisible();
	await expect.poll(() => widthOf(page.locator('.ai-pane.is-full .ai-composer'))).toBe(1000);

	await page.locator('.ai-pane.is-full .ai-column-grip[data-side="right"]').dblclick();
	await expect.poll(() => widthOf(page.locator('.ai-pane.is-full .ai-composer'))).toBe(820);
	// ← on the left edge widens it by a step on each side.
	await page.locator('.ai-pane.is-full .ai-column-grip[data-side="left"]').focus();
	await page.keyboard.press('ArrowLeft');
	await expect.poll(() => widthOf(page.locator('.ai-pane.is-full .ai-composer'))).toBe(868);
});

test('a plan to approve: the plan with 复制, the ways on in its words; the next one shows what changed; answered, a line', async ({ page }) => {
	await openAi(page);
	await tell(page, '写计划');
	const card = dock(page).locator('.ai-permission.is-plan');
	await expect(card.locator('.ai-plan-card-title')).toHaveText('计划');
	await expect(card.locator('.ai-plan-views')).toHaveCount(0);
	await expect(card.locator('.ai-plan-card-body')).toContainText('读 index.md');
	await expect(card.getByRole('button', { name: '复制' })).toBeVisible();
	await expect(card.locator('.ai-plan-choices button')).toHaveText(['清空上下文后开始做（自动模式）', '开始做（自动接受修改）', '开始做（修改逐个确认）', '继续计划']);
	await expect(card.locator('.ai-plan-choices button').first()).toHaveAttribute('title', 'Yes, clear context (12% used) and use auto mode');
	await expect(pane(page).locator('.ai-transcript .ai-asking-note')).toContainText('它写好了计划，等你批准');
	await card.getByRole('button', { name: '继续计划' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('好，接着计划。');

	await tell(page, '改计划');
	await expect(card.locator('.ai-plan-card-title')).toHaveText('计划（第 2 版）');
	// What changed first: the step changed, the one added; the rest counted.
	await expect(card.getByRole('button', { name: '改了什么' })).toHaveAttribute('aria-pressed', 'true');
	await expect(card.locator('.ai-plan-changes li[data-kind="removed"]')).toHaveText(['−2. 改 标题']);
	await expect(card.locator('.ai-plan-changes li[data-kind="added"]')).toHaveText(['+2. 改标题和摘要', '+4. 写进更新日志']);
	await expect(card.locator('.ai-plan-changes li[data-kind="same"]').first()).toHaveText('⋯ 没改的 2 行');
	await card.getByRole('button', { name: '整个计划' }).click();
	await expect(card.locator('.ai-plan-card-body')).toContainText('写进更新日志');
	// Enter on the card: the first way on.
	await card.focus();
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('开始做（exit-plan-clear-auto）。');
	await expect(dock(page).locator('.ai-permission')).toHaveCount(0);

	// In the conversation, on each turn's timeline: what became of it; opened, the plan (what changed, for the second).
	for (const capsule of await pane(page).locator('.activity-capsule-label').all()) if ((await capsule.getAttribute('aria-expanded')) !== 'true') await capsule.click();
	const steps = pane(page).locator('.activity-item[data-kind="plan-approval"]');
	await expect(steps.locator('.activity-name')).toHaveText(['计划', '计划（第 2 版）']);
	await expect(steps.locator('.ai-plan-step-answer')).toHaveText(['没批准，继续计划', '已批准 · 清空上下文后开始做（自动模式）']);
	await steps.last().locator('> .activity-head').click();
	await expect(steps.last().locator('.ai-plan-changes li[data-kind="added"]')).toHaveCount(2);
	await steps.first().locator('> .activity-head').click();
	await expect(steps.first().locator('.ai-plan-card-body')).toContainText('改 标题');
});
