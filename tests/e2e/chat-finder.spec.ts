import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// The left column of AI 问答 as a folder browser, as Finder's (the author's call, 2026-12-02): one folder at a time,
// gone into by a click, the path above it (← →, each part a place to go back to or drop on, the middle of a long one
// folded into 「…」); ＋ begins a conversation in the folder shown; a conversation opened from elsewhere shows the
// folder it is in; a level of thousands drawn a window at a time. The conversations are made up, kept in the tests'
// chats/ (never spoken to here), and so is chats/library.json.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990102-';
const DAY = 24 * 60 * 60 * 1000;
let round = 0;
const seedId = (n: number) => `${SEEDED}${String(n).padStart(6, '0')}-${round}`;

function seedChat(n: number, title: string, days: number): string {
	const id = seedId(n);
	const at = new Date(Date.now() - days * DAY).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
	return id;
}
function seedLibrary(folders: Array<{ id: string; name: string; parent?: string | null }>, placed: Record<string, object> = {}): void {
	writeFileSync(libraryFile(), JSON.stringify({ folders: folders.map((folder) => ({ parent: null, created: Date.now(), ...folder })), chats: placed, digests: {} }));
}
const kept = (): { folders: Array<{ id: string; parent: string | null }>; chats: Record<string, { folder?: string | null }> } => (existsSync(libraryFile()) ? JSON.parse(readFileSync(libraryFile(), 'utf8')) : { folders: [], chats: {} });
function clean(): void {
	rmSync(libraryFile(), { force: true });
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (id.startsWith(SEEDED)) rmSync(join(chats(), id), { recursive: true, force: true });
}

const list = (page: Page) => page.locator('#chat-list');
const level = (page: Page) => list(page).locator('.chat-level');
const crumbs = (page: Page) => page.locator('.chat-crumbs');
const crumb = (page: Page, place: string) => crumbs(page).locator(`[data-crumb="${place}"]`);
const folderRow = (page: Page, id: string) => list(page).locator(`.chat-folder-row[data-folder="${id}"]`);
const row = (page: Page, id: string) => list(page).locator(`.chat-row[data-chat="${id}"]`);
const shown = (page: Page) => new URL(page.url()).searchParams.get('chat');

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	await expect(list(page)).toBeVisible();
}

async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
	await from.hover();
	await page.mouse.down();
	const start = (await from.boundingBox())!;
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, { steps: 4 });
	await to.hover();
	const end = (await to.boundingBox())!;
	await page.mouse.move(end.x + end.width / 2 + 2, end.y + end.height / 2, { steps: 3 });
	await page.mouse.up();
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

test('a folder gone into by a click, the path above it; back up by a part of the path, ← and →, ⌘↑; a long path folded into 「…」', async ({ page }) => {
	const deep = seedChat(1, '最里面的', 1);
	seedChat(2, '外面的', 2);
	seedLibrary([{ id: 'f-1', name: '白庆延计算' }, { id: 'f-2', name: '第二层', parent: 'f-1' }, { id: 'f-3', name: '第三层', parent: 'f-2' }, { id: 'f-4', name: '第四层', parent: 'f-3' }], { [deep]: { folder: 'f-4' } });
	await openChats(page);
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话']);
	await expect(page.locator('#chat-back')).toBeDisabled();

	// In, deeper and deeper: each slides in from the right.
	await folderRow(page, 'f-1').click();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-1');
	await expect(level(page)).toHaveClass(/chat-level-from-right/u);
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话', '白庆延计算']);
	await expect(row(page, seedId(2))).toHaveCount(0);
	await folderRow(page, 'f-2').click();
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话', '白庆延计算', '第二层']);
	await folderRow(page, 'f-3').click();
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话', '第三层']);
	await expect(crumbs(page).locator('.chat-crumb-more')).toHaveAttribute('title', '白庆延计算 / 第二层');
	await folderRow(page, 'f-4').click();
	await expect(row(page, deep)).toHaveCount(1);
	// The middle folded into 「…」, its menu goes there.
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话', '第四层']);
	await crumbs(page).locator('.chat-crumb-more').click();
	await page.getByRole('menuitem', { name: '第二层' }).click();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-2');
	await expect(level(page)).toHaveClass(/chat-level-from-left/u);

	// ← back where it was; → forward again.
	await page.locator('#chat-back').click();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-4');
	await page.locator('#chat-forward').click();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-2');
	// ⌘↑: up a level, the folder come out of focused.
	await folderRow(page, 'f-3').focus();
	await page.keyboard.press('ControlOrMeta+ArrowUp');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-1');
	await expect(folderRow(page, 'f-2')).toBeFocused();
	// A part of the path: there.
	await crumb(page, 'root').click();
	await expect(level(page)).toHaveAttribute('data-place', 'root');
	await expect(row(page, seedId(2))).toHaveCount(1);
});

