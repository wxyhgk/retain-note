import { expect, test, type Locator, type Page } from '@playwright/test';

import { composerAdd, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

const pane = (page: Page) => page.locator('#side-ai');
const editor = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const shots = process.env.E2E_WORKBENCH_CHAT_SHOTS;
if (shots) test.setTimeout(120_000);

async function capture(page: Page, name: string, target: Locator) {
	if (!shots) return;
	await page.mouse.move(0, 0);
	await target.screenshot({ path: `${shots}/${name}.png`, animations: 'disabled' });
}

async function checkFooter(page: Page) {
	const bar = pane(page).locator('.ai-composer-bar');
	for (const selector of ['.ai-add', '.ai-send']) await expect(bar.locator(selector)).toBeVisible();
	const below = pane(page).locator('.ai-composer-below');
	for (const selector of ['.ai-agent', '.ai-mode', '.ai-model', '.ai-effort']) await expect(below.locator(selector)).toBeVisible();
	// Cover the two send actions when a turn is running, and plugin actions when present.
	const clipped = async (row: Locator) => row.evaluate((node) => {
		const box = node.getBoundingClientRect();
		const buttons = [...node.querySelectorAll('button')].filter((button) => button.offsetWidth > 0);
		return buttons.filter((button) => {
			const rect = button.getBoundingClientRect();
			return rect.left < box.left || rect.right > box.right || rect.bottom > box.bottom;
		}).map((button) => button.className);
	});
	expect(await clipped(bar)).toEqual([]);
	expect(await clipped(below)).toEqual([]);
}

test.beforeEach(() => resetFixture());

test('narrow composer keeps page context distinct from files, inserts @ at the caret and fits both send actions', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const side = pane(page);
	await expect(side.locator('.ai-mode')).toBeVisible();
	await expect(side.locator('.ai-welcome-idea')).toHaveCount(4);
	await capture(page, 'side', side);

	await editor(page).fill('读一下');
	await composerAdd(side, '提及页面或对话');
	await expect(editor(page)).toHaveText('读一下 @');
	await expect(side.getByRole('listbox', { name: '最近' })).toBeVisible();
	await editor(page).press('Enter');
	await expect(editor(page).locator('a')).toContainText('RetainNote');
	const context = side.getByRole('group', { name: '页面和选区' });
	await expect(context.locator('.ai-article-chip')).toHaveAttribute('data-attached', 'false');
	await side.locator('.ai-attach-file').setInputFiles({ name: 'long-file-name-for-the-narrow-panel.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
	const files = side.getByRole('group', { name: '本次发送的附件' });
	await expect(files.locator('.ai-file-size')).toContainText('8');
	for (const width of [480, 340, 300]) {
		await page.locator('.retainnote-shell').evaluate((shell, width) => (shell as HTMLElement).style.setProperty('--panel-width', `${width}px`), width);
		await checkFooter(page);
		expect(await side.evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1)).toBe(true);
		await capture(page, `attachment-${width}`, side);
	}
	await files.getByRole('button', { name: /不带上/u }).click();
	await expect(files).toHaveCount(0);
	await editor(page).fill('慢慢来');
	await editor(page).press('Enter');
	await expect(side.locator('.ai-session-status')).toHaveText('正在做');
	await editor(page).fill('继续追问');
	await expect(side.locator('.ai-stop-small')).toBeVisible();
	await checkFooter(page);
	const attach = (await side.locator('.ai-add').boundingBox())!;
	const send = (await side.locator('.ai-send').boundingBox())!;
	expect(Math.abs(attach.y + attach.height / 2 - send.y - send.height / 2)).toBeLessThan(1);
	await capture(page, 'running', side);
	await side.locator('.ai-stop-small').click();
	await expect(side.locator('.ai-stop')).toBeVisible();
});

test('full page has one header, a shared permissions selection, tool history and an attributed answer', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 920 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const chat = pane(page);
	const header = page.locator('#chat-bar-title');
	// The conversation by its title; which AI is under the input, not said again over it.
	await expect(header.locator('.ai-title')).toHaveText('新对话');
	await expect(header.locator('.ai-session-agent')).toHaveCount(0);
	await expect(chat.locator('.ai-composer-below .ai-agent')).toContainText('Claude');
	await expect(header.getByRole('button', { name: '更多' })).toBeVisible();
	await expect(header.locator('.ai-session-status')).toHaveText('空闲');
	await expect(chat.locator('.ai-toolbar')).toHaveCount(0);
	await expect(chat.locator('.ai-welcome-idea').first()).toBeVisible();
	const mode = chat.locator('.ai-mode');
	await expect(mode.locator('span')).toBeVisible();
	await capture(page, 'welcome', page.locator('body'));
	await mode.click();
	await page.getByRole('menuitemradio', { name: '只做计划' }).click();
	await expect(mode).toHaveAttribute('aria-label', '权限：只做计划');
	// The option can be saved before the menu finishes closing and returns focus to its trigger.
	await expect(mode).toBeFocused();
	await chat.locator('.ai-model').click();
	await expect(page.locator('.ai-picker-foot-item')).toHaveText('权限只做计划');
	await page.locator('.ai-picker-foot-item').click();
	await page.getByRole('menuitemradio', { name: '每步都问' }).click();
	await expect(mode).toHaveAttribute('aria-label', '权限：每步都问');

	const nav = await page.locator('.workspace-heading').boundingBox();
	// Other conversations can still be waiting for approval in the same isolated profile.
	const inboxCount = () => page.locator('#request-inbox .request-count').evaluateAll(nodes => Number(nodes[0]?.textContent ?? 0));
	const alreadyWaiting = await inboxCount();
	await editor(page).fill('跑一下');
	await editor(page).press('Enter');
	await expect(header.locator('.ai-session-status')).toHaveText('等你批准');
	await expect(page.locator('#request-inbox')).toBeVisible();
	expect(await page.locator('.workspace-heading').boundingBox()).toEqual(nav);
	await page.locator('#request-inbox').click();
	const request = page.getByRole('menuitem').filter({ hasText: '跑一下' }).filter({ hasText: '等你批准' }).first();
	await expect(request).toBeVisible();
	await request.click();
	await expect(chat.locator('.ai-dock .ai-permission')).toBeVisible();
	await capture(page, 'awaiting', page.locator('body'));
	await chat.locator('.ai-dock .ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(chat.locator('.ai-answer.is-latest')).toContainText('运行完了');
	await expect(chat.locator('.ai-answer-by')).toHaveCount(0);
	await expect(header.locator('.ai-title')).toHaveText('问：跑一下');
	await expect(header.locator('.ai-session-status')).toHaveText('已完成');
	await expect.poll(inboxCount).toBe(alreadyWaiting);
	await expect(chat.locator('.ai-user .ai-bubble').last()).toHaveText('跑一下');
	const steps = chat.locator('.activity-capsule-label');
	await expect(steps).toHaveText('编辑了 1 个文件，运行了 1 条命令');
	await expect(steps).toHaveAttribute('aria-expanded', 'false');
	await steps.click();
	await expect(chat.locator('.activity-timeline')).toBeVisible();
	await checkFooter(page);
	await capture(page, 'conversation', page.locator('body'));
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await capture(page, 'conversation-dark', page.locator('body'));
	await steps.click();
	await expect(chat.locator('.activity-timeline')).toHaveCount(0);
	await expect(chat.locator('.ai-message').last()).toContainText('运行完了');
});

test('整页问答在矮窗口中预览长引用时固定操作栏', async ({ page }) => {
	await page.setViewportSize({ width: 1120, height: 640 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const chat = pane(page);
	await expect(chat.locator('.ai-mode')).toBeVisible();
	await composerAdd(chat, '引用内容');
	const pop = page.locator('.ai-excerpt-list');
	await pop.getByRole('button', { name: /当前页 · retainnote-fixture/u }).click();
	const attach = pop.getByRole('button', { name: '仅附在下一条提问' });
	await expect(attach).toBeEnabled();
	await expect(attach).toBeInViewport({ ratio: 0.99 });
	await expect(pop.getByRole('button', { name: '重新选择' })).toBeInViewport({ ratio: 0.99 });
	await pop.getByRole('button', { name: '查看发送原文' }).click();
	await expect(attach).toBeInViewport({ ratio: 0.99 });
	await attach.click();
	await expect(chat.locator('[data-snapshot]')).toHaveCount(1);
});

test('提问建议在输入区下方，能查找回答、复制原问题、接着之前的对话', async ({ page, context, browserName }) => {
	if (browserName === 'chromium') await context.grantPermissions(['clipboard-write', 'clipboard-read']);
	await page.setViewportSize({ width: 1200, height: 820 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const chat = pane(page);
	const ideas = chat.locator('.ai-start-tray .ai-welcome-idea');
	await expect(chat.locator('.ai-mode')).toBeVisible();
	await expect(ideas).toHaveCount(4);
	await expect(ideas.first()).toBeVisible();
	await expect(editor(page)).toBeVisible();
	expect((await ideas.first().boundingBox())!.y).toBeGreaterThan((await editor(page).boundingBox())!.y);
	await ideas.first().click();
	await expect(editor(page)).not.toHaveText('');
	for (const text of ['你好 大纲起点', '公式宽表', '你好 第三句']) {
		await editor(page).fill(text);
		await editor(page).press('Enter');
		await expect(chat.locator('.ai-user .ai-bubble').last()).toHaveText(text);
		await expect(chat.locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	}
	await chat.locator('.ai-rail-ticks').click();
	const filter = chat.getByRole('searchbox', { name: '筛选我的提问' });
	await filter.fill('证据乙');
	const result = chat.locator('.ai-rail-mark[data-reply]');
	await expect(result).toHaveCount(1);
	await expect(result).toContainText('公式宽表');
	await expect(result.locator('mark')).toHaveText('证据乙');
	await capture(page, 'outline', page.locator('body'));
	if (browserName === 'chromium') {
		await chat.getByRole('button', { name: '复制提问', exact: true }).click();
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('公式宽表');
	}
	await filter.press('Enter');
	await expect(chat.locator('.ai-answer.is-flashed')).toContainText('证据乙');
	await page.getByRole('button', { name: '新建对话' }).click();
	await page.setViewportSize({ width: 900, height: 620 });
	await page.emulateMedia({ colorScheme: 'dark' });
	const recent = chat.locator('.ai-pickup button').filter({ hasText: '大纲起点' }).first();
	await expect(recent).toBeVisible();
	await capture(page, 'start-dark', page.locator('body'));
	expect(await chat.locator('.ai-start-tray').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
	await recent.click();
	await expect(chat.locator('.ai-user .ai-bubble').last()).toHaveText('你好 第三句');
});
