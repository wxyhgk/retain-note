import { mkdirSync } from 'node:fs';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

/**
 * The conversation drawn as OpenChamber draws one (2026-12-08; packages/ui/src/components/chat, MIT): what the author
 * said a bubble at the right, its actions (when, 回到这里, 复制) under it on hover; a turn's work one line (its icon a
 * chevron as it is pointed at), its steps lines of an icon, a title and what they are about, opened into a block with a
 * thin line at its left that folds it; the answer's facts and buttons in one row under it; ↓ a pill over the column's
 * foot; the navigator a few ticks at the top right, opened into the list of what was said; a turn going on, its status
 * pill; an error on its error colours. The AI is fake-agents/fake-acp.mjs. E2E_SHOTS: where its looks go (light, dark).
 */

const SHOTS = process.env.E2E_SHOTS ?? '';
const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const send = (page: Page) => pane(page).locator('.ai-send');

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

/** Said, and answered (the turn over). */
async function exchange(page: Page, text: string): Promise<void> {
	await tell(page, text);
	// (Counted by what is on the page it is not: the list draws only the rows near the screen.)
	await expect(pane(page).locator('.ai-user .ai-bubble').last()).toHaveText(text);
	await expect(pane(page).locator('.ai-answer.is-latest')).toBeAttached({ timeout: 60_000 });
	await expect(send(page)).toHaveAttribute('aria-label', '发送', { timeout: 60_000 });
}

async function shoot(page: Page, target: Locator, name: string): Promise<void> {
	if (!SHOTS) return;
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
		await target.screenshot({ path: `${SHOTS}/${name}-${scheme}.png`, animations: 'disabled' });
	}
	await page.emulateMedia({ colorScheme: 'light' });
}

test.beforeEach(() => resetFixture());

test('a step is a line of its icon, its title and what it is about; pointed at, a chevron in the icon’s place; opened, a block with a line down its left that folds it', async ({ page }) => {
	await openAi(page);
	await tell(page, '抓取');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('拿到了：这一帖讲的是帖子正文。');
	const reply = pane(page).locator('.activity-reply');
	// The turn's line: quiet words, no icon, a chevron after them; no pill round it.
	const line = reply.locator('.activity-capsule');
	await expect(line.locator('.activity-marker')).toHaveCount(0);
	await expect(line.locator('.activity-capsule-chevron')).toBeVisible();
	await expect(line).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await line.locator('.activity-capsule-label').click();
	const rows = reply.locator('.activity-timeline > .activity-item');
	// A thought: a brain, 思考 and what it was about, both quiet.
	const thought = rows.nth(0);
	await expect(thought.locator('.rail-glyph')).toHaveClass(/lucide-brain/u);
	const quiet = await thought.locator('.activity-verb').evaluate((node) => getComputedStyle(node).color);
	expect(await thought.locator('.activity-words').evaluate((node) => getComputedStyle(node).color)).toBe(quiet);
	// A page fetched: 抓取 quiet, the address strong; its icon in the head, a chevron over it as it is pointed at.
	const fetched = rows.nth(3);
	expect(await fetched.locator('.activity-target').evaluate((node) => getComputedStyle(node).color)).not.toBe(quiet);
	const marker = fetched.locator('> .activity-head > .activity-marker');
	await expect(marker.locator('.rail-glyph')).toHaveClass(/lucide-globe/u);
	// (Failed, it opened by itself: the chevron down in the icon's place.)
	await expect(marker.locator('.activity-chevron')).toHaveCSS('opacity', '1');
	await expect(marker.locator('.rail-icon')).toHaveCSS('opacity', '0');
	const tool = rows.nth(1);
	await page.mouse.move(0, 0);
	await expect(tool.locator('.activity-chevron')).toHaveCSS('opacity', '0');
	await tool.locator('> .activity-head').hover();
	await expect(tool.locator('.activity-chevron')).toHaveCSS('opacity', '1');
	await expect(tool.locator('.rail-icon')).toHaveCSS('opacity', '0');
	// Opened: its block set in, a line down its left; the line folds it again.
	await tool.locator('> .activity-head').click();
	const block = tool.locator('> .activity-detail');
	await expect(block).toBeVisible();
	const left = await block.evaluate((node) => getComputedStyle(node.querySelector('.activity-detail-line')!, '::before').backgroundColor);
	expect(left).not.toBe('rgba(0, 0, 0, 0)');
	await block.locator('.activity-detail-line').click({ force: true });
	await expect(block).toHaveCount(0);
	await expect(tool.locator('> .activity-head')).toHaveAttribute('aria-expanded', 'false');
});

