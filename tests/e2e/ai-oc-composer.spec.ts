import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

/**
 * The AI panel's input and bar as OpenChamber's (2026-12-08): one raised box, its top rows (what is queued, the goal),
 * the @ and / lists glass over it with their keys at the foot, a round 发送 that is quiet with nothing to send, what
 * the AI waits for in a dock that folds, how full the context is in the panel's bar.
 */

const pane = (page: Page) => page.locator('#side-ai');
const box = (page: Page) => pane(page).locator('.ai-composer-box');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
/** Where screenshots go when asked for (OC_SHOTS: a folder), light and dark. */
const shots = process.env.OC_SHOTS;

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** The panel in both themes, saved when OC_SHOTS asks for it. */
async function shoot(page: Page, name: string): Promise<void> {
	if (!shots) return;
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
		await page.waitForTimeout(150);
		await pane(page).screenshot({ path: `${shots}/${name}-${theme}.png` });
	}
	await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle('other-note'));

test('发送 is a disc, quiet with nothing to send; the @ list is glass over the box with its keys at the foot; / says whose a command is', async ({ page }) => {
	writeArticle('other-note', '---\ntitle: 另一篇笔记\npubDate: 2026-10-01\ndraft: true\n---\n\n另一篇的一段。\n');
	await openAi(page);
	const send = box(page).locator('.ai-send .oc-action-disc');
	await expect(send).toHaveAttribute('data-idle', '');
	await input(page).pressSequentially('看看 @');
	await expect(send).not.toHaveAttribute('data-idle', '');
	const list = pane(page).locator('.ai-mention-menu');
	await expect(list).toBeVisible();
	await expect(list).toHaveClass(/oc-glass-popover/u);
	await expect(list.locator('.ai-mention-keys')).toHaveText('↑↓ 选 · Enter 选定 · Esc 关闭');
	// Over the box, not pushing it down.
	const [shown, under] = [(await list.boundingBox())!, (await box(page).boundingBox())!];
	expect(shown.y + shown.height).toBeLessThanOrEqual(under.y);
	// ↓ moves the one chosen; the pointer too.
	const options = list.getByRole('option');
	await expect(options.nth(1)).toBeVisible();
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	await input(page).press('ArrowDown');
	await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
	await shoot(page, 'composer-mention');
	await input(page).press('Escape');
	await expect(list).toHaveCount(0);

	await input(page).fill('');
	await input(page).pressSequentially('/go');
	const command = pane(page).locator('.ai-mention-menu .ai-command');
	await expect(command.locator('.ai-mention-name')).toHaveText('/goal');
	await expect(command.locator('.ai-mention-scope')).toHaveText('RetainNote');
	await shoot(page, 'composer-command');
});

test('what is queued: rows at the box’s top; two or more, a row with how many that folds them', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	for (const said of ['第一句', '第二句']) {
		await input(page).fill(said);
		await input(page).press('ControlOrMeta+Enter');
	}
	const queue = box(page).locator('.ai-queue');
	const head = queue.locator('.ai-queue-head');
	// Folded to begin with: one row saying how many, its rows when asked for.
	await expect(head).toHaveText('排队要说的话 2');
	await expect(queue.locator('.ai-queued')).toHaveCount(0);
	// Over the input, inside the box.
	expect((await queue.boundingBox())!.y).toBeLessThan((await box(page).locator('.ai-input').boundingBox())!.y);
	await shoot(page, 'composer-queue');
	await head.click();
	await expect(queue.locator('.ai-queued-text')).toHaveText(['第一句', '第二句']);
	await head.click();
	await expect(queue.locator('.ai-queued')).toHaveCount(0);
	// Stopped: the disc with its square.
	await expect(box(page).locator('.ai-send.is-stop')).toBeVisible();
	await box(page).locator('.ai-send').click();
});

test('leave asked: a dock over the box that folds to its header and back; answered from it', async ({ page }) => {
	await openAi(page);
	await tell(page, '跑一下');
	const asked = pane(page).locator('.ai-dock .ai-permission');
	await expect(asked).toHaveClass(/oc-floating-panel/u);
	await expect(asked.locator('.oc-floating-panel-title')).toHaveText('要允许它这么做吗？');
	await expect(asked.locator('.ai-permission-what')).toHaveText('echo hi');
	await expect(asked.locator('.ai-permission-choices button')).toHaveText(['拒绝', '总是允许', '允许']);
	await shoot(page, 'composer-permission');
	const toggle = asked.locator('.oc-floating-panel-toggle');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(asked.locator('.ai-permission-what')).toHaveCount(0);
	await toggle.click();
	await asked.getByRole('button', { name: '允许', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText(/运行完了/u);
	await expect(pane(page).locator('.ai-dock .ai-permission')).toHaveCount(0);
});

test('the bar: the title over what it runs on; the quiet buttons at its end; nothing said yet, the AI’s logo over the greeting', async ({ page }) => {
	await openAi(page);
	const bar = pane(page).locator('.ai-toolbar');
	await expect(bar.locator('.ai-head-names .ai-title')).toHaveText('新对话');
	for (const name of ['对话记录', '新对话', '更多']) await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
	const welcome = pane(page).locator('.ai-welcome');
	await expect(welcome.locator('.ai-welcome-mark .agent-logo')).toBeVisible();
	await shoot(page, 'composer-welcome');
});
