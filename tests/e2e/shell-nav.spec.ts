import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// After Kettu (back-forward.tsx, history-dialog.tsx, shortcuts-dialog.tsx, attention-notices.ts): ‹ › held down list
// the pages they go to (named as they are now), 全部历史 finds among them; the keys over the page from anywhere; AI
// conversations finishing together said in one toast, each to go to, none for one on screen.

const FIXTURE = 'RetainNote 测试夹具';
const title = (page: Page) => page.locator('#breadcrumb-title');
const pageRow = (page: Page, name: string) => page.locator('#article-list .page-row', { hasText: name });
const menu = (page: Page) => page.getByRole('menu');
const toast = (page: Page) => page.locator('.retainnote-toast');

test.describe('‹ › and the history', () => {
	test.beforeEach(() => {
		resetFixture();
		writeArticle('nav-first', '---\ntitle: 甲页\npubDate: 2026-10-01\ndraft: true\n---\n\n甲页的正文。\n');
		writeArticle('nav-second', '---\ntitle: 乙页\npubDate: 2026-10-01\ndraft: true\n---\n\n乙页的正文。\n');
	});
	test.afterEach(() => {
		removeArticle('nav-first');
		removeArticle('nav-second');
	});

	test('held or right-clicked, ‹ › list the pages they go to, as they are named now; one chosen is gone to at once; 全部历史 finds among them', async ({ page }) => {
		await openRetainNote(page);
		await expect(title(page)).toHaveText(FIXTURE);
		await pageRow(page, '甲页').click();
		await expect(title(page)).toHaveText('甲页');
		await pageRow(page, '乙页').click();
		await expect(title(page)).toHaveText('乙页');

		// Right-clicked: the pages ‹ goes to, nearest first, then 全部历史….
		await page.locator('#go-back').click({ button: 'right' });
		await expect(menu(page).getByRole('menuitem')).toHaveText([/^甲页/u, new RegExp(`^${FIXTURE}`, 'u'), '全部历史…']);
		await expect(menu(page).getByRole('menuitem').first()).toContainText('刚刚');
		await page.keyboard.press('Escape');
		await expect(menu(page)).toBeHidden();

		// 甲页 renamed (in the tree, F2): its name in the list follows.
		await pageRow(page, '甲页').focus();
		await page.keyboard.press('F2');
		await page.locator('.page-rename').fill('甲页改了名');
		await page.keyboard.press('Enter');
		await expect(pageRow(page, '甲页改了名')).toBeVisible();
		await expect(page.locator('#go-back')).toHaveAttribute('title', /后退到「甲页改了名」/u);

		// Held (as a browser's): listed, and letting go does not step too.
		const back = await page.locator('#go-back').boundingBox();
		await page.mouse.move(back!.x + back!.width / 2, back!.y + back!.height / 2);
		await page.mouse.down();
		await expect(menu(page)).toBeVisible();
		await page.mouse.up();
		await expect(title(page)).toHaveText('乙页');
		await expect(menu(page).getByRole('menuitem').first()).toContainText('甲页改了名');
		// The farthest, in one step: › then has both ahead of it.
		await menu(page).getByRole('menuitem', { name: new RegExp(FIXTURE, 'u') }).click();
		await expect(title(page)).toHaveText(FIXTURE);
		await expect(page.locator('#go-back')).toBeDisabled();
		await page.locator('#go-forward').click({ button: 'right' });
		await expect(menu(page).getByRole('menuitem')).toHaveText([/^甲页改了名/u, /^乙页/u, '全部历史…']);

		// 全部历史: those › goes to, newest first, the one open, those ‹ goes to; what is typed narrows it.
		await menu(page).getByRole('menuitem', { name: '全部历史…' }).click();
		const dialog = page.locator('#visits-dialog');
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('.quick-find-title')).toHaveText([/^乙页/u, /^甲页改了名/u, new RegExp(`^${FIXTURE}现在$`, 'u')]);
		await page.locator('#visits-input').fill('乙');
		await expect(dialog.locator('.quick-find-title')).toHaveText([/^乙页/u]);
		await page.keyboard.press('Enter');
		await expect(dialog).toBeHidden();
		await expect(title(page)).toHaveText('乙页');
		await expect(page.locator('#go-forward')).toBeDisabled();
		// ‹ from there is the page before it in the history, not the one it was opened from.
		await page.locator('#go-back').click();
		await expect(title(page)).toHaveText('甲页改了名');
	});
});

