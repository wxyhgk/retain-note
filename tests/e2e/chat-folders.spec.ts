import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { chatFilter, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 对话的整理: the left column of AI 问答 keeps a short list (the filter, 要你处理, 置顶, 最近; 「对话管理」 at its foot),
// the folders are made, renamed, pinned, archived and taken out in 对话管理 (chat-manager.spec.ts for the window
// itself). Conversations put in folders by their menu (a small finder of folders), dragged (from the column onto a
// folder pinned there, or onto 对话管理's tree); names typed in place; what the AI filed shown so and undone. Each row
// says the folder it is in (data-in). The conversations are made up, kept in the tests' chats/ (never spoken to here),
// and so is chats/library.json where a test needs it.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990101-';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/**
 * Each test's made-up conversations get ids of their own (`-<round>` after the time): the tests' server keeps the
 * conversations it has read in memory, so a test run again (or another seeding the same number) must not meet the
 * last one's, with its old title and place.
 */
let round = 0;
const seedId = (n: number) => `${SEEDED}${String(n).padStart(6, '0')}-${round}`;

/** A conversation of before, spoken in `days` ago (with pi, or `agent`): its id. */
function seedChat(n: number, title: string, days: number, agent = { id: 'pi', name: 'pi' }): string {
	const id = seedId(n);
	// `days` as hours, ahead of now: newer than what the tests' other files made (the column lists the latest ten).
	const at = new Date(Date.now() + DAY - days * HOUR).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
	return id;
}

type Seeded = { folders?: Array<{ id: string; name: string; parent?: string | null; pinned?: boolean; archived?: boolean; created?: number }>; chats?: Record<string, object> };
function seedLibrary({ folders = [], chats: placed = {} }: Seeded): void {
	writeFileSync(libraryFile(), JSON.stringify({ folders: folders.map((folder) => ({ parent: null, created: Date.now(), ...folder })), chats: placed, digests: {} }));
}

type Kept = { folders: Array<{ id: string; name: string; parent: string | null; pinned?: boolean; archived?: boolean }>; chats: Record<string, { folder?: string | null; pinned?: boolean; archived?: boolean; by?: string }> };
const kept = (): Kept => (existsSync(libraryFile()) ? JSON.parse(readFileSync(libraryFile(), 'utf8')) : { folders: [], chats: {} });
const folderNamed = (name: string) => kept().folders.find((folder) => folder.name === name);

function clean(): void {
	rmSync(libraryFile(), { force: true });
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (id.startsWith(SEEDED)) rmSync(join(chats(), id), { recursive: true, force: true });
}

const list = (page: Page) => page.locator('#chat-list');
const folderRow = (page: Page, name: string) => list(page).locator('.chat-folder-row', { has: page.locator('.chat-folder-title', { hasText: new RegExp(`(^| / )${name}$`, 'u') }) });
/** A conversation shown in the column, by its whole title (another file's 「代码 乙问题」 is not 「乙」). */
const chatRow = (page: Page, title: string) => list(page).locator('.chat-row', { has: page.locator('.chat-row-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
/** The made-up conversations shown (others the tests' server may hold from other files left out). */
const seeded = (page: Page) => list(page).locator(`.chat-row[data-chat^="${SEEDED}"][data-chat$="-${round}"]`);
const head = (page: Page, which: string) => list(page).locator(`[data-head="${which}"]`);

const manager = (page: Page) => page.locator('#chat-manager');
const managed = (page: Page) => page.locator('#cm-list');
const item = (page: Page, key: string) => managed(page).locator(`[data-key="${key}"]`);
const pane = (page: Page, place: string) => manager(page).locator(`[data-pane="${place}"]`);
const itemNamed = (page: Page, title: string) => managed(page).locator('[data-key]', { has: page.locator('.cm-title', { hasText: new RegExp(`^${title}$`, 'u') }) });

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(list(page)).toBeVisible();
}
async function openManager(page: Page, place = 'root'): Promise<void> {
	if (!(await manager(page).isVisible())) await page.locator('#open-chat-manager').click();
	await expect(manager(page)).toBeVisible();
	await pane(page, place).click();
	await expect(managed(page)).toHaveAttribute('data-place', place);
}

/** 对话管理 closed (Escape: those chosen let go of first, then back to the conversation). */
async function closeManager(page: Page): Promise<void> {
	for (let tries = 0; tries < 3 && (await manager(page).isVisible()); tries += 1) await managed(page).press('Escape');
	await expect(manager(page)).toBeHidden();
}

/** Dragged by the mouse, from one line onto another. */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
	await from.hover();
	await page.mouse.down();
	const start = (await from.boundingBox())!;
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, { steps: 4 });
	await to.hover();
	const end = (await to.boundingBox())!;
	await page.mouse.move(end.x + end.width / 2 + 4, end.y + end.height / 2, { steps: 3 });
	await page.mouse.up();
}

/** The conversations the tests' server listed before a test: those made in it (seeded, or by ＋) are deleted after. */
let before = new Set<string>();
const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);

