import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openStudio, resetFixture } from './studio.ts';

// 对话的整理 in the left column of AI 问答: folders (nested, pinned, archived), conversations put in them by their menu
// (a small finder of folders), dragged, several at once; 其他文件夹 and 更早 folding what is old; the filter at the top;
// what the AI filed shown so and undone. The conversations are made up, kept in the tests' chats/ (never spoken to
// here), and so is chats/library.json where a test needs it.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990101-';
const DAY = 24 * 60 * 60 * 1000;

/** A conversation of before, spoken in `days` ago: its id. */
function seedChat(n: number, title: string, days: number): string {
	const id = `${SEEDED}${String(n).padStart(6, '0')}`;
	const at = new Date(Date.now() - days * DAY).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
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
const chatIn = (page: Page, where: string, title: string) => part(page, where).locator('.chat-row', { hasText: title });

async function openChats(page: Page): Promise<void> {
	await openStudio(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	await expect(list(page)).toBeVisible();
}

test.beforeEach(() => {
	resetFixture();
	clean();
});
test.afterEach(() => clean());

test('folders made from ＋ and a folder’s menu (inside it), renamed in place; conversations moved by 移到… (found by path, a new folder, out again)', async ({ page }) => {
	const first = seedChat(1, '密度矩阵怎么收敛', 2);
	seedChat(2, 'OCR 模型对比', 3);
	await openChats(page);
	await expect(chatIn(page, 'recent', '密度矩阵怎么收敛')).toHaveCount(1);

	// ＋ on 文件夹: its name typed in place.
	await part(page, 'folders').hover();
	await part(page, 'folders').getByRole('button', { name: '新建文件夹', exact: true }).click();
	await page.locator('.chat-folder-name').fill('课题');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, '课题')).toHaveCount(1);
	await expect.poll(() => folderNamed('课题')?.parent).toBeNull();

	// 新建子文件夹 from its menu: under it, unfolded.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '新建子文件夹' }).click();
	await page.locator('.chat-folder-name').fill('HF 推导');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导')).toHaveCount(1);
	await expect.poll(() => folderNamed('HF 推导')?.parent).toBe(folderNamed('课题')!.id);

	// 重命名: in place.
	await folderRow(page, 'HF 推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名' }).click();
	await page.locator('.chat-folder-name').fill('HF 推导笔记');
	await page.locator('.chat-folder-name').press('Enter');
	await expect(folderRow(page, 'HF 推导笔记')).toHaveCount(1);
	await expect.poll(() => Boolean(folderNamed('HF 推导笔记'))).toBe(true);

	// 移到…: found by its path, put in it; listed inside (and still under 最近, with its folder's name).
	await chatIn(page, 'recent', '密度矩阵怎么收敛').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	const picker = page.locator('#chat-folder-picker');
	await expect(picker).toBeVisible();
	await expect(picker.getByRole('option')).toHaveCount(2);
	await picker.getByRole('textbox').fill('课题 hf');
	await expect(picker.locator('[data-folder]')).toHaveText(['课题 / HF 推导笔记']);
	await expect(picker.getByRole('option').last()).toHaveText('新建文件夹「课题 hf」');
	await picker.getByRole('textbox').press('Enter');
	await expect(picker).toBeHidden();
	await expect.poll(() => kept().chats[first]?.folder).toBe(folderNamed('HF 推导笔记')!.id);
	await folderRow(page, 'HF 推导笔记').click();
	await expect(list(page).locator(`.chat-folder[data-folder="${folderNamed('HF 推导笔记')!.id}"] .chat-row[data-chat="${first}"]`)).toHaveCount(1);
	await expect(chatIn(page, 'recent', '密度矩阵怎么收敛').locator('.chat-row-folder')).toHaveText('HF 推导笔记');
	expect(kept().chats[first]?.by).toBe('you');

	// A new folder from the words typed; 移出文件夹 back out of it.
	await chatIn(page, 'recent', 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('textbox').fill('OCR 调研');
	await picker.getByRole('option', { name: '新建文件夹「OCR 调研」' }).click();
	await expect(folderRow(page, 'OCR 调研')).toHaveCount(1);
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveText('1');
	await chatIn(page, 'recent', 'OCR 模型对比').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await picker.getByRole('option', { name: '移出文件夹' }).click();
	await expect(folderRow(page, 'OCR 调研').locator('.chat-folder-count')).toHaveCount(0);
	await expect(chatIn(page, 'recent', 'OCR 模型对比').locator('.chat-row-folder')).toHaveCount(0);
});

