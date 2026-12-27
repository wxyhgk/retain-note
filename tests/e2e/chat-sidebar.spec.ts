import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { chatFilter, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// The left column's conversations drawn as OpenChamber's session sidebar (ChatList.tsx): zones under bare labels that
// fold (kept after a reload), the display menu folding and opening them all, 最近 under day headings with 显示更多, a
// pinned folder opened in place, a row's hover action (归档, ⇧: 删除) undone from under the list, the search's empty
// state. The conversations are made up, kept in the tests' chats/ (never spoken to here).

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990102-';
const HOUR = 60 * 60 * 1000;

let round = 0;
const seedId = (n: number) => `${SEEDED}${String(n).padStart(6, '0')}-${round}`;

/** A conversation spoken in at `at` (ms): its id. */
function seedChat(n: number, title: string, at: number): string {
	const id = seedId(n);
	const when = new Date(at).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: when, updated: when, service: null, configOptions: [], items }));
	return id;
}
function seedLibrary(folders: Array<{ id: string; name: string; parent?: string | null; pinned?: boolean }>, placed: Record<string, object>): void {
	writeFileSync(libraryFile(), JSON.stringify({ folders: folders.map((folder) => ({ parent: null, created: Date.now(), ...folder })), chats: placed, digests: {} }));
}
const kept = (): { chats: Record<string, { archived?: boolean }> } => (existsSync(libraryFile()) ? JSON.parse(readFileSync(libraryFile(), 'utf8')) : { chats: {} });

function clean(): void {
	rmSync(libraryFile(), { force: true });
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (id.startsWith(SEEDED)) rmSync(join(chats(), id), { recursive: true, force: true });
}

const list = (page: Page) => page.locator('#chat-list');
const row = (page: Page, id: string) => list(page).locator(`.chat-row[data-chat="${id}"]`);
const head = (page: Page, zone: string) => list(page).locator(`[data-head="${zone}"]`);

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(list(page)).toBeVisible();
}

let before = new Set<string>();
const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);
test.beforeEach(async ({ request }) => {
	resetFixture();
	clean();
	round = (Date.now() % 1_000_000) + Math.floor(Math.random() * 1000);
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
	clean();
});

test('zones fold under their bare labels (kept after a reload); 「…」 folds and opens them all; 最近 by day with 显示更多; a row says how long ago', async ({ page }) => {
	// Ahead of now: newer than what the tests' other files made, so they head 最近 (today).
	const today = seedChat(1, '今天说的', Date.now() + 2 * HOUR);
	const pinned = seedChat(2, '置顶的那个', Date.now() + HOUR);
	const noon = new Date();
	noon.setDate(noon.getDate() - 1);
	noon.setHours(12, 0, 0, 0);
	const yesterday = seedChat(3, '昨天说的', noon.getTime());
	seedLibrary([], { [pinned]: { pinned: true } });
	await openChats(page);

	await expect(head(page, 'pinned')).toHaveAttribute('aria-expanded', 'true');
	await expect(row(page, pinned)).toBeVisible();
	// In 置顶, no pin mark (the header says so).
	await expect(row(page, pinned).locator('.chat-row-pinned')).toHaveCount(0);
	// How long ago it was spoken in, compact.
	await expect(row(page, today).locator('.chat-row-when')).toHaveText(/^\d+(分钟|小时|天|周|个月|年)$/u);

	// 最近 by day: 今天 over the newest; 昨天 over the one of yesterday (显示更多 till it is shown, others may be newer).
	const dayAbove = (id: string) =>
		page.evaluate((chat) => {
			let at: Element | null = document.querySelector(`#chat-list .chat-row[data-chat="${chat}"]`);
			while (at && !at.classList.contains('chat-day')) at = at.previousElementSibling;
			return at?.textContent ?? null;
		}, id);
	await expect.poll(() => dayAbove(today)).toBe('今天');
	for (let tries = 0; tries < 10 && !(await row(page, yesterday).count()); tries += 1) {
		const more = list(page).locator('[data-reveal="reveal:recent"]');
		const before = await list(page).locator('.chat-row').count();
		await more.click();
		await expect.poll(() => list(page).locator('.chat-row').count()).toBeGreaterThan(before);
	}
	await expect(row(page, yesterday)).toBeVisible();
	await expect.poll(() => dayAbove(yesterday)).toBe('昨天');

	// A zone folded: its rows gone, its label still there; so after a reload.
	await head(page, 'recent').click();
	await expect(head(page, 'recent')).toHaveAttribute('aria-expanded', 'false');
	await expect(row(page, today)).toHaveCount(0);
	await expect(row(page, pinned)).toBeVisible();
	await page.reload();
	await workspaceMenu(page, 'sidebar-chats');
	await expect(head(page, 'recent')).toHaveAttribute('aria-expanded', 'false');
	await expect(row(page, today)).toHaveCount(0);

	// 「…」: 全部折叠 folds 置顶 too; 全部展开 opens them all.
	await page.locator('#chat-list-display').click();
	await page.getByRole('menuitem', { name: '全部折叠' }).click();
	await expect(head(page, 'pinned')).toHaveAttribute('aria-expanded', 'false');
	await expect(row(page, pinned)).toHaveCount(0);
	await page.locator('#chat-list-display').click();
	await page.getByRole('menuitem', { name: '全部展开' }).click();
	await expect(head(page, 'pinned')).toHaveAttribute('aria-expanded', 'true');
	await expect(head(page, 'recent')).toHaveAttribute('aria-expanded', 'true');
	await expect(row(page, pinned)).toBeVisible();
	await expect(row(page, today)).toBeVisible();

	// Searching: one flat list, no zones; nothing found said so.
	await (await chatFilter(page)).fill('今天说的');
	await expect(list(page).locator('[data-head]')).toHaveCount(0);
	await expect(row(page, today)).toBeVisible();
	await (await chatFilter(page)).fill('没有这样的对话呀');
	await expect(list(page).locator('.chat-list-none')).toContainText('没有找到');
	await page.locator('#chat-filter').press('Escape');
	await expect(page.locator('#chat-filter')).toHaveValue('');
	await expect(head(page, 'recent')).toBeVisible();
});