const forget = (request: APIRequestContext, id: string) => request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });

// What other files left in this server: the column is counted here.
test.beforeAll(async ({ request }) => {
	for (const id of await listed(request)) await forget(request, id);
});
test.beforeEach(async ({ request }) => {
	resetFixture();
	clean();
	round = (Date.now() % 1_000_000) + Math.floor(Math.random() * 1000);
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	// Through the server, so it forgets them too (it keeps those it has read in memory), then off the disk.
	for (const id of await listed(request)) if (!before.has(id)) await forget(request, id);
	clean();
});

test('the column: 要你处理, 置顶, 最近 (the latest ten of the rest), each conversation once; 「对话管理」 at the foot with how many', async ({ page }) => {
	const ids = Array.from({ length: 14 }, (_, at) => seedChat(at + 1, `第 ${at + 1} 个`, at + 1));
	seedLibrary({ folders: [{ id: 'f-p', name: '常看的', pinned: true }, { id: 'f-q', name: '不置顶的' }], chats: { [ids[5]!]: { pinned: true }, [ids[1]!]: { folder: 'f-q' } } });
	await openChats(page);
	await expect(head(page, 'pinned')).toBeVisible();
	await expect(folderRow(page, '常看的')).toHaveAttribute('data-pinned', 'true');
	await expect(head(page, 'topics')).toBeVisible();
	await expect(folderRow(page, '不置顶的')).toHaveAttribute('data-section', 'topics');
	await expect(folderRow(page, '不置顶的')).not.toHaveAttribute('data-pinned');
	await expect(list(page).locator(`.chat-row[data-chat="${ids[5]}"]`)).toHaveCount(1);
	// 最近: from every folder, but only ten, and not the pinned one again.
	const recent = await list(page).locator('.chat-row').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.chat));
	expect(recent.filter((id) => id === ids[5])).toHaveLength(1);
	expect(recent).toContain(ids[1]);
	expect(await list(page).locator('.chat-row').count()).toBeLessThanOrEqual(11 + 2);
	expect(recent).not.toContain(ids[13]);
	await expect(page.locator('#open-chat-manager .chat-manager-count')).toHaveText(/\d+/u);
	// Folders open in place, without replacing the list by a breadcrumb path.
	await expect(page.locator('.chat-crumbs')).toHaveCount(0);
});

