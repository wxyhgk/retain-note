import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 对话的整理 in the left column of AI 问答, one tree (Headless Tree): 置顶, 文件夹 (nested), 未归类, 已归档, each
// conversation listed once; conversations put in folders by their menu (a small finder of folders), dragged, several
// at once; 其他文件夹 and 更早 folding what is old; the filter at the top; the keys; names typed in place; what the AI
// filed shown so and undone. The tree is flat in the page: each line says its part (data-section) and the folder it is
// in (data-in). The conversations are made up, kept in the tests' chats/ (never spoken to here), and so is
// chats/library.json where a test needs it.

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
const part = (page: Page, id: string) => list(page).locator(`[data-part="${id}"]`);
const folderRow = (page: Page, name: string) => list(page).locator('.chat-folder-row', { has: page.locator('.chat-folder-title', { hasText: new RegExp(`^${name}$`, 'u') }) });
/** A conversation in a part, by its whole title (another file's 「代码 乙问题」 is not 「乙」). */
const chatIn = (page: Page, where: string, title: string) => list(page).locator(`.chat-row[data-section="${where}"]`, { has: page.locator('.chat-row-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
const inFolder = (page: Page, id: string) => list(page).locator(`.chat-row[data-in="${id}"]`);
const chosen = (page: Page) => list(page).locator(`.chat-row.is-chosen[data-chat^="${SEEDED}"]`);
/** The made-up conversations in a part (others the tests' server may hold from other files left out). */
const seededIn = (page: Page, where: string) => list(page).locator(`.chat-row[data-section="${where}"][data-chat^="${SEEDED}"]`);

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

test('folders made from ＋ and a folder’s menu (inside it), renamed in place; conversations moved by 移到… (found by path, a new folder, out again), each listed once', async ({ page }) => {
	const first = seedChat(1, '密度矩阵怎么收敛', 2);
	seedChat(2, 'OCR 模型对比', 3);
	await openChats(page);
	await expect(chatIn(page, 'loose', '密度矩阵怎么收敛')).toHaveCount(1);
	await expect(part(page, 'folders')).toHaveCount(1);
	await expect(list(page).locator('.chat-add-folder')).toHaveText('新建文件夹，把对话分组');

	// ＋ on 文件夹: its name typed in place.
	await part(page, 'folders').hover();
	await part(page, 'folders').getByRole('button', { name: '新建文件夹', exact: true }).click();
	await page.locator('.chat-folder-name').fill('课题');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, '课题')).toHaveCount(1);
	await expect.poll(() => folderNamed('课题')?.parent).toBeNull();
	await expect(list(page).locator('.chat-add-folder')).toHaveCount(0);

	// 新建子文件夹 from its menu: under it, unfolded; Escape gives one up.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '新建子文件夹' }).click();
	await page.locator('.chat-folder-name').fill('不要的');
	await page.locator('.chat-folder-name').press('Escape');
	await expect(page.locator('.chat-folder-name')).toHaveCount(0);
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '新建子文件夹' }).click();
	await page.locator('.chat-folder-name').fill('HF 推导');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导')).toHaveAttribute('data-in', folderNamed('课题')!.id);
	await expect.poll(() => folderNamed('HF 推导')?.parent).toBe(folderNamed('课题')!.id);
	expect(folderNamed('不要的')).toBeUndefined();

	// 重命名: in place.
	await folderRow(page, 'HF 推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名' }).click();
	await expect(page.locator('.chat-folder-name')).toHaveValue('HF 推导');
	await page.locator('.chat-folder-name').fill('HF 推导笔记');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导笔记')).toHaveCount(1);
	await expect.poll(() => Boolean(folderNamed('HF 推导笔记'))).toBe(true);

	// 移到…: found by its path, put in it; listed there only (not in 未归类 too).
	await chatIn(page, 'loose', '密度矩阵怎么收敛').click({ button: 'right' });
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
	await expect(chatIn(page, 'loose', '密度矩阵怎么收敛')).toHaveCount(0);
	await expect(folderRow(page, 'HF 推导笔记').locator('.chat-folder-count')).toHaveText('1');
	await folderRow(page, 'HF 推导笔记').click();
	await expect(inFolder(page, hf)).toHaveAttribute('data-chat', first);
	await expect(list(page).locator(`[data-chat="${first}"]`)).toHaveCount(1);
	expect(kept().chats[first]?.by).toBe('you');

	// A new folder from the words typed; 移出文件夹 back out of it.
	await chatIn(page, 'loose', 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('textbox').fill('OCR 调研');
	await picker.getByRole('option', { name: '新建文件夹「OCR 调研」' }).click();
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveText('1');
	await expect(seededIn(page, 'loose')).toHaveCount(0);
	await folderRow(page, 'OCR 调研').click();
	await inFolder(page, folderNamed('OCR 调研')!.id).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('option', { name: '移出文件夹' }).click();
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveCount(0);
	await expect(chatIn(page, 'loose', 'OCR 模型对比')).toHaveCount(1);
	await expect(list(page).locator(`.chat-folder-empty[data-in="${folderNamed('OCR 调研')!.id}"]`)).toHaveText('空的：把对话拖进来');
});