test('a pinned folder opens in place (its conversations a level in, not in 最近 then); its name still opens 对话管理; its hover actions', async ({ page }) => {
	const inside = [seedChat(1, '文件夹里的甲', Date.now() + 3 * HOUR), seedChat(2, '文件夹里的乙', Date.now() + 2 * HOUR)];
	seedLibrary([{ id: 'f-pin', name: '常看的', pinned: true }], { [inside[0]!]: { folder: 'f-pin' }, [inside[1]!]: { folder: 'f-pin' } });
	await openChats(page);
	const folder = list(page).locator('.chat-folder-row[data-folder="f-pin"]');
	await expect(folder).toBeVisible();
	await expect(folder.locator('.chat-folder-count')).toHaveText('• 2');
	await expect(folder.locator('.chat-folder-main')).toHaveAttribute('aria-expanded', 'false');
	// Shut: they are in 最近.
	const keys = () => list(page).locator('[data-key], [data-head]').evaluateAll((rows) => rows.map((each) => (each as HTMLElement).dataset.key ?? `head:${(each as HTMLElement).dataset.head}`));
	await expect.poll(async () => (await keys()).indexOf(`chat:${inside[0]}`) > (await keys()).indexOf('head:recent')).toBe(true);

	// Opened by its chevron: under it, a level in; once only, not in 最近.
	await folder.locator('.chat-folder-toggle').click();
	await expect(folder.locator('.chat-folder-main')).toHaveAttribute('aria-expanded', 'true');
	await expect.poll(async () => {
		const all = await keys();
		const at = all.indexOf('folder:f-pin');
		const recent = all.indexOf('head:recent');
		return [all[at + 1], all[at + 2], recent === -1 || recent > at + 2];
	}).toEqual([`chat:${inside[0]}`, `chat:${inside[1]}`, true]);
	await expect(row(page, inside[0]!)).toHaveCount(1);
	const indent = await row(page, inside[0]!).locator('.chat-row-box').evaluate((box) => getComputedStyle(box).paddingLeft);
	expect(indent).toBe('18px');
	// ← shuts it from the keys.
	await folder.locator('button[data-key]').focus();
	await folder.press('ArrowLeft');
	await expect(folder.locator('.chat-folder-main')).toHaveAttribute('aria-expanded', 'false');

	// Its hover actions: 新建对话 in it, 重命名, 删除文件夹.
	await folder.hover();
	// (Shown by their row's hover: the box holding them goes from clear to whole.)
	await expect(folder.getByRole('button', { name: '在「常看的」里新建对话' }).locator('xpath=..')).toHaveCSS('opacity', '1');
	await folder.getByRole('button', { name: '重命名「常看的」' }).click();
	await expect(list(page).locator('.chat-folder-name')).toHaveValue('常看的');
	await list(page).locator('.chat-folder-name').press('Escape');

	// Its name: 对话管理 there.
	await folder.locator('.chat-folder-title').click();
	await expect(page.locator('#cm-list')).toHaveAttribute('data-place', 'folder:f-pin');
});