test('dragged: a conversation onto a folder, a folder into another; several chosen with ⌘ and ⇧ moved together, by dragging and by 移到…', async ({ page }) => {
	const ids = [seedChat(1, '甲', 1), seedChat(2, '乙', 2), seedChat(3, '丙', 3), seedChat(4, '丁', 4)];
	seedLibrary({ folders: [{ id: 'f-a', name: '课题' }, { id: 'f-b', name: '杂项' }] });
	await openChats(page);

	await chatIn(page, 'recent', '甲').dragTo(folderRow(page, '课题'));
	await expect.poll(() => kept().chats[ids[0]!]?.folder).toBe('f-a');
	// Unfolded as it took it.
	await expect(list(page).locator('.chat-folder[data-folder="f-a"] .chat-row')).toHaveCount(1);

	// A folder into another: nested.
	await folderRow(page, '杂项').dragTo(folderRow(page, '课题'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBe('f-a');
	await expect(list(page).locator('.chat-folder[data-folder="f-a"] .chat-folder[data-folder="f-b"]')).toHaveCount(1);

	// ⌘-click two, dragged together into 杂项.
	await chatIn(page, 'recent', '乙').click({ modifiers: ['ControlOrMeta'] });
	await chatIn(page, 'recent', '丙').click({ modifiers: ['ControlOrMeta'] });
	await expect(part(page, 'recent').locator('.chat-row.is-chosen')).toHaveCount(2);
	await chatIn(page, 'recent', '丙').dragTo(folderRow(page, '杂项'));
	await expect.poll(() => [kept().chats[ids[1]!]?.folder, kept().chats[ids[2]!]?.folder]).toEqual(['f-b', 'f-b']);
	await expect(part(page, 'recent').locator('.chat-row.is-chosen')).toHaveCount(0);

	// ⇧-click: from one to another as listed; 移到… for them all; out of any folder.
	await chatIn(page, 'recent', '甲').click({ modifiers: ['ControlOrMeta'] });
	await chatIn(page, 'recent', '丁').click({ modifiers: ['Shift'] });
	await expect(part(page, 'recent').locator('.chat-row.is-chosen')).toHaveCount(4);
	await chatIn(page, 'recent', '乙').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…（4 个）' }).click();
	await page.locator('#chat-folder-picker').getByRole('option', { name: '移出文件夹' }).click();
	await expect.poll(() => ids.map((id) => kept().chats[id]?.folder ?? null)).toEqual([null, null, null, null]);
	// Escape lets go of those chosen.
	await chatIn(page, 'recent', '甲').click({ modifiers: ['ControlOrMeta'] });
	await chatIn(page, 'recent', '甲').press('Escape');
	await expect(part(page, 'recent').locator('.chat-row.is-chosen')).toHaveCount(0);
});

test('pinned and archived (conversations and folders), back again; a folder deleted: what was in it goes up, nothing deleted', async ({ page }) => {
	const [a, b, c] = [seedChat(1, '常看的对话', 1), seedChat(2, '收起来的对话', 2), seedChat(3, '课题里的对话', 3)];
	seedLibrary({ folders: [{ id: 'f-top', name: '课题' }, { id: 'f-sub', name: '推导', parent: 'f-top' }, { id: 'f-other', name: '杂项' }], chats: { [c]: { folder: 'f-sub' } } });
	await openChats(page);

	// 置顶: at the top, not under 最近 too.
	await chatIn(page, 'recent', '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(chatIn(page, 'pinned', '常看的对话')).toHaveCount(1);
	await expect(chatIn(page, 'recent', '常看的对话')).toHaveCount(0);
	await chatIn(page, 'pinned', '常看的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消置顶' }).click();
	await expect(part(page, 'pinned')).toHaveCount(0);
	expect(kept().chats[a]?.pinned).toBe(false);
	// A folder pinned: there, not among the folders.
	await folderRow(page, '杂项').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
	await expect(part(page, 'pinned').locator('.chat-folder-row', { hasText: '杂项' })).toHaveCount(1);
	await expect(part(page, 'folders').locator('.chat-folder-row', { hasText: '杂项' })).toHaveCount(0);

	// 归档: gone from elsewhere, under 已归档 (folded till unfolded); 取消归档 there.
	await chatIn(page, 'recent', '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(chatIn(page, 'recent', '收起来的对话')).toHaveCount(0);
	await expect(part(page, 'archived').locator('.chat-part-title')).toHaveText('已归档（1）');
	await expect(chatIn(page, 'archived', '收起来的对话')).toHaveCount(0);
	await part(page, 'archived').locator('.chat-part-title').click();
	await expect(chatIn(page, 'archived', '收起来的对话')).toHaveCount(1);
	await chatIn(page, 'archived', '收起来的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(chatIn(page, 'recent', '收起来的对话')).toHaveCount(1);
	expect(kept().chats[b]?.archived).toBe(false);
	// A folder archived: with what is in it.
	await folderRow(page, '课题').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	await expect(part(page, 'folders').locator('.chat-folder-row', { hasText: '课题' })).toHaveCount(0);
	await expect(chatIn(page, 'recent', '课题里的对话')).toHaveCount(0);
	await expect(part(page, 'archived').locator('.chat-folder-row', { hasText: '课题' })).toHaveCount(1);
	await part(page, 'archived').locator('.chat-folder-row', { hasText: '课题' }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '取消归档' }).click();
	await expect(part(page, 'folders').locator('.chat-folder-row', { hasText: '课题' })).toHaveCount(1);
	await expect(chatIn(page, 'recent', '课题里的对话')).toHaveCount(1);

	// 删除文件夹 (asked, saying nothing is deleted): what was in it goes up.
	page.once('dialog', (dialog) => {
		expect(dialog.message()).toContain('不会删掉任何对话');
		void dialog.accept();
	});
	await folderRow(page, '课题').click();
	await folderRow(page, '推导').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除文件夹' }).click();
	await expect(folderRow(page, '推导')).toHaveCount(0);
	await expect.poll(() => kept().chats[c]?.folder).toBe('f-top');
	expect(existsSync(join(chats(), c))).toBe(true);
	await expect(folderRow(page, '课题').locator('.chat-folder-count')).toHaveText('1');
});

test('the old folded away: folders left alone two weeks under 其他文件夹, conversations older than a month under 更早', async ({ page }) => {
	const fresh = seedChat(1, '这周的', 2);
	const old = seedChat(2, '两周前的', 20);
	const older = [seedChat(3, '两个月前的', 60), seedChat(4, '三个月前的', 90)];
	const loose = [seedChat(5, '没归类的', 12), seedChat(6, '很久没归类的', 45)];
	const long = Date.now() - 100 * DAY;
	seedLibrary({
		folders: [{ id: 'f-live', name: '在做的', created: long }, { id: 'f-quiet', name: '放下的', created: long }, { id: 'f-empty', name: '空的', created: long }],
		chats: { [fresh]: { folder: 'f-live' }, [older[0]!]: { folder: 'f-live' }, [older[1]!]: { folder: 'f-live' }, [old]: { folder: 'f-quiet' } },
	});
	await openChats(page);

	// 放下的 (20 days) and 空的 (none, made long ago) folded away; 在做的 not.
	await expect(part(page, 'folders').locator(':scope > div > .chat-folder > .chat-folder-row .chat-folder-title')).toHaveText(['在做的']);
	const quiet = part(page, 'folders').locator('.chat-quiet');
	await expect(quiet).toHaveText('其他文件夹（2）');
	await quiet.click();
	await expect(part(page, 'folders').locator('.chat-folder-row .chat-folder-title')).toHaveText(['在做的', '放下的', '空的']);
	await quiet.click();
	await expect(folderRow(page, '放下的')).toHaveCount(0);

	// In 在做的: this week's; the two older under 更早（2）.
	await folderRow(page, '在做的').click();
	const inside = list(page).locator('.chat-folder[data-folder="f-live"]');
	await expect(inside.locator('.chat-row .chat-row-title')).toHaveText(['这周的']);
	await expect(inside.locator('.chat-earlier')).toHaveText('更早（2）');
	await inside.locator('.chat-earlier').click();
	await expect(inside.locator('.chat-row .chat-row-title')).toHaveText(['这周的', '两个月前的', '三个月前的']);
	// Folded so once reloaded (the folder unfolded is kept).
	await page.reload();
	await expect(list(page)).toBeVisible();
	await expect(list(page).locator('.chat-folder[data-folder="f-live"] .chat-row')).toHaveCount(1);

	// 最近: the last 7 days only; 未归类: in no folder and older, a month on under 更早.
	await expect(part(page, 'recent').locator('.chat-row-title')).toHaveText(['这周的']);
	await expect(part(page, 'loose').locator('.chat-row-title')).toHaveText(['没归类的']);
	await part(page, 'loose').locator('.chat-earlier').click();
	await expect(part(page, 'loose').locator('.chat-row-title')).toHaveText(['没归类的', '很久没归类的']);
	expect(loose).toHaveLength(2);
});

test('the filter at the top: conversations by title or their folder’s path, flat with the path; folders found shown in place; Enter opens the first', async ({ page }) => {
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
	await filter.fill('密度');
	await expect(list(page).locator('.chat-found .chat-row .chat-row-title')).toHaveText(['密度矩阵']);
	await filter.fill('没有这种');
	await expect(list(page).locator('.chat-found')).toContainText('没有找到');

	// A folder found: shown in place, those it is in unfolded.
	await filter.fill('推导');
	await list(page).locator('[data-found-folder="f-hf"]').click();
	await expect(filter).toHaveValue('');
	await expect(list(page).locator('.chat-folder[data-folder="f-top"] .chat-folder[data-folder="f-hf"]')).toBeVisible();

	// Escape empties it; Enter opens the first found.
	await filter.fill('别的');
	await filter.press('Escape');
	await expect(filter).toHaveValue('');
	await expect(part(page, 'recent')).toHaveCount(1);
	await filter.fill('SCF');
	await filter.press('Enter');
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toBe(scf);
});

test('a conversation the AI filed: marked 「AI 放的」; 撤销 AI 的归类 puts it back where it was, the author’s from then on', async ({ page }) => {
	const filed = seedChat(1, 'AI 归好的对话', 2);
	seedLibrary({ folders: [{ id: 'f-ai', name: 'AI 建的' }, { id: 'f-mine', name: '我的' }], chats: { [filed]: { folder: 'f-ai', by: 'ai', was: { folder: 'f-mine', archived: false }, at: Date.now() } } });
	await openChats(page);
	await expect(chatIn(page, 'recent', 'AI 归好的对话').locator('.chat-row-ai')).toHaveText('AI 放的');
	await expect(chatIn(page, 'recent', 'AI 归好的对话').locator('.chat-row-folder')).toHaveText('AI 建的');

	await chatIn(page, 'recent', 'AI 归好的对话').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '撤销 AI 的归类' }).click();
	await expect(chatIn(page, 'recent', 'AI 归好的对话').locator('.chat-row-ai')).toHaveCount(0);
	await expect(chatIn(page, 'recent', 'AI 归好的对话').locator('.chat-row-folder')).toHaveText('我的');
	expect(kept().chats[filed]).toMatchObject({ folder: 'f-mine', by: 'you' });
	// Not offered again.
	await chatIn(page, 'recent', 'AI 归好的对话').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '移到…' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '撤销 AI 的归类' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	// Filed by the AI again meanwhile (the file changed by another hand): read anew.
	seedLibrary({ folders: [{ id: 'f-ai', name: 'AI 建的' }, { id: 'f-mine', name: '我的' }], chats: { [filed]: { folder: 'f-ai', by: 'ai', was: { folder: 'f-mine', archived: false }, at: Date.now() } } });
	await page.reload();
	await expect(chatIn(page, 'recent', 'AI 归好的对话').locator('.chat-row-ai')).toHaveCount(1);
});

test('先问我: where the AI would put a conversation, under it; 放进 puts it there (a new folder made), 不用 takes the question away', async ({ page }) => {
	const one = seedChat(91, '要放进去的', 1);
	const two = seedChat(92, '不想放的', 1);
	seedLibrary({
		folders: [{ id: 'f-hf', name: 'HF 推导' }],
		chats: { [one]: { suggest: { newFolder: { name: 'OCR 调研', parent: null }, why: '讲的是 OCR 模型', at: Date.now() } }, [two]: { suggest: { folder: 'f-hf', why: '讲 HF', at: Date.now() } } },
	});
	await openChats(page);
	// The question under a conversation's line (the line after it).
	const asked = (title: string) => part(page, 'recent').locator(`xpath=.//button[contains(@class,"chat-row")][.//span[text()="${title}"]]/following-sibling::div[contains(@class,"chat-row-suggest")][1]`);
	await expect(asked('要放进去的')).toContainText('放进 新文件夹「OCR 调研」？');
	await expect(asked('不想放的')).toContainText('放进 HF 推导？');
	await asked('要放进去的').locator('.chat-suggest-accept').click();
	await expect.poll(() => folderNamed('OCR 调研')?.id ?? null).not.toBeNull();
	await expect.poll(() => kept().chats[one]?.folder).toBe(folderNamed('OCR 调研')!.id);
	await asked('不想放的').locator('.chat-suggest-dismiss').click();
	await expect(part(page, 'recent').locator('.chat-row-suggest')).toHaveCount(0);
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
	const inside = list(page).locator('.chat-folder[data-folder="f-new"] .chat-row', { hasText: '文件夹里的' });
	await expect(inside).toHaveCount(1);
	const id = (await inside.getAttribute('data-chat'))!;
	expect(kept().chats[id]).toMatchObject({ folder: 'f-new', by: 'you' });
	// Taken away again: the next tests' list as it was.
	page.once('dialog', (dialog) => void dialog.accept());
	await inside.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除这个对话' }).click();
	await expect(inside).toHaveCount(0);
});