test.describe('the keys over the page', () => {
	test.beforeEach(() => resetFixture());

	test('⇧⌘/ shows every key from anywhere, in groups, narrowed by what is typed, and hides them again; ⌘K’s 快捷键 too', async ({ page }) => {
		await openRetainNote(page);
		// From the editor: the editor does not take it.
		await page.locator('#crepe-editor .ProseMirror').click();
		await page.keyboard.press('ControlOrMeta+Shift+Slash');
		const dialog = page.locator('#shortcuts-dialog');
		await expect(dialog).toBeVisible();
		await expect(page.locator('#shortcuts-search')).toBeFocused();
		for (const group of ['app', 'format', 'blocks', 'edit', 'ai', 'reading']) await expect(dialog.locator(`[data-shortcut-group="${group}"]`)).toBeVisible();
		await expect(dialog.locator('[data-shortcut-group="app"] [data-shortcut-row]', { hasText: '快捷键一览' })).toBeVisible();

		// By what a key does, or by its keys.
		await page.locator('#shortcuts-search').fill('书签');
		await expect(dialog.locator('[data-shortcut-group]')).toHaveCount(1);
		await expect(dialog.locator('[data-shortcut-group="reading"] [data-shortcut-row]').first()).toContainText('给这一块加书签');
		await page.locator('#shortcuts-search').fill('没有这种键');
		await expect(dialog).toContainText('没有找到');

		await page.keyboard.press('ControlOrMeta+Shift+Slash');
		await expect(dialog).toBeHidden();

		// ⌘K's command, by name.
		await page.keyboard.press('ControlOrMeta+k');
		await page.locator('#quick-find-input').fill('>快捷键');
		await expect(page.locator('#quick-find-dialog .quick-find-item').first()).toContainText('快捷键');
		await page.keyboard.press('Enter');
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});
});

test.describe('AI conversations wanting the author', () => {
	test.setTimeout(90_000);
	const chats = (page: Page) => page.locator('#chat-list');
	const chatRow = (page: Page, id: string) => chats(page).locator(`.chat-row[data-chat="${id}"]`);
	const shownChat = (page: Page) => new URL(page.url()).searchParams.get('chat');
	const input = (page: Page) => page.locator('#chat-view .ai-input .ProseMirror');
	const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);
	let before = new Set<string>();

	async function begin(page: Page, text: string): Promise<string> {
		const was = shownChat(page);
		await page.getByRole('button', { name: '新建对话' }).click();
		await expect.poll(() => shownChat(page)).not.toBe(was);
		const id = shownChat(page)!;
		await input(page).fill(text);
		await input(page).press('Enter');
		await expect(chatRow(page, id)).toHaveCount(1);
		return id;
	}

	async function openChats(page: Page): Promise<void> {
		await openRetainNote(page);
		await page.getByRole('tab', { name: 'AI 问答' }).click();
		await expect(chats(page)).toBeVisible();
		await expect.poll(() => shownChat(page)).toMatch(/^chat-/u);
	}

	test.beforeEach(async ({ request }) => {
		resetFixture();
		before = new Set(await listed(request));
	});
	test.afterEach(async ({ request }) => {
		for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
	});

	test('two finishing together, neither on screen: one toast naming both, each a button to it', async ({ page }) => {
		await openChats(page);
		await begin(page, '干点活 久一点 甲');
		await begin(page, '干点活 久一点 乙');
		// Away to a page, the AI out of sight.
		await page.getByRole('tab', { name: '页面' }).click();
		await pageRow(page, FIXTURE).click();
		await expect(title(page)).toHaveText(FIXTURE);
		await page.locator('#side-tab-files').click();
		await expect(page.locator('#side-ai')).toBeHidden();

		const said = toast(page).filter({ hasText: '2 个 AI 对话做完了' });
		await expect(said).toBeVisible({ timeout: 20_000 });
		await expect(toast(page)).toHaveCount(1);
		const links = said.locator('.retainnote-toast-link');
		await expect(links).toHaveCount(2);
		// The latest first (which is heard first, the panel's own or the list's reading, varies by a second or two).
		await expect(links).toHaveText([/干点活 久一点 [甲乙]/u, /干点活 久一点 [甲乙]/u]);
		await expect(links.filter({ hasText: '甲' })).toHaveCount(1);
		await links.filter({ hasText: '甲' }).click();
		await expect(toast(page)).toHaveCount(0);
		await expect(page.locator('#side-ai')).toBeVisible();
		await expect(page.locator('#side-ai .ai-user').first()).toContainText('干点活 久一点 甲');
	});

	test('one on screen is not said: the other alone, as before', async ({ page }) => {
		await openChats(page);
		await begin(page, '干点活 久一点 丙');
		await begin(page, '干点活 久一点 丁');
		// 丁 on screen till both are done.
		await expect(page.locator('#chat-view .ai-message').last()).toContainText('读完了', { timeout: 20_000 });
		const said = toast(page).filter({ hasText: 'AI 做完了' });
		await expect(said).toBeVisible({ timeout: 10_000 });
		await expect(said).toContainText('丙');
		await page.waitForTimeout(3000);
		await expect(toast(page)).not.toContainText('2 个');
		await expect(toast(page)).not.toContainText('丁');
		await said.locator('.retainnote-toast-action', { hasText: '去看看' }).click();
		await expect.poll(() => shownChat(page)).not.toBe(null);
		await expect(page.locator('#chat-view .ai-user').first()).toContainText('干点活 久一点 丙');
	});
});