test('a row’s hover action: 归档 (undone from under the list); ⇧ held, 删除 (undone too)', async ({ page }) => {
	const id = seedChat(1, '收起来再拿回来', Date.now() + 2 * HOUR);
	await openChats(page);
	const archive = row(page, id).locator('.chat-row-archive');
	const actions = archive.locator('xpath=..');
	await page.mouse.move(0, 0);
	await expect(actions).toHaveCSS('opacity', '0');
	await row(page, id).hover();
	await expect(actions).toHaveCSS('opacity', '1');
	await expect(archive).toHaveAttribute('aria-label', '归档');
	await archive.click();
	await expect.poll(() => kept().chats[id]?.archived).toBe(true);
	await expect(row(page, id)).toHaveCount(0);
	await page.locator('.chat-undo-button').click();
	await expect.poll(() => kept().chats[id]?.archived).toBe(false);
	await expect(row(page, id)).toHaveCount(1);

	// ⇧ held: the same button deletes (red), 撤销 under the list.
	await row(page, id).hover();
	await page.keyboard.down('Shift');
	await expect(archive).toHaveAttribute('data-action', 'delete');
	await expect(archive).toHaveAttribute('aria-label', '删除');
	await archive.click();
	await page.keyboard.up('Shift');
	await expect(row(page, id)).toHaveCount(0);
	await expect(page.locator('.chat-undo')).toContainText('删除了「收起来再拿回来」');
	await page.locator('.chat-undo-button').click();
	await expect(row(page, id)).toHaveCount(1);
});

test('a conversation’s menu in a page’s order, its link opening it; a zone’s name has the zone’s menu, by ⇧F10 too', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const chat = seedChat(1, '拿链接的那个', Date.now() + HOUR);
	seedLibrary([{ id: 'f-menu', name: '课题' }], {});
	await openChats(page);
	await row(page, chat).click({ button: 'right' });
	const labels = (await page.locator('.context-menu [role="menuitem"]').allTextContents()).map((text) => text.replace(/(F2|⌫)$/u, ''));
	expect(labels.slice(0, 4)).toEqual(['置顶', '复制链接', '重命名', '移到…']);
	expect(labels.indexOf('归档')).toBe(labels.indexOf('删除这个对话') - 1);
	expect(labels.indexOf('在右侧分屏打开')).toBeGreaterThan(labels.indexOf('删除这个对话'));
	await expect(page.locator('.context-menu')).toContainText('上次说话：');
	if (process.env.E2E_SHOTS) {
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/menu-chat.png`, animations: 'disabled' });
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/menu-chat-dark.png`, animations: 'disabled' });
	}
	await page.getByRole('menuitem', { name: '复制链接' }).click();
	await expect(page.locator('.retainnote-toast')).toContainText('已复制链接');
	const link = await page.evaluate(() => navigator.clipboard.readText());

	await head(page, 'topics').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '新建课题文件夹' })).toBeVisible();
	await expect(page.getByRole('menuitemcheckbox', { name: '课题按更新时间排序' })).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await head(page, 'recent').focus();
	await page.keyboard.press('Shift+F10');
	await page.getByRole('menuitem', { name: '收起这一组' }).click();
	await expect(head(page, 'recent')).toHaveAttribute('aria-expanded', 'false');

	await page.goto(link);
	await expect(page.locator('#chat-view .ai-user')).toContainText('拿链接的那个');
});