test('dragged: into a folder and out to 未归类, a folder into another and back to the top, nonsense refused; several chosen with ⌘ and ⇧ moved together, by dragging and by 移到…', async ({ page }) => {
	const ids = [seedChat(1, '甲', 1), seedChat(2, '乙', 2), seedChat(3, '丙', 3), seedChat(4, '丁', 4)];
	seedLibrary({ folders: [{ id: 'f-a', name: '课题' }, { id: 'f-b', name: '杂项' }] });
	await openChats(page);

	await drag(page, chatIn(page, 'loose', '甲'), folderRow(page, '课题'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBe('f-a');
	// Unfolded as it took it; there only.
	await expect(inFolder(page, 'f-a')).toHaveText(/甲/u);
	await expect(chatIn(page, 'loose', '甲')).toHaveCount(0);
	// Out again, onto 未归类.
	await drag(page, inFolder(page, 'f-a'), part(page, 'loose'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBeNull();
	await expect(chatIn(page, 'loose', '甲')).toHaveCount(1);

	// A folder into another: nested.
	await drag(page, folderRow(page, '杂项'), folderRow(page, '课题'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBe('f-a');
	await expect(folderRow(page, '杂项')).toHaveAttribute('data-in', 'f-a');
	// Not into one inside it, nor a folder onto 未归类: nothing happens.
	await drag(page, folderRow(page, '课题'), folderRow(page, '杂项'));
	await drag(page, folderRow(page, '课题'), part(page, 'loose'));
	await page.waitForTimeout(300);
	expect(kept().folders.find((folder) => folder.id === 'f-a')?.parent ?? null).toBeNull();
	// Back to the top: onto 文件夹.
	await drag(page, folderRow(page, '杂项'), part(page, 'folders'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBeNull();
	await expect(folderRow(page, '杂项')).not.toHaveAttribute('data-in');

	// ⌘-click two, dragged together into 杂项.
	await chatIn(page, 'loose', '乙').click({ modifiers: ['ControlOrMeta'] });
	await chatIn(page, 'loose', '丙').click({ modifiers: ['ControlOrMeta'] });
	await expect(chosen(page)).toHaveCount(2);
	await drag(page, chatIn(page, 'loose', '丙'), folderRow(page, '杂项'));
	await expect.poll(() => [kept().chats[ids[1]!]?.folder, kept().chats[ids[2]!]?.folder]).toEqual(['f-b', 'f-b']);
	await expect(chosen(page)).toHaveCount(0);
	await expect(inFolder(page, 'f-b')).toHaveCount(2);

	// ⇧-click: from one to another as listed (across the parts); 移到… for them all; out of any folder.
	await inFolder(page, 'f-b').first().click({ modifiers: ['ControlOrMeta'] });
	await chatIn(page, 'loose', '丁').click({ modifiers: ['Shift'] });
	await expect(chosen(page)).toHaveCount(4);
	await chatIn(page, 'loose', '甲').click({ button: 'right' });
	await page.getByRole('menuitem', { name: /^移到…（\d+ 个）$/u }).click();
	await page.locator('#chat-folder-picker').getByRole('option', { name: '移出文件夹' }).click();
	await expect.poll(() => ids.map((id) => kept().chats[id]?.folder ?? null)).toEqual([null, null, null, null]);
	await expect(seededIn(page, 'loose')).toHaveCount(4);
	// Escape lets go of those chosen.
	await chatIn(page, 'loose', '甲').click({ modifiers: ['ControlOrMeta'] });
	await expect(chosen(page)).toHaveCount(1);
	await chatIn(page, 'loose', '甲').press('Escape');
	await expect(chosen(page)).toHaveCount(0);
});

test('pinned and archived (conversations and folders, by their menu and dragged), back again; a folder deleted: what was in it goes up, nothing deleted', async ({ page }) => {
	const [a, b, c] = [seedChat(1, '常看的对话', 1), seedChat(2, '收起来的对话', 2), seedChat(3, '课题里的对话', 3)];
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-sub', name: '推导', parent: 'f-top' }, { id: 'f-other', name: '杂项' }], chats: { [c]: { folder: 'f-sub' } } });
	await openChats(page);
	await expect(part(page, 'pinned')).toHaveCount(0);
	await expect(part(page, 'archived')).toHaveCount(0);

	// 置顶: at the top, not in 未归类 too.
	await chatIn(page, 'loose', '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(chatIn(page, 'pinned', '常看的对话')).toHaveCount(1);
	await expect(chatIn(page, 'loose', '常看的对话')).toHaveCount(0);
	// Dragged onto 置顶: pinned too.
	await drag(page, chatIn(page, 'loose', '收起来的对话'), part(page, 'pinned'));
	await expect.poll(() => kept().chats[b]?.pinned).toBe(true);
	await expect(chatIn(page, 'pinned', '收起来的对话')).toHaveCount(1);
	await chatIn(page, 'pinned', '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消置顶' }).click();
	await expect(chatIn(page, 'loose', '常看的对话')).toHaveCount(1);
	expect(kept().chats[a]?.pinned).toBe(false);
	// A folder pinned: there, not among the folders.
	await folderRow(page, '杂项').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(list(page).locator('.chat-folder-row[data-section="pinned"]', { hasText: '杂项' })).toHaveCount(1);
	await expect(list(page).locator('.chat-folder-row[data-section="folders"]', { hasText: '杂项' })).toHaveCount(0);

	// 归档: gone from elsewhere, under 已归档 (folded till unfolded, its count shown); 取消归档 there.
	await chatIn(page, 'pinned', '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(chatIn(page, 'pinned', '收起来的对话')).toHaveCount(0);
	await expect(part(page, 'archived').locator('.chat-part-title')).toHaveText('已归档（1）');
	await expect(part(page, 'archived')).toHaveAttribute('aria-expanded', 'false');
	await expect(chatIn(page, 'archived', '收起来的对话')).toHaveCount(0);
	await part(page, 'archived').click();
	await expect(chatIn(page, 'archived', '收起来的对话')).toHaveCount(1);
	await chatIn(page, 'archived', '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(chatIn(page, 'pinned', '收起来的对话')).toHaveCount(1);
	expect(kept().chats[b]?.archived).toBe(false);
	// Dragged onto 已归档 (there while dragging, though nothing is archived).
	await expect(part(page, 'archived')).toHaveCount(0);
	await drag(page, chatIn(page, 'loose', '常看的对话'), part(page, 'archived'));
	await expect.poll(() => kept().chats[a]?.archived).toBe(true);
	await expect(chatIn(page, 'archived', '常看的对话')).toHaveCount(1);
	// A folder archived: with what is in it.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(list(page).locator('.chat-folder-row[data-section="folders"]', { hasText: '课题' })).toHaveCount(0);
	await expect(list(page).locator('.chat-folder-row[data-section="archived"]', { hasText: '课题' })).toHaveCount(1);
	await folderRow(page, '课题').click();
	await folderRow(page, '推导').click();
	await expect(inFolder(page, 'f-sub')).toHaveAttribute('data-section', 'archived');
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(list(page).locator('.chat-folder-row[data-section="folders"]', { hasText: '课题' })).toHaveCount(1);
	await expect(inFolder(page, 'f-sub')).toHaveAttribute('data-section', 'folders');

	// 删除文件夹 (asked, saying nothing is deleted): what was in it goes up.
	page.once('dialog', (dialog) => {
		expect(dialog.message()).toContain('不会删掉任何对话');
		void dialog.accept();
	});
	await folderRow(page, '推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除文件夹' }).click();
	await expect(folderRow(page, '推导')).toHaveCount(0);
	await expect.poll(() => kept().chats[c]?.folder).toBe('f-top');
	expect(existsSync(join(chats(), c))).toBe(true);
	await expect(folderRow(page, '课题').locator('.chat-folder-count')).toHaveText('1');
	await expect(inFolder(page, 'f-top')).toHaveText(/课题里的对话/u);
});

test('the old folded away: folders left alone two weeks under 其他文件夹, conversations older than a month (in no folder: a week) under 更早; a folded part keeps its count; kept so once reloaded', async ({ page }) => {
	const fresh = seedChat(1, '这周的', 2);
	const old = seedChat(2, '两周前的', 20);
	const older = [seedChat(3, '两个月前的', 60), seedChat(4, '三个月前的', 90)];
	seedChat(5, '没归类的', 3);
	seedChat(6, '上个月没归类的', 12);
	seedChat(7, '很久没归类的', 45);
	const long = Date.now() - 100 * DAY;
	seedLibrary({
		folders: [{ id: 'f-live', name: '在做的', created: long }, { id: 'f-quiet', name: '放下的', created: long }, { id: 'f-empty', name: '空的', created: long }],
		chats: { [fresh]: { folder: 'f-live' }, [older[0]!]: { folder: 'f-live' }, [older[1]!]: { folder: 'f-live' }, [old]: { folder: 'f-quiet' } },
	});
	await openChats(page);

	// 放下的 (20 days) and 空的 (none, made long ago) folded away; 在做的 not.
	await expect(list(page).locator('.chat-folder-row .chat-folder-title')).toHaveText(['在做的']);
	const quiet = list(page).locator('.chat-quiet');
	await expect(quiet).toHaveText('其他文件夹（2）');
	await quiet.click();
	await expect(list(page).locator('.chat-folder-row .chat-folder-title')).toHaveText(['在做的', '放下的', '空的']);
	await quiet.click();
	await expect(folderRow(page, '放下的')).toHaveCount(0);

	// In 在做的: this month's; the two older under 更早（2）.
	await expect(folderRow(page, '在做的').locator('.chat-folder-count')).toHaveText('3');
	await folderRow(page, '在做的').click();
	await expect(inFolder(page, 'f-live').locator('.chat-row-title')).toHaveText(['这周的']);
	const earlier = list(page).locator('.chat-earlier[data-in="f-live"]');
	await expect(earlier).toHaveText('更早（2）');
	await earlier.click();
	await expect(inFolder(page, 'f-live').locator('.chat-row-title')).toHaveText(['这周的', '两个月前的', '三个月前的']);

	// 未归类: this week's; older ones under 更早.
	await expect(seededIn(page, 'loose').locator('.chat-row-title')).toHaveText(['没归类的']);
	// Counted all of them, 更早 too (others the tests' server holds from other files besides).
	const loose = Number((await part(page, 'loose').locator('.chat-part-title').textContent())?.match(/^未归类（(\d+)）$/u)?.[1]);
	expect(loose).toBeGreaterThanOrEqual(3);
	await list(page).locator('.chat-earlier[data-section="loose"]').click();
	await expect(seededIn(page, 'loose').locator('.chat-row-title')).toHaveText(['没归类的', '上个月没归类的', '很久没归类的']);

	// A part folded: its lines gone, its count and chevron there.
	await part(page, 'folders').click();
	await expect(part(page, 'folders').locator('.chat-part-title')).toHaveText('文件夹（3）');
	await expect(part(page, 'folders').locator('.chat-part-title svg')).toBeVisible();
	await expect(folderRow(page, '在做的')).toHaveCount(0);

	// Kept so once reloaded.
	await page.reload();
	await expect(list(page)).toBeVisible();
	await expect(part(page, 'folders')).toHaveAttribute('aria-expanded', 'false');
	await expect(seededIn(page, 'loose')).toHaveCount(3);
	await part(page, 'folders').click();
	await expect(inFolder(page, 'f-live')).toHaveCount(3);
});

test('the filter at the top: conversations by title (or pinyin) or their folder’s path, flat with the path; a folder found shown in place; Enter opens the first', async ({ page }) => {
	seedChat(1, '密度矩阵', 2);
	const scf = seedChat(2, 'SCF 不收敛', 3);
	seedChat(3, '别的事', 4);
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-hf', name: 'HF 推导', parent: 'f-top' }], chats: { [scf]: { folder: 'f-hf' } } });
	await openChats(page);
	const filter = page.locator('#chat-filter');

	await filter.fill('hf');
	await expect(list(page).locator('[data-found-folder]')).toHaveText(['课题 / HF 推导']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['SCF 不收敛']);
	await expect(list(page).locator('.chat-found .chat-row .chat-row-folder')).toHaveText(['课题 / HF 推导']);
	await expect(part(page, 'folders')).toHaveCount(0);
	await filter.fill('mdjz');
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['密度矩阵']);
	await filter.fill('没有这种');
	await expect(list(page).locator('.chat-found')).toContainText('没有找到');

	// A folder found: shown in place, those it is in unfolded.
	await filter.fill('推导');
	await list(page).locator('[data-found-folder="f-hf"]').click();
	await expect(filter).toHaveValue('');
	await expect(list(page).locator('.chat-folder-row[data-folder="f-hf"][data-in="f-top"]')).toBeVisible();

	// Escape empties it; Enter opens the first found.
	await filter.fill('别的');
	await filter.press('Escape');
	await expect(filter).toHaveValue('');
	await expect(part(page, 'loose')).toHaveCount(1);
	await filter.fill('SCF');
	await filter.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(scf);
});

test('the keys: ↑↓ through the lines, → and ← unfold and fold, Enter opens; F2 and a double-click rename a conversation in place', async ({ page }) => {
	const inside = seedChat(1, '文件夹里的', 1);
	seedChat(2, '第一个', 2);
	seedChat(3, '第二个', 3);
	seedLibrary({ folders: [{ id: 'f-k', name: '课题' }], chats: { [inside]: { folder: 'f-k' } } });
	await openChats(page);
	const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? null);

	// From the filter into the list: its first line, 文件夹.
	await page.locator('#chat-filter').press('ArrowDown');
	await expect.poll(focused).toBe('part:folders');
	await page.keyboard.press('ArrowDown');
	await expect.poll(focused).toBe('folder:f-k');
	await page.keyboard.press('ArrowRight');
	await expect(folderRow(page, '课题')).toHaveAttribute('aria-expanded', 'true');
	await page.keyboard.press('ArrowDown');
	await expect.poll(focused).toBe(`chat:${inside}`);
	await page.keyboard.press('ArrowLeft');
	await expect.poll(focused).toBe('folder:f-k');
	await page.keyboard.press('ArrowLeft');
	await expect(folderRow(page, '课题')).toHaveAttribute('aria-expanded', 'false');
	await expect(inFolder(page, 'f-k')).toHaveCount(0);
	// Down to 第一个 (past 未归类, and what the tests' server may hold from other files).
	for (let step = 0, at = await focused(); step < 12 && at !== `chat:${seedId(2)}`; step += 1) {
		await page.keyboard.press('ArrowDown');
		await expect.poll(focused).not.toBe(at);
		at = await focused();
	}
	await expect.poll(focused).toBe(`chat:${seedId(2)}`);
	await page.keyboard.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(seedId(2));
	await expect(list(page).locator('.chat-row.active')).toHaveAttribute('data-chat', seedId(2));

	// F2: its name typed in place; Escape gives it up, Enter keeps it.
	await chatIn(page, 'loose', '第二个').focus();
	await page.keyboard.press('F2');
	const name = list(page).locator('.chat-row-rename');
	await expect(name).toHaveValue('第二个');
	await name.fill('不要这个名字');
	await name.press('Escape');
	await expect(name).toHaveCount(0);
	await expect(chatIn(page, 'loose', '第二个')).toHaveCount(1);
	await chatIn(page, 'loose', '第二个').dblclick();
	await name.fill('改过的名字');
	await name.press('Enter');
	await expect(chatIn(page, 'loose', '改过的名字')).toHaveCount(1);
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

test('each conversation’s line begins with its AI’s logo (after Vibex’s list): small, grey, the open one in colour, the AI’s name on hover; one without a logo, its first letter', async ({ page }) => {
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
		const title = (await list(page).locator(`.chat-row[data-chat="${id}"] .chat-row-title`).boundingBox())!;
		expect(box.x + box.width).toBeLessThanOrEqual(title.x);
		await expect(logo(id)).toHaveCSS('filter', 'grayscale(1)');
	}
	await expect(chatIn(page, 'loose', '和 Codex 说的')).toHaveCount(1);
	// The keys go through the lines as before: ↓ from the filter, then on.
	await page.locator('#chat-filter').fill('说的');
	await page.locator('#chat-filter').press('ArrowDown');
	await expect(list(page).locator('.chat-row:focus .chat-row-agent')).toHaveCount(1);
	// The one opened: its AI in its own colours; the others still grey.
	await page.locator('#chat-filter').fill('');
	await list(page).locator(`.chat-row[data-chat="${claude}"]`).click();
	await expect(list(page).locator(`.chat-row[data-chat="${claude}"]`)).toHaveClass(/\bactive\b/u);
	await expect(logo(claude)).toHaveCSS('filter', 'none');
	await expect(logo(codex)).toHaveCSS('filter', 'grayscale(1)');
});

test('opened, the others stay where they are: a conversation clicked does not go up the list (nor once the page is loaded again)', async ({ page }) => {
	seedChat(1, '前天的', 2);
	seedChat(2, '大前天的', 3);
	seedChat(3, '四天前的', 4);
	await openChats(page);
	const order = () => seededIn(page, 'loose').locator('.chat-row-title');
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
	await chatIn(page, 'loose', '四天前的').click();
	await expect(chatIn(page, 'loose', '四天前的')).toHaveClass(/\bactive\b/u);
	// Its agent woken, its model chosen again, saved: none of it is speaking in it.
	await page.waitForTimeout(1500);
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
	await chatIn(page, 'loose', '大前天的').click();
	await page.waitForTimeout(1500);
	await page.reload();
	await expect(order()).toHaveText(['前天的', '大前天的', '四天前的']);
});