test('what the author said is a bubble at the right, its time, 回到这里 and 复制 under it as the pointer rests on it; the answer’s facts before its buttons', async ({ page }) => {
	await openAi(page);
	await exchange(page, '你好 第一句');
	const said = pane(page).locator('.ai-user').last();
	const bubble = said.locator('.ai-bubble');
	const box = (await bubble.boundingBox())!;
	const log = (await pane(page).locator('.ai-transcript').boundingBox())!;
	// At the right, its corner at the bottom right less round.
	expect(log.x + log.width - (box.x + box.width)).toBeLessThan(40);
	const corners = await bubble.evaluate((node) => [getComputedStyle(node).borderTopRightRadius, getComputedStyle(node).borderBottomRightRadius]);
	expect(parseFloat(corners[1]!)).toBeLessThan(parseFloat(corners[0]!));
	const actions = said.locator('.ai-user-actions');
	await expect(actions).toHaveCSS('opacity', '0');
	await bubble.hover();
	await expect(actions).toHaveCSS('opacity', '1');
	// When (a clock before it), then 回到这里, then 复制, as OpenChamber's prompt actions.
	await expect(actions.locator('.ai-message-time svg')).toHaveCount(1);
	const order = await actions.locator(':scope > [data-ui-id]').evaluateAll((items) => items.map((item) => ({ id: (item as HTMLElement).dataset.uiId, x: item.getBoundingClientRect().x })).sort((a, b) => a.x - b.x).map((item) => item.id));
	expect(order).toEqual(['ai.user.time', 'ai.user.edit', 'ai.user.copy']);
	// The answer's row: who answered (its logo) before its buttons.
	const row = pane(page).locator('.ai-answer.is-latest .ai-answer-row');
	const details = (await row.locator('[data-ui-id="ai.answer.details"]').boundingBox())!;
	const copy = (await row.locator('[data-ui-id="ai.answer.copy"]').boundingBox())!;
	expect(details.x).toBeLessThan(copy.x);
	await expect(row.locator('.ai-answer-logo')).toHaveCount(1);
});

test('the navigator: ticks at the top right; pointed at, the list of what was said, where one is marked; a line clicked goes there; ↓ a pill over the column', async ({ page }) => {
	await openAi(page);
	await page.setViewportSize({ width: 1280, height: 520 });
	for (const said of ['你好 第一句', '你好 第二句', '你好 第三句', '长回答']) await exchange(page, said);
	const rail = pane(page).locator('.ai-rail');
	await expect(rail.locator('.ai-rail-tick')).toHaveCount(4);
	await expect(rail.locator('.ai-rail-tick.is-here')).toHaveCount(1);
	await rail.locator('.ai-rail-ticks').hover();
	const list = rail.locator('[role="listbox"]');
	await expect(list.locator('.ai-rail-mark')).toHaveText(['你好 第一句', '你好 第二句', '你好 第三句', '长回答']);
	await expect(list.locator('.ai-rail-mark.is-here')).toHaveText('长回答');
	await list.locator('.ai-rail-mark').first().click();
	await expect(pane(page).locator('.ai-user[data-said].is-flashed')).toHaveText(/第一句/u);
	await expect(list).toHaveCount(0);
	// Away from the end: more below to fade.
	const logEl = pane(page).locator('.ai-log');
	await expect(logEl).toHaveAttribute('data-fade-bottom', '');
	// Away from the end: ↓ in a pill, over the middle of the column's foot; back to the end, gone.
	const pill = pane(page).locator('.ai-latest-pill');
	await expect(pill).toBeVisible();
	const pillBox = (await pill.boundingBox())!;
	const log = (await pane(page).locator('.ai-log').boundingBox())!;
	expect(Math.abs(pillBox.x + pillBox.width / 2 - (log.x + log.width / 2))).toBeLessThan(24);
	await pill.locator('.ai-latest').click();
	await expect(pill).toHaveCount(0);
	// At its end: more above fades, nothing below.
	await expect(logEl).toHaveAttribute('data-fade-top', '');
	await expect(logEl).not.toHaveAttribute('data-fade-bottom', '');
	// Opened by the keys too: a click, ↑ ↓, ↩.
	await rail.locator('.ai-rail-ticks').click();
	await expect(rail.locator('.ai-rail-filter')).toBeFocused();
	await expect(list.locator('[aria-selected="true"]')).toHaveText('长回答');
	await page.keyboard.press('ArrowUp');
	await expect(list.locator('[aria-selected="true"]')).toHaveText('你好 第三句');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-user[data-said].is-flashed')).toHaveText(/第三句/u);
});

