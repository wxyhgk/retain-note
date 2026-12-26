import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// A long turn opened again from its capsule (执行过程 N 步 · …): scrolled down through its steps, the capsule stays at
// the top of the conversation (sticky), so it can be folded from where one is reading; not see-through, and the strip it
// is held in covered the width of the conversation (the steps passing under it show neither above nor beside it).

const pane = (page: Page) => page.locator('#side-ai');

test.beforeEach(() => resetFixture());

/** A long turn (the stand-in AI's 压测短), done; its capsule opened again. Its reply. */
async function longTurnOpened(page: Page): Promise<Locator> {
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill('压测短');
	await input.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText('这一部分说明计算的做法和结果', { timeout: 60_000 });
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 60_000 });
	await expect(pane(page).locator('.activity-reply.is-live')).toHaveCount(0);
	const reply = pane(page).locator('.activity-reply').last();
	const label = reply.locator('.activity-capsule-label');
	await label.click();
	await expect(label).toHaveAttribute('aria-expanded', 'true');
	expect(await reply.locator('.activity-timeline > .activity-item').count()).toBeGreaterThan(6);
	return reply;
}

/**
 * The middle of its steps scrolled to the top of the conversation; the capsule held there (8px from its top). Again
 * while the conversation, just unfolded at its end, is still being kept at its end (stick-to-end.ts).
 */
async function heldAtTop(page: Page, reply: Locator): Promise<{ top: number; capsule: { x: number; y: number; width: number; height: number } }> {
	const transcript = pane(page).locator('.ai-transcript').last();
	const steps = reply.locator('.activity-timeline > .activity-item');
	let held = { top: 0, capsule: { x: 0, y: 0, width: 0, height: 0 } };
	await expect(async () => {
		await steps.nth(Math.floor((await steps.count()) / 2)).evaluate((node) => node.scrollIntoView({ block: 'start' }));
		await page.waitForTimeout(250);
		const top = (await transcript.boundingBox())!.y;
		const capsule = (await reply.locator('.activity-capsule').boundingBox())!;
		expect(capsule.y - top).toBeGreaterThanOrEqual(0);
		expect(capsule.y - top).toBeLessThan(24);
		held = { top, capsule };
	}).toPass({ timeout: 10_000 });
	return held;
}

/**
 * What is drawn at (x, y): the capsule's bar (its strip), or a step under it. Not the column's edges (ColumnGrips.tsx,
 * 7633f98d): over the conversation's edge, they draw nothing until pointed at.
 */
const drawnAt = (page: Page, x: number, y: number) =>
	page.evaluate(([x, y]) => {
		const found = document.elementsFromPoint(x, y).find((element) => !element.closest('.ai-column-grips'));
		return found?.closest('.activity-capsule-bar') ? 'bar' : found?.closest('.activity-item') ? 'step' : (found?.className ?? '');
	}, [x, y] as const);

test('a long turn’s capsule stays at the top while its steps are scrolled through, and folds it from there', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 560 });
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const reply = await longTurnOpened(page);
	const label = reply.locator('.activity-capsule-label');
	await heldAtTop(page, reply);
	await expect(reply).toHaveAttribute('data-stuck', 'true');
	// Not see-through: what is under it is covered (the strip it is held in, the conversation's ground).
	expect(await reply.locator('.activity-capsule-bar').evaluate((node) => getComputedStyle(node, '::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
	await label.click();
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(reply).not.toHaveAttribute('data-stuck');
});

test('AI 问答: the capsule held at the top is in a strip as wide as the conversation; the steps show neither above nor beside it', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 640 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page.locator('.ai-pane.is-full')).toBeVisible();
	const reply = await longTurnOpened(page);
	// At rest (where it is in the turn, below the top): nothing round it covered.
	await expect(async () => {
		await reply.evaluate((node) => {
			node.scrollIntoView({ block: 'start' });
			node.closest('.ai-transcript')!.scrollBy(0, -80);
		});
		await page.waitForTimeout(250);
		await expect(reply).not.toHaveAttribute('data-stuck', { timeout: 500 });
	}).toPass({ timeout: 10_000 });

	const { top, capsule } = await heldAtTop(page, reply);
	await expect(reply).toHaveAttribute('data-stuck', 'true');
	const scroller = (await pane(page).locator('.ai-transcript').last().boundingBox())!;
	const middle = capsule.y + capsule.height / 2;
	// Beside it, where the steps' words run; past the column of the conversation; above it, in the 8px it is held below
	// the top; just under it: the strip, not a step passing under.
	expect(await drawnAt(page, capsule.x + capsule.width + 40, middle)).toBe('bar');
	expect(await drawnAt(page, scroller.x + 6, middle)).toBe('bar');
	expect(await drawnAt(page, scroller.x + scroller.width - 24, middle)).toBe('bar');
	expect(await drawnAt(page, capsule.x + 12, top + 3)).toBe('bar');
	expect(await drawnAt(page, capsule.x + capsule.width + 40, capsule.y + capsule.height + 2)).toBe('bar');
	// The strip is only drawn: a click on it folds nothing.
	await page.mouse.click(capsule.x + capsule.width + 40, middle);
	await expect(reply.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'true');
	// Its ground the conversation's, light and dark.
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
		const [strip, ground] = await reply.evaluate((node) => [getComputedStyle(node.querySelector('.activity-capsule-bar')!, '::before').backgroundColor, getComputedStyle(document.querySelector('#chat-view')!).backgroundColor]);
		expect(strip).toBe(ground);
	}
});
