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
	// Its own title: the conversation of a try before this one is still in the list.
	const energy = `能量图 ${Date.now().toString(36)}`;
	await left.fill('几块');
	await left.press('Enter');
	await expect(main(page).locator('.ai-message .ai-block')).toHaveCount(4);
	await left.fill('左边草稿');
	await page.locator('#chat-split').click();
	await page.getByText('在分屏新建对话', { exact: true }).click();
	await expect(right).toBeVisible();
	await right.fill(energy);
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
	await page.getByRole('menuitem', { name: energy }).click();
	await expect(right).toHaveText('右边草稿');
	await side(page).getByRole('button', { name: '在主栏打开' }).click();
	await expect(page.locator('.chat-split-frame')).toHaveCount(0);
	await expect(left).toHaveText('右边草稿');
	await expect.poll(() => current(page)).not.toBe(first);
	expect(errors).toEqual([]);
});

test('a draft written just before the split is opened stays, whatever order the server\'s answers come to the split in', async ({ page }) => {
	await openWhole(page);
	const left = main(page).locator(input);
	await left.fill('几块');
	await left.press('Enter');
	await expect(main(page).locator('.ai-message .ai-block')).toHaveCount(4);
	const id = current(page)!;

	// The main chat's draft reaches the server only after the split has read the server's drafts twice (none yet), and
	// the second of those answers reaches the split only after it was told of the draft.
	let letSave!: () => void;
	const save = new Promise<void>((done) => (letSave = done));
	let saved!: () => void;
	const kept = new Promise<void>((done) => (saved = done));
	let reads = 0;
	let staleRead = false;
	const fromSplit: string[] = [];
	await page.route('**/api/retainnote/prefs/drafts**', async (route) => {
		const request = route.request();
		const split = request.frame() !== page.mainFrame();
		if (request.method() === 'PUT') {
			if (split) fromSplit.push(`${request.url().split('/').at(-1)}: ${request.postDataJSON().text}`);
			else if (request.postDataJSON().text.trim() === '左边草稿') {
				await save;
				await route.fulfill({ response: await route.fetch() });
				saved();
				return;
			}
			return route.continue();
		}
		if (!split) return route.continue();
		const response = await route.fetch();
		const drafts = (await response.json()).drafts;
		reads += 1;
		if (reads === 2) {
			staleRead = !(id in drafts);
			letSave();
			await kept;
			// (Time for the news of it to reach the split first.)
			await page.waitForTimeout(250);
		}
		await route.fulfill({ response });
	});
	await left.fill('左边草稿');
	await page.locator('#chat-split').click();
	await page.getByText('在分屏新建对话', { exact: true }).click();
	await expect(side(page).locator(input)).toBeVisible();
	await kept;
	expect(staleRead).toBe(true);
	// (Longer than the split waits before it gives a draft to the server: what is not to happen.)
	await page.waitForTimeout(2500);
	expect(fromSplit.filter((put) => put === `${id}: `)).toEqual([]);
	await expect(left).toHaveText('左边草稿');
	const drafts = await page.evaluate(async () => (await (await fetch('/api/retainnote/prefs/drafts')).json()).drafts);
	expect(drafts[id]?.text.trim()).toBe('左边草稿');

	// Emptied in the main chat for good: let go everywhere, not given back by the split.
	// (By the keys: `fill('')`, the input just taking the focus back from the split, at times only selected the words.)
	await left.click();
	await expect(left).toBeFocused();
	await left.press('ControlOrMeta+a');
	await left.press('Backspace');
	await expect(left).toHaveText('');
	const serverHas = () => page.evaluate(async (chat) => chat in (await (await fetch('/api/retainnote/prefs/drafts')).json()).drafts, id);
	await expect.poll(serverHas).toBe(false);
	await page.waitForTimeout(1500);
	expect(await serverHas()).toBe(false);
	await expect(left).toHaveText('');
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