test('folders made in 对话管理 (and inside one from its menu), renamed in place; conversations moved by 移到… (found by path, a new folder, out again)', async ({ page }) => {
	const first = seedChat(1, '密度矩阵怎么收敛', 2);
	seedChat(2, 'OCR 模型对比', 3);
	await openChats(page);
	await openManager(page);

	// 新建文件夹: its name typed in place, here (at the top).
	await page.locator('#cm-new-folder').click();
	await manager(page).locator('.cm-folder-name').fill('课题');
	await manager(page).locator('.cm-folder-name').press('Enter');
	await expect.poll(() => folderNamed('课题')?.parent).toBeNull();
	const top = folderNamed('课题')!.id;
	await expect(item(page, `folder:${top}`)).toBeVisible();

	// Inside it: opened, 新建文件夹 there; Escape gives one up.
	await item(page, `folder:${top}`).dblclick();
	await expect(managed(page)).toHaveAttribute('data-place', `folder:${top}`);
	await page.locator('#cm-new-folder').click();
	await manager(page).locator('.cm-folder-name').fill('不要的');
	await manager(page).locator('.cm-folder-name').press('Escape');
	await expect(manager(page).locator('.cm-folder-name')).toHaveCount(0);
	await expect(managed(page).locator('.cm-empty')).toContainText('空文件夹');
	await page.locator('#cm-new-folder').click();
	await manager(page).locator('.cm-folder-name').fill('HF 推导');
	await manager(page).locator('.cm-folder-name').press('Enter');
	await expect.poll(() => folderNamed('HF 推导')?.parent).toBe(top);
	expect(folderNamed('不要的')).toBeUndefined();

	// 重命名 from its menu: in place.
	const hfId = folderNamed('HF 推导')!.id;
	await item(page, `folder:${hfId}`).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名' }).click();
	await expect(managed(page).locator('.cm-name')).toHaveValue('HF 推导');
	await managed(page).locator('.cm-name').fill('HF 推导笔记');
	await managed(page).locator('.cm-name').press('Enter');
	await expect.poll(() => Boolean(folderNamed('HF 推导笔记'))).toBe(true);
	await closeManager(page);

	// 移到… from the column: found by its path, put in it.
	await chatRow(page, '密度矩阵怎么收敛').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	const picker = page.locator('#chat-folder-picker');
	await expect(picker).toBeVisible();
	await expect(picker.getByRole('option')).toHaveCount(2);
	await picker.getByRole('textbox').fill('课题 hf');
	await expect(picker.locator('[data-folder]')).toHaveText(['课题 / HF 推导笔记']);
	await expect(picker.getByRole('option').last()).toHaveText('新建文件夹「课题 hf」');
	await picker.getByRole('textbox').press('Enter');
	await expect(picker).toBeHidden();
	await expect.poll(() => kept().chats[first]?.folder).toBe(hfId);
	expect(kept().chats[first]?.by).toBe('you');
	// Still in 最近 (from every folder).
	await expect(chatRow(page, '密度矩阵怎么收敛')).toHaveCount(1);
	await expect(chatRow(page, '密度矩阵怎么收敛')).toHaveAttribute('data-in', hfId);

	// A new folder from the words typed; 移出文件夹 back out of it.
	await chatRow(page, 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('textbox').fill('OCR 调研');
	await picker.getByRole('option', { name: '新建文件夹「OCR 调研」' }).click();
	await expect.poll(() => kept().chats[seedId(2)]?.folder).toBe(folderNamed('OCR 调研')?.id);
	await chatRow(page, 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('option', { name: '移出文件夹' }).click();
	await expect.poll(() => kept().chats[seedId(2)]?.folder ?? null).toBeNull();
	// Counted all the way down in 对话管理's tree.
	await openManager(page);
	await expect(pane(page, `folder:${top}`).locator('.cm-pane-count')).toHaveText('1');
});

test('dragged from the column: onto a folder pinned there, onto a folder of 对话管理’s tree; onto 最近 (which takes nothing) nothing happens', async ({ page }) => {
	const ids = [seedChat(1, '甲', 1), seedChat(2, '乙', 2)];
	seedLibrary({ folders: [{ id: 'f-a', name: '课题', pinned: true }, { id: 'f-b', name: '杂项' }] });
	await openChats(page);
	await drag(page, chatRow(page, '甲'), folderRow(page, '课题'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBe('f-a');
	await expect(chatRow(page, '甲')).toHaveAttribute('data-in', 'f-a');

	await openManager(page);
	await drag(page, chatRow(page, '乙'), pane(page, 'folder:f-b'));
	await expect.poll(() => kept().chats[ids[1]!]?.folder).toBe('f-b');
	await drag(page, chatRow(page, '甲'), pane(page, 'recent'));
	await page.waitForTimeout(300);
	expect(kept().chats[ids[0]!]?.folder).toBe('f-a');
	expect(kept().chats[ids[0]!]?.archived ?? false).toBe(false);
});

test('pinned and archived (conversations and folders), back again; an archived folder gone into from 已归档; a folder deleted: what was in it goes up, nothing deleted', async ({ page }) => {
	const [a, b, c] = [seedChat(1, '常看的对话', 1), seedChat(2, '收起来的对话', 2), seedChat(3, '课题里的对话', 3)];
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-sub', name: '推导', parent: 'f-top' }, { id: 'f-other', name: '杂项' }], chats: { [c]: { folder: 'f-sub' } } });
	await openChats(page);
	await expect(head(page, 'pinned')).toHaveCount(0);

	// 置顶: under 置顶 in the column.
	await chatRow(page, '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(chatRow(page, '常看的对话')).toHaveAttribute('data-pinned', 'true');
	const keys = () => list(page).locator('[data-key], [data-head]').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.key ?? `head:${(row as HTMLElement).dataset.head}`));
	await expect.poll(async () => (await keys()).indexOf(`chat:${a}`) < (await keys()).indexOf('head:recent')).toBe(true);
	await chatRow(page, '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消置顶' }).click();
	await expect(chatRow(page, '常看的对话')).not.toHaveAttribute('data-pinned');
	expect(kept().chats[a]?.pinned).toBe(false);

	// A folder pinned from 对话管理: in the column, under 置顶.
	await openManager(page);
	await item(page, 'folder:f-other').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(folderRow(page, '杂项')).toHaveAttribute('data-pinned', 'true');

	// 归档 from the column: gone from it; in 已归档, its count; 取消归档 there.
	await chatRow(page, '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(chatRow(page, '收起来的对话')).toHaveCount(0);
	await expect(pane(page, 'archived').locator('.cm-pane-count')).toHaveText('1');
	await openManager(page, 'archived');
	await itemNamed(page, '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(itemNamed(page, '收起来的对话')).toHaveCount(0);
	await expect(managed(page).locator('.cm-empty')).toContainText('没有归档的对话');
	expect(kept().chats[b]?.archived).toBe(false);
	await expect(chatRow(page, '收起来的对话')).toHaveCount(1);
	// Dragged onto 已归档 in the tree.
	await drag(page, chatRow(page, '常看的对话'), pane(page, 'archived'));
	await expect.poll(() => kept().chats[a]?.archived).toBe(true);
	await expect(chatRow(page, '常看的对话')).toHaveCount(0);

	// A folder archived: with what is in it; gone into from 已归档; ← goes up to 已归档.
	await openManager(page);
	await item(page, 'folder:f-top').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(item(page, 'folder:f-top')).toHaveCount(0);
	await expect(pane(page, 'folder:f-top')).toHaveCount(0);
	await openManager(page, 'archived');
	await item(page, 'folder:f-top').dblclick();
	await item(page, 'folder:f-sub').dblclick();
	await expect(item(page, `chat:${c}`)).toBeVisible();
	await expect(manager(page).locator('.cm-crumbs [data-crumb]')).toHaveText(['对话', '课题', '推导']);
	await managed(page).focus();
	await page.keyboard.press('ArrowLeft');
	await expect(managed(page)).toHaveAttribute('data-place', 'folder:f-top');
	await page.keyboard.press('ArrowLeft');
	await expect(managed(page)).toHaveAttribute('data-place', 'archived');
	await item(page, 'folder:f-top').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(item(page, 'folder:f-top')).toHaveCount(0);
	await expect(pane(page, 'folder:f-top')).toBeVisible();

	// 删除文件夹 (asked, saying nothing is deleted): what was in it goes up.
	await openManager(page, 'folder:f-top');
	page.once('dialog', (dialog) => {
		expect(dialog.message()).toContain('不会删掉任何对话');
		void dialog.accept();
	});
	await item(page, 'folder:f-sub').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除文件夹' }).click();
	await expect(item(page, 'folder:f-sub')).toHaveCount(0);
	await expect.poll(() => kept().chats[c]?.folder).toBe('f-top');
	expect(existsSync(join(chats(), c))).toBe(true);
	await expect(item(page, `chat:${c}`)).toBeVisible();
});

test('the filter in the column: conversations by title (or pinyin) or their folder’s path, with the path; a folder found opens 对话管理 there; cleared; Enter opens the first; many found: 「全部 N 个结果」', async ({ page }) => {
	seedChat(1, '密度矩阵', 2);
	const scf = seedChat(2, 'SCF 不收敛', 3);
	seedChat(3, '别的事', 4);
	for (let at = 0; at < 32; at += 1) seedChat(10 + at, `项目记录 ${at}`, 5 + at / 100);
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-hf', name: 'HF 推导', parent: 'f-top' }, { id: 'f-x', name: '杂项' }], chats: { [scf]: { folder: 'f-hf' } } });
	await openChats(page);
	const filter = await chatFilter(page);

	await filter.fill('hf');
	await expect(list(page).locator('.chat-short')).toHaveAttribute('data-place', 'found');
	await expect(list(page).locator('.chat-found .chat-folder-row .chat-folder-title')).toHaveText(['课题 / HF 推导']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['SCF 不收敛']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-folder')).toHaveText(['课题 / HF 推导']);
	await filter.fill('mdjz');
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['密度矩阵']);
	await filter.fill('没有这种');
	await expect(list(page)).toContainText('没有找到');
	await expect(list(page).locator('[data-more="deep"]')).toContainText('在对话内容里搜「没有这种」');
	await filter.press('Escape');
	await expect(filter).toHaveValue('');
	await expect(head(page, 'recent')).toBeVisible();

	// A folder found: 对话管理 there.
	await filter.fill('推导');
	await list(page).locator('.chat-found .chat-folder-row[data-folder="f-hf"]').click();
	await expect(managed(page)).toHaveAttribute('data-place', 'folder:f-hf');
	await closeManager(page);

	// Many found: thirty listed, the rest in 对话管理 (the words found there).
	await filter.fill('项目记录');
	await expect(seeded(page)).toHaveCount(30);
	await list(page).locator('[data-more="found"]').click();
	await expect(page.locator('#cm-search')).toHaveValue('项目记录');
	await expect(managed(page).locator(`[data-key^="chat:${SEEDED}"]`)).toHaveCount(32);
	await closeManager(page);

	// Enter opens the first found.
	await filter.fill('SCF');
	await filter.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(scf);
});

test('the keys in the column: ↓ from the filter into the list, ↑↓ through the rows, Enter opens; F2 and a double-click rename a conversation in place', async ({ page }) => {
	seedChat(2, '第一个', 2);
	seedChat(3, '第二个', 3);
	await openChats(page);
	const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? null);

	await (await chatFilter(page)).press('ArrowDown');
	await expect.poll(focused).not.toBeNull();
	for (let step = 0, at = await focused(); step < 30 && at !== `chat:${seedId(2)}`; step += 1) {
		await page.keyboard.press('ArrowDown');
		await expect.poll(focused).not.toBe(at);
		at = await focused();
	}
	await expect.poll(focused).toBe(`chat:${seedId(2)}`);
	await page.keyboard.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(seedId(2));
	await expect(list(page).locator('.chat-row.active')).toHaveAttribute('data-chat', seedId(2));

	// F2: its name typed in place; Escape gives it up, Enter keeps it.
	await chatRow(page, '第二个').locator('button[data-key]').focus();
	await page.keyboard.press('F2');
	const name = list(page).locator('.chat-row-rename');
	await expect(name).toHaveValue('第二个');
	await name.fill('不要这个名字');
	await name.press('Escape');
	await expect(name).toHaveCount(0);
	await expect(chatRow(page, '第二个')).toHaveCount(1);
	await chatRow(page, '第二个').dblclick();
	await name.fill('改过的名字');
	await name.press('Enter');
	await expect(chatRow(page, '改过的名字')).toHaveCount(1);
	await expect.poll(() => readFileSync(join(chats(), seedId(3), 'index.md'), 'utf8')).toContain('改过的名字');
});

test('a conversation the AI filed: marked 「AI 放的」; 撤销 AI 的归类 puts it back where it was, the author’s from then on', async ({ page }) => {
	const filed = seedChat(1, 'AI 归好的对话', 2);
	seedLibrary({ folders: [{ id: 'f-ai', name: 'AI 建的' }, { id: 'f-mine', name: '我的' }], chats: { [filed]: { folder: 'f-ai', by: 'ai', was: { folder: 'f-mine', archived: false }, at: Date.now() } } });
	await openChats(page);
	const row = list(page).locator(`.chat-row[data-chat="${filed}"]`);
	await expect(row).toHaveAttribute('data-in', 'f-ai');
	await expect(row.locator('.chat-row-ai')).toHaveText('AI 放的');

	await row.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '撤销 AI 的归类' }).click();
	await expect(row).toHaveAttribute('data-in', 'f-mine');
	await expect(row.locator('.chat-row-ai')).toHaveCount(0);
	expect(kept().chats[filed]).toMatchObject({ folder: 'f-mine', by: 'you' });
	// Not offered again.
	await row.click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '移到…' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '撤销 AI 的归类' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	// Filed by the AI again meanwhile (the file changed by another hand): read anew.
	seedLibrary({ folders: [{ id: 'f-ai', name: 'AI 建的' }, { id: 'f-mine', name: '我的' }], chats: { [filed]: { folder: 'f-ai', by: 'ai', was: { folder: 'f-mine', archived: false }, at: Date.now() } } });
	await page.reload();
	await expect(row.locator('.chat-row-ai')).toHaveCount(1);
});

test('先问我: where the AI would put a conversation, under it; 放进 puts it there (a new folder made), 不用 takes the question away', async ({ page }) => {
	const one = seedChat(91, '要放进去的', 1);
	const two = seedChat(92, '不想放的', 1);
	seedLibrary({
		folders: [{ id: 'f-hf', name: 'HF 推导' }],
		chats: { [one]: { suggest: { newFolder: { name: 'OCR 调研', parent: null }, why: '讲的是 OCR 模型', at: Date.now() } }, [two]: { suggest: { folder: 'f-hf', why: '讲 HF', at: Date.now() } } },
	});
	await openChats(page);
	// The question under a conversation's line.
	const asked = (id: string) => list(page).locator(`.chat-row[data-chat="${id}"] .chat-row-suggest`);
	await expect(asked(one)).toContainText('放进 新文件夹「OCR 调研」？');
	await expect(asked(two)).toContainText('放进 HF 推导？');
	await asked(one).locator('.chat-suggest-accept').click();
	await expect.poll(() => folderNamed('OCR 调研')?.id ?? null).not.toBeNull();
	await expect.poll(() => kept().chats[one]?.folder).toBe(folderNamed('OCR 调研')!.id);
	// Not opened by answering.
	expect(new URL(page.url()).searchParams.get('chat')).not.toBe(one);
	await asked(two).locator('.chat-suggest-dismiss').click();
	await expect(list(page).locator('.chat-row-suggest')).toHaveCount(0);
	expect(kept().chats[two]?.folder ?? null).toBeNull();
});

test('在这里新建对话 from a folder’s menu: a new conversation, in it once something is said', async ({ page }) => {
	seedLibrary({ folders: [{ id: 'f-new', name: '课题' }] });
	await openChats(page);
	await openManager(page);
	await item(page, 'folder:f-new').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在这里新建对话' }).click();
	await expect(manager(page)).toBeHidden();
	const input = page.locator('#chat-view .ai-input .ProseMirror');
	await input.fill('几块 文件夹里的');
	await input.press('Enter');
	const inside = list(page).locator('.chat-row[data-in="f-new"]').filter({ hasText: '文件夹里的' });
	await expect(inside).toHaveCount(1);
	await expect(inside).toHaveClass(/\bactive\b/u);
	const id = (await inside.getAttribute('data-chat'))!;
	expect(kept().chats[id]).toMatchObject({ folder: 'f-new', by: 'you' });
	// Taken away again: the next tests' list as it was (deleted once 撤销 under the list is gone).
	await inside.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除这个对话' }).click();
	await expect(inside).toHaveCount(0);
	await expect(page.locator('.chat-undo')).toHaveCount(0, { timeout: 15_000 });
	// Deleted while its answer was still coming: what it said as it stopped does not bring it back.
	await page.waitForTimeout(1500);
	await page.reload();
	await expect(list(page).locator('.chat-row', { hasText: '文件夹里的' })).toHaveCount(0);
	expect(existsSync(join(chats(), id))).toBe(false);
});

test('each conversation’s line begins with its AI’s logo (after Vibex’s list): small, in their own colours, the AI’s name on hover; one without a logo, its first letter', async ({ page }) => {
	const claude = seedChat(1, '和 Claude 说的', 1, { id: 'claude', name: 'Claude' });
	const codex = seedChat(2, '和 Codex 说的', 2, { id: 'codex', name: 'Codex' });
	const other = seedChat(3, '和自己加的 AI 说的', 3, { id: 'my-helper', name: 'helper' });
	await openChats(page);
	const logo = (id: string) => list(page).locator(`.chat-row[data-chat="${id}"] .chat-row-agent`);
	await expect(logo(claude)).toHaveAttribute('title', 'Claude');
	await expect(logo(claude)).toHaveAttribute('aria-label', 'Claude');
	// Its own image (a file, or inlined as data: its <title> then).
	await expect(logo(claude).locator('img')).toHaveAttribute('src', /claude-code\.svg|%3ctitle%3eClaude%20Code%3c/u);
	await expect(logo(codex)).toHaveAttribute('title', 'Codex');
	await expect(logo(codex).locator('img')).toHaveAttribute('src', /codex\.svg|%3ctitle%3eCodex%3c/u);
	await expect(logo(other)).toHaveAttribute('title', 'helper');
	await expect(logo(other)).toHaveText('H');
	// Before the title, as tall as the words (14px), grey; the title itself as it was.
	for (const id of [claude, codex]) {
		const box = (await logo(id).boundingBox())!;
		expect([Math.round(box.width), Math.round(box.height)]).toEqual([14, 14]);
		// Read together (two reads apart would see it move between them).
		const gap = () => list(page).locator(`.chat-row[data-chat="${id}"]`).evaluate((row) => row.querySelector('.chat-row-title')!.getBoundingClientRect().left - row.querySelector('.chat-row-agent')!.getBoundingClientRect().right);
		await expect.poll(gap).toBeGreaterThanOrEqual(0);
		await expect(logo(id)).toHaveCSS('filter', 'none');
	}
	await expect(chatRow(page, '和 Codex 说的')).toHaveCount(1);
	// The keys go through the lines as before: ↓ from the filter, then on.
	await (await chatFilter(page)).fill('说的');
	await page.locator('#chat-filter').press('ArrowDown');
	await expect(list(page).locator('.chat-row:focus-within .chat-row-agent')).toHaveCount(1);
	// The one opened, and the others: all in their own colours (logos not made grey).
	await (await chatFilter(page)).fill('');
	await list(page).locator(`.chat-row[data-chat="${claude}"]`).click();
	await expect(list(page).locator(`.chat-row[data-chat="${claude}"]`)).toHaveClass(/\bactive\b/u);
	// The field left empty by that press: away, the press not missed.
	await expect(page.locator('#chat-filter')).toHaveCount(0);
	await expect(logo(claude)).toHaveCSS('filter', 'none');
	await expect(logo(codex)).toHaveCSS('filter', 'none');
});

test('opened, the others stay where they are: a conversation clicked does not go up the list (nor once the page is loaded again)', async ({ page }) => {
	seedChat(1, '前天的', 2);
	seedChat(2, '大前天的', 3);
	seedChat(3, '四天前的', 4);
	await openChats(page);
	const order = () => seeded(page).locator('.chat-row-title');
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
	await chatRow(page, '四天前的').click();
	await expect(chatRow(page, '四天前的')).toHaveClass(/\bactive\b/u);
	// Its agent woken, its model chosen again, saved: none of it is speaking in it.
	await page.waitForTimeout(1500);
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
	await chatRow(page, '大前天的').click();
	await page.waitForTimeout(1500);
	await page.reload();
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
});
