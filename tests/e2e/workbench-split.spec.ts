import { expect, test, type Page } from '@playwright/test';
import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';
import { richConversation } from './long-chat.ts';

test.beforeEach(() => resetFixture());

async function openWhole(page: Page) {
	await page.setViewportSize({ width: 1620, height: 950 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page).toHaveURL(/chat=chat-/u);
}

const side = (page: Page) => page.frameLocator('.chat-split-frame');
const input = '.ai-input .ProseMirror';
const main = (page: Page) => page.locator('#chat-view .ai-pane');
const current = (page: Page) => new URL(page.url()).searchParams.get('chat');

test('split chats send and restore drafts independently, collapse to tabs, then return to the same main chat', async ({ page }) => {
	await openWhole(page);
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const first = current(page);
	const left = main(page).locator(input);
	const right = side(page).locator(input);
	await left.fill('几块');
	await left.press('Enter');
	await expect(main(page).locator('.ai-message .ai-block')).toHaveCount(4);
	await left.fill('左边草稿');
	await page.locator('#chat-split').click();
	await page.getByText('在分屏新建对话', { exact: true }).click();
	await expect(right).toBeVisible();
	await right.fill('能量图');
	await right.press('Enter');
	await expect(side(page).locator('.ai-preview .note-energy')).toHaveCount(1);
	await expect(side(page).locator('.note-energy-plot')).toHaveCSS('display', 'block');
	await expect(left).toHaveText('左边草稿');
	await expect(main(page).locator('.ai-user .ai-bubble')).toHaveText('几块');
	expect(current(page)).toBe(first);
	expect(await page.evaluate(() => localStorage.getItem('retainnote.ai.conversation'))).toBe(first);
	await right.fill('右边草稿');
	const edge = page.getByRole('separator', { name: '调整对话分屏宽度' });
	await expect(edge).toBeVisible();
	await edge.press('ArrowLeft');
	await expect(edge).toHaveAttribute('aria-valuenow', '45');
	const handle = (await edge.boundingBox())!;
	await page.mouse.move(handle.x + handle.width / 2, handle.y + 90);
	await page.mouse.down();
	await page.mouse.move(handle.x + 100, handle.y + 90, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBeGreaterThan(45);
	await edge.dblclick();
	await expect(edge).toHaveAttribute('aria-valuenow', '50');
	await page.mouse.move(320, 18);
	await right.click();
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-split.png', animations: 'disabled' });
	// An open desktop sidebar becomes a drawer over the whole view on phones.
	await page.locator('#toggle-sidebar').click();
	await page.setViewportSize({ width: 390, height: 840 });
	await page.locator('.chat-split-tabs').getByText('主对话').click();
	await expect(left).toBeVisible();
	await expect(right).toBeHidden();
	await page.locator('.chat-split-tabs').getByText('副对话').click();
	await expect(left).toBeHidden();
	await expect(right).toHaveText('右边草稿');
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-split-phone.png', animations: 'disabled' });
	await page.setViewportSize({ width: 1620, height: 950 });
	await side(page).getByRole('button', { name: '关闭分屏' }).click();
	await expect(page.locator('.chat-split-frame')).toHaveCount(0);
	await expect(left).toHaveText('左边草稿');
	expect(current(page)).toBe(first);
	await page.locator('#chat-split').click();
	// The latest first: one of an earlier try may be there too.
	await page.getByRole('menuitem', { name: '能量图' }).first().click();
	await expect(right).toHaveText('右边草稿');
	await side(page).getByRole('button', { name: '在主栏打开' }).click();
	await expect(page.locator('.chat-split-frame')).toHaveCount(0);
	await expect(left).toHaveText('右边草稿');
	await expect.poll(() => current(page)).not.toBe(first);
	expect(errors).toEqual([]);
});

test('the split opened while the main chat’s draft is on its way to the server: the draft stays', async ({ page }) => {
	await openWhole(page);
	const left = main(page).locator(input);
	// The split's page reads the drafts twice before the main chat's is taken; the second list comes after it.
	let read = 0;
	let bothRead = () => {};
	const lists = new Promise<void>((resolve) => (bothRead = resolve));
	let given = () => {};
	const draft = new Promise<void>((resolve) => (given = resolve));
	const emptied: string[] = [];
	await page.route('**/api/retainnote/prefs/drafts**', async (route) => {
		const request = route.request();
		const inMain = request.frame() === page.mainFrame();
		if (request.method() === 'PUT') {
			if (!inMain && !request.postDataJSON().text) emptied.push(request.url());
			if (!inMain) return route.continue();
			await lists;
			await route.continue();
			setTimeout(given, 250);
			return;
		}
		if (inMain) return route.continue();
		const response = await route.fetch();
		if (++read === 2) {
			bothRead();
			await draft;
		}
		await route.fulfill({ response });
	});
	await left.fill('几块');
	await left.press('Enter');
	await expect(main(page).locator('.ai-message .ai-block')).toHaveCount(4);
	await left.fill('左边草稿');
	await page.locator('#chat-split').click();
	await page.getByText('在分屏新建对话', { exact: true }).click();
	await expect(side(page).locator(input)).toBeVisible();
	await draft;
	// Past the second after which the split's page would give what it has.
	await page.waitForTimeout(2000);
	await expect(left).toHaveText('左边草稿');
	expect(emptied).toEqual([]);
});

test('an existing conversation can be dragged from the sidebar and selected without duplicating a session', async ({ page }) => {
	await openWhole(page);
	const id = current(page);
	const left = main(page).locator(input);
	await left.fill('几块');
	await left.press('Enter');
	await expect(main(page).locator('.ai-message .ai-block')).toHaveCount(4);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => current(page)).not.toBe(id);
	const row = page.locator('#chat-list .chat-row[data-chat="' + id + '"]');
	const view = page.locator('#chat-view');
	const box = (await view.boundingBox())!;
	await row.dragTo(view, { targetPosition: { x: box.width * 0.8, y: box.height * 0.4 } });
	await expect(side(page).locator('.ai-user .ai-bubble')).toHaveText('几块');
	await row.click();
	await expect(page.locator('.chat-split-frame')).toHaveCount(0);
	await expect(main(page).locator('.ai-user .ai-bubble')).toHaveText('几块');
});

test('a reply in the other pane leaves the current passage of a long conversation in view', async ({ page }) => {
	const id = 'chat-20261224-123456';
	richConversation(id, '双栏阅读', 45);
	await openWhole(page);
	await page.locator('#chat-list .chat-row[data-chat="' + id + '"]').click();
	await page.locator('#chat-split').click();
	await page.getByText('在分屏新建对话', { exact: true }).click();
	const right = side(page).locator(input);
	await expect(right).toBeVisible();
	const log = main(page).locator('.ai-transcript');
	await expect(log.locator('.ai-message').last()).toContainText('第 44 个回答');
	await log.hover();
	await page.mouse.wheel(0, -2500);
	await expect(main(page).locator('.ai-latest-pill')).toBeVisible();
	const reading = () => log.evaluate(node => {
		const box = node.getBoundingClientRect();
		return Array.from(node.querySelectorAll('.ai-message, .ai-user')).flatMap(row => {
			const rect = row.getBoundingClientRect();
			return rect.bottom > box.top && rect.top < box.bottom ? [row.textContent?.slice(0, 12)] : [];
		});
	});
	// The virtual list measures the newly visible rows after scrolling.
	await expect.poll(async () => (await reading()).length).toBeGreaterThan(0);
	await page.waitForTimeout(600);
	const before = await reading();
	await right.fill('几块');
	await right.press('Enter');
	await expect(side(page).locator('.ai-message .ai-block')).toHaveCount(4);
	await expect(main(page).locator('.ai-latest-pill')).toBeVisible();
	expect(await reading()).toEqual(before);
});