test('looks (E2E_SHOTS)', async ({ page }) => {
	test.skip(!SHOTS, 'only with E2E_SHOTS');
	test.setTimeout(180_000);
	mkdirSync(SHOTS, { recursive: true });
	await page.setViewportSize({ width: 1400, height: 1000 });
	await openAi(page);
	await tell(page, '跑一下');
	await pane(page).locator('.ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('hi');
	await expect(send(page)).toHaveAttribute('aria-label', '发送');
	await exchange(page, '抓取');
	for (const reply of await pane(page).locator('.activity-reply').all()) {
		const toggle = reply.locator('.activity-capsule-label[aria-expanded="false"]').first();
		if (await toggle.count()) await toggle.click();
	}
	await page.mouse.move(0, 0);
	await shoot(page, pane(page), 'panel');
	// The first exchange, its bubble's actions on hover.
	const first = pane(page).locator('.ai-user').first();
	await first.scrollIntoViewIfNeeded();
	await first.locator('.ai-bubble').hover();
	await shoot(page, pane(page), 'panel-top-hover');
	// A command's output, opened.
	const run = pane(page).locator('.activity-item[data-kind="execute"]').first();
	await run.locator('> .activity-head').click();
	await run.scrollIntoViewIfNeeded();
	await page.mouse.move(0, 0);
	await shoot(page, pane(page), 'panel-command');
	// The whole page (AI 问答): a few exchanges, the navigator open.
	for (const said of ['你好 第一句', '长回答']) await exchange(page, said);
	await workspaceMenu(page, 'sidebar-chats');
	const view = page.locator('#chat-view');
	await expect(view.locator('.ai-message').first()).toBeVisible();
	await page.mouse.move(0, 0);
	await shoot(page, view, 'whole');
	await view.locator('.ai-rail-ticks').hover();
	await expect(view.locator('.ai-rail-panel')).toBeVisible();
	await shoot(page, view, 'whole-navigator');
	await page.mouse.move(0, 0);
	await view.locator('.ai-transcript').hover();
	await page.mouse.wheel(0, -100_000);
	await expect(view.locator('.ai-latest-pill')).toBeVisible();
	await shoot(page, view, 'whole-scrolled');
	// A turn going on: its status pill, the ↓ pill saying so.
	await view.locator('.ai-input .ProseMirror').fill('干点活 久一点');
	await view.locator('.ai-input .ProseMirror').press('Enter');
	await expect(view.locator('.ai-send')).toHaveAttribute('aria-label', '停下');
	await shoot(page, view, 'whole-running');
	await view.locator('.ai-transcript').hover();
	await page.mouse.wheel(0, -100_000);
	await expect(view.locator('.ai-latest-status')).toBeVisible();
	await shoot(page, view, 'whole-running-scrolled');
	await expect(view.locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 30_000 });
	// Reading above the last answer keeps that position. Return before checking the next turn's virtual row.
	await view.locator('.ai-latest').click();
	await expect(view.locator('.ai-latest-pill')).toHaveCount(0);
	// Gone wrong.
	await view.locator('.ai-input .ProseMirror').fill('报错：429 Too Many Requests: rate limit');
	await view.locator('.ai-input .ProseMirror').press('Enter');
	await expect(view.locator('.ai-failed')).toBeVisible();
	await page.mouse.move(0, 0);
	await shoot(page, view, 'whole-error');
});