test('＋ above the list begins a conversation in the folder shown; 新建文件夹 makes one there too', async ({ page }) => {
	seedLibrary([{ id: 'f-here', name: '课题' }]);
	await openChats(page);
	await folderRow(page, 'f-here').click();
	await expect(page.locator('#new-chat')).toHaveAttribute('title', '在「课题」里新建对话');
	const was = shown(page);
	await page.locator('#new-chat').click();
	await expect.poll(() => shown(page)).not.toBe(was);
	const input = page.locator('#chat-view .ai-input .ProseMirror');
	await input.fill('几块 在这里');
	await input.press('Enter');
	const made = list(page).locator('.chat-row[data-in="f-here"]').filter({ hasText: '在这里' });
	await expect(made).toHaveCount(1);
	await expect(made).toHaveClass(/\bactive\b/u);
	// The list stayed in the folder.
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-here');
	const id = (await made.getAttribute('data-chat'))!;
	expect(kept().chats[id]).toMatchObject({ folder: 'f-here' });

	await page.locator('#new-chat-folder').click();
	await page.locator('.chat-folder-name').fill('里面的');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(list(page).locator('.chat-folder-row[data-in="f-here"]')).toHaveText(/里面的/u);
	await expect.poll(() => kept().folders.find((folder) => folder.parent === 'f-here')).toBeTruthy();
});

test('dragged onto a part of the path: up into a folder above, or out to the top', async ({ page }) => {
	const a = seedChat(1, '要往上放的', 1);
	const b = seedChat(2, '要放到最外面的', 2);
	seedLibrary([{ id: 'f-up', name: '上面' }, { id: 'f-down', name: '下面', parent: 'f-up' }], { [a]: { folder: 'f-down' }, [b]: { folder: 'f-down' } });
	await openChats(page);
	await folderRow(page, 'f-up').click();
	await folderRow(page, 'f-down').click();
	await drag(page, row(page, a), crumb(page, 'folder:f-up'));
	await expect.poll(() => kept().chats[a]?.folder).toBe('f-up');
	await expect(row(page, a)).toHaveCount(0);
	await drag(page, row(page, b), crumb(page, 'root'));
	await expect.poll(() => kept().chats[b]?.folder).toBeNull();
	// The folder shown takes nothing from itself: its own part of the path is not a place to drop.
	await crumb(page, 'folder:f-up').click();
	await drag(page, row(page, a), crumb(page, 'folder:f-up'));
	await page.waitForTimeout(300);
	expect(kept().chats[a]?.folder).toBe('f-up');
});

