import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 对话的整理 in the left column of AI 问答, a folder browser (as Finder's): one place at a time — the top (最近,
// 要你处理, 已归档, what is pinned, the folders, the conversations in none) or a folder — and the path to it above.
// Conversations put in folders by their menu (a small finder of folders), dragged (onto a folder or a part of the
// path), several at once; the filter at the top; the keys; names typed in place; what the AI filed shown so and undone.
// Each row says the folder it is in (data-in). The conversations are made up, kept in the tests' chats/ (never spoken
// to here), and so is chats/library.json where a test needs it.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990101-';
const DAY = 24 * 60 * 60 * 1000;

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
	const at = new Date(Date.now() - days * DAY).toISOString();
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
/** A conversation shown in the list, by its whole title (another file's 「代码 乙问题」 is not 「乙」). */
const chatRow = (page: Page, title: string) => list(page).locator('.chat-row', { has: page.locator('.chat-row-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
const inFolder = (page: Page, id: string) => list(page).locator(`.chat-row[data-in="${id}"]`);
const chosen = (page: Page) => list(page).locator(`.chat-row.is-chosen[data-chat^="${SEEDED}"]`);
/** The made-up conversations shown (others the tests' server may hold from other files left out). */
const seeded = (page: Page) => list(page).locator(`.chat-row[data-chat^="${SEEDED}"]`);
/** The place shown: `root`, `folder:<id>`, `recent`, `attention`, `archived`. */
const level = (page: Page) => list(page).locator('.chat-level');
const crumb = (page: Page, place: string) => page.locator(`.chat-crumbs [data-crumb="${place}"]`);
const smart = (page: Page, which: string) => list(page).locator(`[data-smart="${which}"]`);

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	await expect(list(page)).toBeVisible();
}

/** Dragged by the mouse, from one line onto another (a place shown only while something is dragged too). */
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

test.beforeEach(async ({ request }) => {
	resetFixture();
	clean();
	round = (Date.now() % 1_000_000) + Math.floor(Math.random() * 1000);
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	// Through the server, so it forgets them too (it keeps those it has read in memory), then off the disk.
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
	clean();
});

test('folders made from the path’s 新建文件夹 and a folder’s menu (inside it), renamed in place; conversations moved by 移到… (found by path, a new folder, out again)', async ({ page }) => {
	const first = seedChat(1, '密度矩阵怎么收敛', 2);
	seedChat(2, 'OCR 模型对比', 3);
	await openChats(page);
	await expect(level(page)).toHaveAttribute('data-place', 'root');
	await expect(chatRow(page, '密度矩阵怎么收敛')).toHaveCount(1);

	// 新建文件夹 above the list: its name typed in place, here (at the top).
	await page.locator('#new-chat-folder').click();
	await page.locator('.chat-folder-name').fill('课题');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, '课题')).toHaveCount(1);
	await expect.poll(() => folderNamed('课题')?.parent).toBeNull();
	const top = folderNamed('课题')!.id;

	// 新建子文件夹 from its menu: gone into, named there; Escape gives one up.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '新建子文件夹' }).click();
	await expect(level(page)).toHaveAttribute('data-place', `folder:${top}`);
	await page.locator('.chat-folder-name').fill('不要的');
	await page.locator('.chat-folder-name').press('Escape');
	await expect(page.locator('.chat-folder-name')).toHaveCount(0);
	await expect(list(page).locator('.chat-folder-empty')).toHaveText('空的：把对话拖进来');
	await page.locator('#new-chat-folder').click();
	await page.locator('.chat-folder-name').fill('HF 推导');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导')).toHaveAttribute('data-in', top);
	await expect.poll(() => folderNamed('HF 推导')?.parent).toBe(top);
	expect(folderNamed('不要的')).toBeUndefined();

	// 重命名: in place.
	await folderRow(page, 'HF 推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名' }).click();
	await expect(page.locator('.chat-folder-name')).toHaveValue('HF 推导');
	await page.locator('.chat-folder-name').fill('HF 推导笔记');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导笔记')).toHaveCount(1);
	await expect.poll(() => Boolean(folderNamed('HF 推导笔记'))).toBe(true);

	// 移到… (back at the top): found by its path, put in it; listed there, not at the top any more.
	await crumb(page, 'root').click();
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
	const hf = folderNamed('HF 推导笔记')!.id;
	await expect.poll(() => kept().chats[first]?.folder).toBe(hf);
	await expect(chatRow(page, '密度矩阵怎么收敛')).toHaveCount(0);
	// Counted all the way down.
	await expect(folderRow(page, '课题').locator('.chat-folder-count')).toHaveText('1');
	await folderRow(page, '课题').click();
	await folderRow(page, 'HF 推导笔记').click();
	await expect(inFolder(page, hf)).toHaveAttribute('data-chat', first);
	expect(kept().chats[first]?.by).toBe('you');

	// A new folder from the words typed; 移出文件夹 back out of it.
	await crumb(page, 'root').click();
	await chatRow(page, 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('textbox').fill('OCR 调研');
	await picker.getByRole('option', { name: '新建文件夹「OCR 调研」' }).click();
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveText('1');
	await expect(seeded(page)).toHaveCount(0);
	await folderRow(page, 'OCR 调研').click();
	await inFolder(page, folderNamed('OCR 调研')!.id).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('option', { name: '移出文件夹' }).click();
	await expect(list(page).locator('.chat-folder-empty')).toHaveText('空的：把对话拖进来');
	await crumb(page, 'root').click();
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveCount(0);
	await expect(chatRow(page, 'OCR 模型对比')).toHaveCount(1);
});

test('dragged: into a folder and out onto the path’s 对话, a folder into another and back to the top, nonsense refused; several chosen with ⌘ and ⇧ moved together, by dragging and by 移到…', async ({ page }) => {
	const ids = [seedChat(1, '甲', 1), seedChat(2, '乙', 2), seedChat(3, '丙', 3), seedChat(4, '丁', 4)];
	seedLibrary({ folders: [{ id: 'f-a', name: '课题' }, { id: 'f-b', name: '杂项' }] });
	await openChats(page);

	await drag(page, chatRow(page, '甲'), folderRow(page, '课题'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBe('f-a');
	await expect(chatRow(page, '甲')).toHaveCount(0);
	await folderRow(page, '课题').click();
	await expect(inFolder(page, 'f-a')).toHaveText(/甲/u);
	// Out again, onto 对话 in the path.
	await drag(page, inFolder(page, 'f-a'), crumb(page, 'root'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBeNull();
	await expect(inFolder(page, 'f-a')).toHaveCount(0);
	await crumb(page, 'root').click();
	await expect(chatRow(page, '甲')).toHaveCount(1);

	// A folder into another: nested; back to the top onto 对话.
	await drag(page, folderRow(page, '杂项'), folderRow(page, '课题'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBe('f-a');
	await expect(folderRow(page, '杂项')).toHaveCount(0);
	await folderRow(page, '课题').click();
	await expect(folderRow(page, '杂项')).toHaveAttribute('data-in', 'f-a');
	await drag(page, folderRow(page, '杂项'), crumb(page, 'root'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBeNull();
	await crumb(page, 'root').click();
	await expect(folderRow(page, '杂项')).not.toHaveAttribute('data-in');
	// Onto 最近 (it takes nothing): nothing happens.
	await drag(page, chatRow(page, '乙'), smart(page, 'recent'));
	await page.waitForTimeout(300);
	expect(kept().chats[ids[1]!]?.folder ?? null).toBeNull();
	expect(kept().chats[ids[1]!]?.archived ?? false).toBe(false);

	// ⌘-click two, dragged together into 杂项.
	await chatRow(page, '乙').click({ modifiers: ['ControlOrMeta'] });
	await chatRow(page, '丙').click({ modifiers: ['ControlOrMeta'] });
	await expect(chosen(page)).toHaveCount(2);
	await drag(page, chatRow(page, '丙'), folderRow(page, '杂项'));
	await expect.poll(() => [kept().chats[ids[1]!]?.folder, kept().chats[ids[2]!]?.folder]).toEqual(['f-b', 'f-b']);
	await expect(chosen(page)).toHaveCount(0);

	// In 杂项: ⌘ then ⇧, 移到… for them, out of any folder.
	await folderRow(page, '杂项').click();
	await expect(inFolder(page, 'f-b')).toHaveCount(2);
	await chatRow(page, '乙').click({ modifiers: ['ControlOrMeta'] });
	await chatRow(page, '丙').click({ modifiers: ['Shift'] });
	await expect(chosen(page)).toHaveCount(2);
	await chatRow(page, '丙').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…（2 个）' }).click();
	await page.locator('#chat-folder-picker').getByRole('option', { name: '移出文件夹' }).click();
	await expect.poll(() => ids.map((id) => kept().chats[id]?.folder ?? null)).toEqual([null, null, null, null]);
	// ⇧ from one to another as listed.
	await crumb(page, 'root').click();
	await expect(seeded(page)).toHaveCount(4);
	await chatRow(page, '甲').click({ modifiers: ['ControlOrMeta'] });
	await chatRow(page, '丁').click({ modifiers: ['Shift'] });
	await expect(chosen(page)).toHaveCount(4);
	// Escape lets go of those chosen.
	await chatRow(page, '丁').press('Escape');
	await expect(chosen(page)).toHaveCount(0);
});

test('pinned and archived (conversations and folders, by their menu and dragged), back again; a folder deleted: what was in it goes up, nothing deleted', async ({ page }) => {
	const [a, b, c] = [seedChat(1, '常看的对话', 1), seedChat(2, '收起来的对话', 2), seedChat(3, '课题里的对话', 3)];
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-sub', name: '推导', parent: 'f-top' }, { id: 'f-other', name: '杂项' }], chats: { [c]: { folder: 'f-sub' } } });
	await openChats(page);
	await expect(smart(page, 'archived').locator('.chat-smart-count')).toHaveCount(0);

	// 置顶: at the top with what is pinned, before the folders.
	await chatRow(page, '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(chatRow(page, '常看的对话')).toHaveAttribute('data-pinned', 'true');
	const keys = () => level(page).locator('[data-key]').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.key));
	await expect.poll(async () => (await keys()).indexOf(`chat:${a}`) < (await keys()).indexOf('folder:f-top')).toBe(true);
	// One in a folder pinned: at the top (where it is beside it), and first in its folder.
	await folderRow(page, '课题').click();
	await folderRow(page, '推导').click();
	await chatRow(page, '课题里的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(chatRow(page, '课题里的对话')).toHaveAttribute('data-pinned', 'true');
	await crumb(page, 'root').click();
	await expect(chatRow(page, '课题里的对话').locator('.chat-row-folder')).toHaveText('课题 / 推导');
	await chatRow(page, '课题里的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消置顶' }).click();
	await expect(chatRow(page, '课题里的对话')).toHaveCount(0);
	await chatRow(page, '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消置顶' }).click();
	await expect(chatRow(page, '常看的对话')).not.toHaveAttribute('data-pinned');
	expect(kept().chats[a]?.pinned).toBe(false);
	// A folder pinned: with what is pinned, not again among the folders.
	await folderRow(page, '杂项').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(folderRow(page, '杂项')).toHaveAttribute('data-pinned', 'true');
	await expect(folderRow(page, '杂项')).toHaveCount(1);

	// 归档: gone from the top; 已归档 there, its count shown; 取消归档 there.
	await chatRow(page, '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(chatRow(page, '收起来的对话')).toHaveCount(0);
	await expect(smart(page, 'archived').locator('.chat-smart-count')).toHaveText('1');
	await smart(page, 'archived').click();
	await expect(level(page)).toHaveAttribute('data-place', 'archived');
	await expect(crumb(page, 'archived')).toHaveText('已归档');
	await chatRow(page, '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(chatRow(page, '收起来的对话')).toHaveCount(0);
	await expect(list(page).locator('.chat-place-empty')).toHaveText('没有归档的对话');
	expect(kept().chats[b]?.archived).toBe(false);
	await crumb(page, 'root').click();
	await expect(smart(page, 'archived').locator('.chat-smart-count')).toHaveCount(0);
	// Dragged onto 已归档 (there though nothing is archived).
	await drag(page, chatRow(page, '常看的对话'), smart(page, 'archived'));
	await expect.poll(() => kept().chats[a]?.archived).toBe(true);
	await expect(chatRow(page, '常看的对话')).toHaveCount(0);
	// A folder archived: with what is in it; gone into from 已归档.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(folderRow(page, '课题')).toHaveCount(0);
	await smart(page, 'archived').click();
	await folderRow(page, '课题').click();
	await folderRow(page, '推导').click();
	await expect(inFolder(page, 'f-sub')).toHaveText(/课题里的对话/u);
	await expect(page.locator('.chat-crumbs [data-crumb]')).toHaveText(['对话', '课题', '推导']);
	// ← goes up: to 课题, then to 已归档 (where an archived folder is).
	await level(page).locator('[data-key]').first().press('ArrowLeft');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-top');
	await folderRow(page, '推导').press('ArrowLeft');
	await expect(level(page)).toHaveAttribute('data-place', 'archived');
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(folderRow(page, '课题')).toHaveCount(0);
	await crumb(page, 'root').click();
	await expect(folderRow(page, '课题')).toHaveCount(1);

	// 删除文件夹 (asked, saying nothing is deleted): what was in it goes up.
	await folderRow(page, '课题').click();
	page.once('dialog', (dialog) => {
		expect(dialog.message()).toContain('不会删掉任何对话');
		void dialog.accept();
	});
	await folderRow(page, '推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除文件夹' }).click();
	await expect(folderRow(page, '推导')).toHaveCount(0);
	await expect.poll(() => kept().chats[c]?.folder).toBe('f-top');
	expect(existsSync(join(chats(), c))).toBe(true);
	await expect(inFolder(page, 'f-top')).toHaveText(/课题里的对话/u);
	await crumb(page, 'root').click();
	await expect(folderRow(page, '课题').locator('.chat-folder-count')).toHaveText('1');
});

test('nothing folded away: a level lists all it holds, old ones too; 最近 the latest of every folder, with where each is; the place kept once reloaded', async ({ page }) => {
	const fresh = seedChat(1, '这周的', 2);
	const older = seedChat(3, '两个月前的', 60);
	seedChat(5, '没归类的', 3);
	seedChat(7, '很久没归类的', 45);
	const long = Date.now() - 100 * DAY;
	seedLibrary({ folders: [{ id: 'f-live', name: '在做的', created: long }, { id: 'f-quiet', name: '放下的', created: long }], chats: { [fresh]: { folder: 'f-live' }, [older]: { folder: 'f-live' } } });
	await openChats(page);

	// Every folder at the top (none folded into 其他文件夹), the one used last first; every conversation in none.
	await expect(list(page).locator('.chat-folder-row .chat-folder-title')).toHaveText(['在做的', '放下的']);
	await expect(seeded(page).locator('.chat-row-title')).toHaveText(['没归类的', '很久没归类的']);
	await expect(list(page).locator('.chat-earlier, .chat-quiet')).toHaveCount(0);

	// 最近: from every folder, where each is beside it.
	await smart(page, 'recent').click();
	await expect(level(page)).toHaveAttribute('data-place', 'recent');
	await expect(seeded(page).locator('.chat-row-title')).toHaveText(['这周的', '没归类的', '很久没归类的', '两个月前的']);
	await expect(chatRow(page, '这周的').locator('.chat-row-folder')).toHaveText('在做的');

	// A folder: all of it, newest first.
	await crumb(page, 'root').click();
	await folderRow(page, '在做的').click();
	await expect(inFolder(page, 'f-live').locator('.chat-row-title')).toHaveText(['这周的', '两个月前的']);

	// Kept so once reloaded.
	await page.reload();
	await expect(list(page)).toBeVisible();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-live');
	await expect(page.locator('.chat-crumbs [data-crumb]')).toHaveText(['对话', '在做的']);
});

test('the filter at the top: conversations by title (or pinyin) or their folder’s path, in every folder, with the path; a folder found gone into; cleared, back where it was; Enter opens the first', async ({ page }) => {
	seedChat(1, '密度矩阵', 2);
	const scf = seedChat(2, 'SCF 不收敛', 3);
	seedChat(3, '别的事', 4);
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-hf', name: 'HF 推导', parent: 'f-top' }, { id: 'f-x', name: '杂项' }], chats: { [scf]: { folder: 'f-hf' } } });
	await openChats(page);
	await folderRow(page, '杂项').click();
	const filter = page.locator('#chat-filter');

	await filter.fill('hf');
	await expect(level(page)).toHaveAttribute('data-place', 'found');
	await expect(list(page).locator('.chat-found .chat-folder-row .chat-folder-title')).toHaveText(['课题 / HF 推导']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['SCF 不收敛']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-folder')).toHaveText(['课题 / HF 推导']);
	await filter.fill('mdjz');
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['密度矩阵']);
	await filter.fill('没有这种');
	await expect(list(page)).toContainText('没有找到');
	// Cleared: back in the folder it was in.
	await filter.press('Escape');
	await expect(filter).toHaveValue('');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-x');

	// A folder found: gone into, the path to it above.
	await filter.fill('推导');
	await list(page).locator('.chat-found .chat-folder-row[data-folder="f-hf"]').click();
	await expect(filter).toHaveValue('');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-hf');
	await expect(page.locator('.chat-crumbs [data-crumb]')).toHaveText(['对话', '课题', 'HF 推导']);

	// Enter opens the first found.
	await filter.fill('SCF');
	await filter.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(scf);
});

test('the keys: ↑↓ through the rows, Enter or → goes in, ← or ⌘↑ up (the folder come out of focused), ⌘[ ⌘] back and forward, Enter opens; F2 and a double-click rename a conversation in place', async ({ page }) => {
	const inside = seedChat(1, '文件夹里的', 1);
	seedChat(2, '第一个', 2);
	seedChat(3, '第二个', 3);
	seedLibrary({ folders: [{ id: 'f-k', name: '课题' }], chats: { [inside]: { folder: 'f-k' } } });
	await openChats(page);
	const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? null);

	// From the filter into the list: its first row, 最近.
	await page.locator('#chat-filter').press('ArrowDown');
	await expect.poll(focused).toBe('smart:recent');
	// Down past 已归档 and the gap to the folder; in, its first row focused.
	await page.keyboard.press('ArrowDown');
	await expect.poll(focused).toBe('smart:archived');
	await page.keyboard.press('ArrowDown');
	await expect.poll(focused).toBe('folder:f-k');
	await page.keyboard.press('ArrowRight');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-k');
	await expect.poll(focused).toBe(`chat:${inside}`);
	// ← up: the folder focused.
	await page.keyboard.press('ArrowLeft');
	await expect(level(page)).toHaveAttribute('data-place', 'root');
	await expect.poll(focused).toBe('folder:f-k');
	// Enter in, ⌘↑ up; ⌘[ back into it, ⌘] forward up again.
	await page.keyboard.press('Enter');
	await expect.poll(focused).toBe(`chat:${inside}`);
	await page.keyboard.press('ControlOrMeta+ArrowUp');
	await expect(level(page)).toHaveAttribute('data-place', 'root');
	await expect.poll(focused).toBe('folder:f-k');
	await page.keyboard.press('ControlOrMeta+BracketLeft');
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-k');
	await page.locator('#chat-forward').click();
	await expect(level(page)).toHaveAttribute('data-place', 'root');
	await page.locator('#chat-back').click();
	await expect(level(page)).toHaveAttribute('data-place', 'folder:f-k');
	await crumb(page, 'root').click();

	// Down to 第一个 (past what the tests' server may hold from other files), Enter opens it.
	await folderRow(page, '课题').focus();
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
	await chatRow(page, '第二个').focus();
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
	await folderRow(page, 'AI 建的').click();
	await expect(inFolder(page, 'f-ai').locator('.chat-row-ai')).toHaveText('AI 放的');

	await inFolder(page, 'f-ai').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '撤销 AI 的归类' }).click();
	await expect(inFolder(page, 'f-ai')).toHaveCount(0);
	await crumb(page, 'root').click();
	await folderRow(page, '我的').click();
	await expect(inFolder(page, 'f-mine')).toHaveText(/AI 归好的对话/u);
	await expect(inFolder(page, 'f-mine').locator('.chat-row-ai')).toHaveCount(0);
	expect(kept().chats[filed]).toMatchObject({ folder: 'f-mine', by: 'you' });
	// Not offered again.
	await inFolder(page, 'f-mine').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '移到…' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '撤销 AI 的归类' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	// Filed by the AI again meanwhile (the file changed by another hand): read anew.
	seedLibrary({ folders: [{ id: 'f-ai', name: 'AI 建的' }, { id: 'f-mine', name: '我的' }], chats: { [filed]: { folder: 'f-ai', by: 'ai', was: { folder: 'f-mine', archived: false }, at: Date.now() } } });
	await page.reload();
	await crumb(page, 'root').click();
	await folderRow(page, 'AI 建的').click();
	await expect(inFolder(page, 'f-ai').locator('.chat-row-ai')).toHaveCount(1);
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

test('＋ on a folder: a new conversation, in it once something is said', async ({ page }) => {
	seedLibrary({ folders: [{ id: 'f-new', name: '课题' }] });
	await openChats(page);
	await folderRow(page, '课题').hover();
	await page.getByRole('button', { name: '在「课题」里新建对话', exact: true }).click();
	const input = page.locator('#chat-view .ai-input .ProseMirror');
	await input.fill('几块 文件夹里的');
	await input.press('Enter');
	const inside = inFolder(page, 'f-new').filter({ hasText: '文件夹里的' });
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
		// Read together, once the column has stopped sliding in (two reads apart would see it move between them).
		const gap = () => list(page).locator(`.chat-row[data-chat="${id}"]`).evaluate((row) => row.querySelector('.chat-row-title')!.getBoundingClientRect().left - row.querySelector('.chat-row-agent')!.getBoundingClientRect().right);
		await expect.poll(gap).toBeGreaterThanOrEqual(0);
		await expect(logo(id)).toHaveCSS('filter', 'none');
	}
	await expect(chatRow(page, '和 Codex 说的')).toHaveCount(1);
	// The keys go through the lines as before: ↓ from the filter, then on.
	await page.locator('#chat-filter').fill('说的');
	await page.locator('#chat-filter').press('ArrowDown');
	await expect(list(page).locator('.chat-row:focus .chat-row-agent')).toHaveCount(1);
	// The one opened, and the others: all in their own colours (logos not made grey).
	await page.locator('#chat-filter').fill('');
	await list(page).locator(`.chat-row[data-chat="${claude}"]`).click();
	await expect(list(page).locator(`.chat-row[data-chat="${claude}"]`)).toHaveClass(/\bactive\b/u);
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