test('held over a folder while dragged, it opens: dropped onto a folder inside it', async ({ page }) => {
	const a = seedChat(1, '要放进深处的', 1);
	seedLibrary([{ id: 'f-out', name: '外层' }, { id: 'f-in', name: '里层', parent: 'f-out' }]);
	await openChats(page);
	await row(page, a).hover();
	await page.mouse.down();
	const start = (await row(page, a).boundingBox())!;
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, { steps: 4 });
	const outer = (await folderRow(page, 'f-out').boundingBox())!;
	await page.mouse.move(outer.x + outer.width / 2, outer.y + outer.height / 2, { steps: 3 });
	// Held there: 外层 opens.
	for (let wait = 0; wait < 8 && (await level(page).getAttribute('data-place')) !== 'folder:f-out'; wait += 1) {
		await page.waitForTimeout(250);
		await page.mouse.move(outer.x + outer.width / 2 + (wait % 2), outer.y + outer.height / 2);
	}
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-out');
	const inner = (await folderRow(page, 'f-in').boundingBox())!;
	await page.mouse.move(inner.x + inner.width / 2, inner.y + inner.height / 2, { steps: 3 });
	await page.mouse.up();
	await expect.poll(() => kept().chats[a]?.folder).toBe('f-in');
});

test('a conversation opened from elsewhere (搜索对话, a link) shows the folder it is in, its row lit', async ({ page }) => {
	const far = seedChat(1, '藏在深处的对话', 3);
	const other = seedChat(2, '另一个文件夹里的', 4);
	seedLibrary([{ id: 'f-a', name: '甲' }, { id: 'f-b', name: '乙', parent: 'f-a' }, { id: 'f-c', name: '丙' }], { [far]: { folder: 'f-b' }, [other]: { folder: 'f-c' } });
	await openChats(page);
	await expect(level(page)).toHaveAttribute('data-place', 'root');

	await page.locator('#search-chats').click();
	await page.locator('#chat-search-input').fill('藏在深处');
	await page.locator('#chat-search-results .chat-search-result').first().click();
	await expect.poll(() => shown(page)).toBe(far);
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-b');
	await expect(crumbs(page).locator('[data-crumb]')).toHaveText(['对话', '甲', '乙']);
	await expect(row(page, far)).toHaveClass(/\bactive\b/u);

	// From the address (a link), in a page of its own.
	const url = new URL(page.url());
	url.searchParams.set('chat', other);
	await page.goto(url.toString());
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-c');
	await expect(row(page, other)).toHaveClass(/\bactive\b/u);
});

test('a level of 2000 conversations: drawn a window at a time, scrolled to its end smoothly', async ({ page }) => {
	const many = 2000;
	// The list as the server gives it, with 2000 more made up (only the list: none of them opened).
	await page.route('**/api/retainnote/conversations', async (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		const response = await route.fetch();
		const body = (await response.json()) as { conversations: object[] };
		const base = Date.now() - 400 * DAY;
		const fake = Array.from({ length: many }, (_, at) => {
			const when = new Date(base - at * 60_000).toISOString();
			return { id: `chat-19990103-${String(at).padStart(6, '0')}`, title: `很多对话 ${at}`, agent: { id: 'pi', name: 'pi' }, created: when, updated: when, state: 'saved', onPage: true };
		});
		await route.fulfill({ response, json: { ...body, conversations: [...body.conversations, ...fake] } });
	});
	await openChats(page);
	const rows = list(page).locator('.chat-row[data-chat^="chat-19990103-"]');
	await expect(rows.first()).toBeVisible();
	// Far fewer drawn than there are.
	expect(await list(page).locator('.chat-row').count()).toBeLessThan(150);
	// As tall as all of them.
	expect(await list(page).evaluate((nav) => nav.scrollHeight)).toBeGreaterThan(many * 32);
	// Scrolled to the end: the oldest there, still only a window of them.
	await list(page).evaluate((nav) => (nav.scrollTop = nav.scrollHeight));
	await expect(list(page).locator(`.chat-row[data-chat="chat-19990103-${String(many - 1).padStart(6, '0')}"]`)).toBeVisible();
	expect(await list(page).locator('.chat-row').count()).toBeLessThan(150);
	// The keys go on through what is not drawn yet.
	await list(page).locator(`.chat-row[data-chat="chat-19990103-${String(many - 1).padStart(6, '0')}"]`).focus();
	await page.keyboard.press('Home');
	await expect(list(page).locator('[data-key="smart:recent"]')).toBeFocused();
	expect(await list(page).evaluate((nav) => nav.scrollTop)).toBeLessThan(100);
});
