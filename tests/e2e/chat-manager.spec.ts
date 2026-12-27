import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { chatFilter, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 对话管理 (the author's call, 2026-12-02): the conversations and their folders as a Finder window in the middle of AI
// 问答, the left column keeping a short list. On the left 最近, 要你处理, 已归档 and the folders as a tree (opened and
// closed, kept); on the right what is in the place chosen, as a list with columns to sort by or as icons; chosen as in
// Finder (⌘ ⇧ ⌘A, the arrows), dragged onto a folder of the tree, moved, archived and deleted (撤销 at the foot); the
// search finds in every folder; ＋ and 新建文件夹 in the folder chosen; the place in the address. The conversations are
// made up, kept in the tests' chats/ (never spoken to here), and so is chats/library.json.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990102-';
const DAY = 24 * 60 * 60 * 1000;
let round = 0;
const seedId = (n: number) => `${SEEDED}${String(n).padStart(6, '0')}-${round}`;

function seedChat(n: number, title: string, days: number, agent = { id: 'pi', name: 'pi' }): string {
	const id = seedId(n);
	const at = new Date(Date.now() - days * DAY).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
	return id;
}
function seedLibrary(folders: Array<{ id: string; name: string; parent?: string | null; pinned?: boolean }>, placed: Record<string, object> = {}): void {
	writeFileSync(libraryFile(), JSON.stringify({ folders: folders.map((folder) => ({ parent: null, created: Date.now(), ...folder })), chats: placed, digests: {} }));
}
type Kept = { folders: Array<{ id: string; name: string; parent: string | null; pinned?: boolean; archived?: boolean }>; chats: Record<string, { folder?: string | null; pinned?: boolean; archived?: boolean }> };
const kept = (): Kept => (existsSync(libraryFile()) ? JSON.parse(readFileSync(libraryFile(), 'utf8')) : { folders: [], chats: {} });
function clean(): void {
	rmSync(libraryFile(), { force: true });
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (id.startsWith(SEEDED)) rmSync(join(chats(), id), { recursive: true, force: true });
}

const manager = (page: Page) => page.locator('#chat-manager');
const list = (page: Page) => page.locator('#cm-list');
const pane = (page: Page, place: string) => manager(page).locator(`[data-pane="${place}"]`);
const item = (page: Page, key: string) => list(page).locator(`[data-key="${key}"]`);
const seeded = (page: Page) => list(page).locator(`[data-key^="chat:${SEEDED}"]`);
const chosen = (page: Page) => list(page).locator('[aria-selected="true"]');
const crumbs = (page: Page) => manager(page).locator('.cm-crumbs [data-crumb]');
const address = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const keysOf = (rows: Locator) => rows.evaluateAll((each) => each.map((row) => (row as HTMLElement).dataset.key));

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page.locator('#chat-list')).toBeVisible();
}
async function openManager(page: Page): Promise<void> {
	await page.locator('#open-chat-manager').click();
	await expect(manager(page)).toBeVisible();
}

/**
 * Dragged by the mouse, from one line onto another: a row of the list by its name (pressed on its blank part, a lasso
 * begins, as in Finder).
 */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
	const name = from.locator('.cm-title');
	if (await name.count()) from = name.first();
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
test.beforeEach(async ({ page, request }) => {
	resetFixture();
	clean();
	round = (Date.now() % 1_000_000) + Math.floor(Math.random() * 1000);
	before = new Set(await listed(request));
	// Each test from the list as it comes (the look, the sort and the folders open are kept in the browser).
	await page.addInitScript(() => {
		if (sessionStorage.getItem('cm-test-begun')) return;
		sessionStorage.setItem('cm-test-begun', '1');
		for (const key of ['retainnote.chats.manager.look', 'retainnote.chats.manager.sort', 'retainnote.chats.manager.open']) localStorage.removeItem(key);
	});
});
test.afterEach(async ({ request }) => {
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
	clean();
});

test('opened from the foot of the column (and ⌘⇧O): the tree on the left, a folder chosen, the path; as icons; sorted by a column; kept once reloaded; Escape back to the conversation', async ({ page }) => {
	const deep = seedChat(1, '最里面的', 1);
	seedChat(2, '北京', 2);
	seedChat(3, '安徽', 3);
	seedLibrary([{ id: 'f-1', name: '白庆延计算' }, { id: 'f-2', name: '第二层', parent: 'f-1' }, { id: 'f-3', name: '杂项' }], { [deep]: { folder: 'f-2' } });
	await openChats(page);
	await openManager(page);
	await expect(page.locator('#chat-view')).toBeHidden();
	await expect(page.locator('#chat-manager-title')).toHaveText('对话管理');
	await expect(list(page)).toHaveAttribute('data-place', 'root');
	expect(address(page, 'chats')).toBe('manage');

	// The tree: 第二层 inside 白庆延计算, shown once it is opened.
	await expect(pane(page, 'folder:f-1')).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page, 'folder:f-2')).toHaveCount(0);
	await pane(page, 'folder:f-1').locator('.cm-disclosure').click();
	await expect(pane(page, 'folder:f-2')).toBeVisible();
	await expect(list(page)).toHaveAttribute('data-place', 'root');
	await pane(page, 'folder:f-2').click();
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-2');
	await expect(crumbs(page)).toHaveText(['对话', '白庆延计算', '第二层']);
	await expect(item(page, `chat:${deep}`)).toBeVisible();
	expect(address(page, 'folder')).toBe('f-2');

	// Kept once reloaded: the folder, the tree as it was opened.
	await page.reload();
	await expect(manager(page)).toBeVisible();
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-2');
	await expect(pane(page, 'folder:f-2')).toHaveAttribute('aria-selected', 'true');

	// As icons, and back.
	await page.locator('#cm-look-icons').click();
	await expect(list(page)).toHaveAttribute('data-look', 'icons');
	await expect(list(page).locator('.cm-tile')).toHaveCount(1);
	await page.locator('#cm-look-list').click();
	await expect(list(page).locator('.cm-tile')).toHaveCount(0);

	// The top: the folders first; the newest first, then by name (pinyin), the other way.
	await pane(page, 'root').click();
	await expect(seeded(page)).toHaveCount(2);
	// (杂项, made just now, is newer than what is in 白庆延计算.)
	expect((await keysOf(list(page).locator('[data-key]'))).slice(0, 2)).toEqual(['folder:f-3', 'folder:f-1']);
	await expect.poll(() => keysOf(seeded(page))).toEqual([`chat:${seedId(2)}`, `chat:${seedId(3)}`]);
	await manager(page).locator('[data-sort="name"]').click();
	await expect.poll(() => keysOf(seeded(page))).toEqual([`chat:${seedId(3)}`, `chat:${seedId(2)}`]);
	await manager(page).locator('[data-sort="name"]').click();
	await expect.poll(() => keysOf(seeded(page))).toEqual([`chat:${seedId(2)}`, `chat:${seedId(3)}`]);
	await manager(page).locator('[data-sort="time"]').click();

	// Escape: the conversation again, the address without the manager; ⌘⇧O back where it was.
	await list(page).press('Escape');
	await expect(manager(page)).toBeHidden();
	await expect(page.locator('#chat-view')).toBeVisible();
	expect(address(page, 'chats')).toBeNull();
	await page.keyboard.press('ControlOrMeta+Shift+KeyO');
	await expect(manager(page)).toBeVisible();
	await expect(list(page)).toHaveAttribute('data-place', 'root');
	await page.keyboard.press('ControlOrMeta+Shift+KeyO');
	await expect(manager(page)).toBeHidden();
});

test('chosen with ⌘ and ⇧, dragged onto a folder of the tree; ⌘A, archived and deleted with 撤销 at the foot; 移到…; a folder dragged into another', async ({ page }) => {
	const [a, b, c, d] = [seedChat(1, '甲', 1), seedChat(2, '乙', 2), seedChat(3, '丙', 3), seedChat(4, '丁', 4)];
	seedLibrary([{ id: 'f-a', name: '课题' }, { id: 'f-b', name: '杂项' }]);
	await openChats(page);
	await openManager(page);
	await expect(seeded(page)).toHaveCount(4);

	// A click, ⇧ to 丙: 甲 乙 丙; ⌘ lets 乙 go.
	await item(page, `chat:${a}`).click();
	await item(page, `chat:${c}`).click({ modifiers: ['Shift'] });
	await expect(chosen(page)).toHaveCount(3);
	await item(page, `chat:${b}`).click({ modifiers: ['ControlOrMeta'] });
	await expect(chosen(page)).toHaveCount(2);
	await expect(manager(page).locator('.cm-count-line')).toContainText('已选 2 项');
	// Dragged onto 课题 in the tree: both go.
	await drag(page, item(page, `chat:${c}`), pane(page, 'folder:f-a'));
	await expect.poll(() => [kept().chats[a]?.folder, kept().chats[c]?.folder]).toEqual(['f-a', 'f-a']);
	await expect(seeded(page)).toHaveCount(2);
	expect(kept().chats[b]?.folder ?? null).toBeNull();

	// In 课题: ⌘A, 归档 from the bar; 撤销.
	await pane(page, 'folder:f-a').click();
	await expect(seeded(page)).toHaveCount(2);
	await list(page).focus();
	await page.keyboard.press('ControlOrMeta+a');
	await expect(chosen(page)).toHaveCount(2);
	await manager(page).getByRole('button', { name: '归档', exact: true }).click();
	await expect.poll(() => [kept().chats[a]?.archived, kept().chats[c]?.archived]).toEqual([true, true]);
	await expect(seeded(page)).toHaveCount(0);
	await expect(list(page).locator('.cm-empty')).toContainText('空文件夹');
	const undo = manager(page).locator('.chat-undo');
	await expect(undo).toContainText('归档了 2 个对话');
	await undo.getByRole('button', { name: '撤销' }).click();
	await expect(seeded(page)).toHaveCount(2);

	// Delete (⌫): gone at once, 撤销 brings it back; nothing deleted meanwhile.
	await item(page, `chat:${a}`).click();
	await page.keyboard.press('Backspace');
	await expect(item(page, `chat:${a}`)).toHaveCount(0);
	await expect(undo).toContainText('删除了「甲」');
	await undo.getByRole('button', { name: '撤销' }).click();
	await expect(item(page, `chat:${a}`)).toHaveCount(1);
	expect(existsSync(join(chats(), a))).toBe(true);

	// 移到… from the menu: into 杂项.
	await item(page, `chat:${c}`).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到…' }).click();
	await page.locator('#chat-folder-picker').getByRole('option', { name: '杂项' }).click();
	await expect.poll(() => kept().chats[c]?.folder).toBe('f-b');
	await expect(item(page, `chat:${c}`)).toHaveCount(0);

	// A folder dragged onto another in the tree: inside it; the tree shows it there once opened.
	await drag(page, pane(page, 'folder:f-b'), pane(page, 'folder:f-a'));
	await expect.poll(() => kept().folders.find((folder) => folder.id === 'f-b')?.parent).toBe('f-a');
	await expect(item(page, 'folder:f-b')).toBeVisible();
	await expect(pane(page, 'folder:f-a')).toHaveAttribute('aria-expanded', /true|false/u);
	expect(kept().chats[d]?.folder ?? null).toBeNull();
});

test('＋ begins a conversation in the folder chosen (the column’s ＋ too while it is open there); 新建文件夹 makes one there', async ({ page }) => {
	seedLibrary([{ id: 'f-here', name: '课题' }]);
	await openChats(page);
	await openManager(page);
	await pane(page, 'folder:f-here').click();
	await expect(page.locator('#new-chat')).toHaveAttribute('data-tip', '在「课题」里新建对话');
	await expect(page.locator('#cm-new-chat')).toHaveAttribute('data-tip', '在「课题」里新建对话');
	const was = address(page, 'chat');
	await page.locator('#cm-new-chat').click();
	// The conversation shown, 对话管理 closed.
	await expect(manager(page)).toBeHidden();
	await expect.poll(() => address(page, 'chat')).not.toBe(was);
	const input = page.locator('#chat-view .ai-input .ProseMirror');
	await input.fill('几块 在这里');
	await input.press('Enter');
	const id = address(page, 'chat')!;
	await expect.poll(() => kept().chats[id]?.folder).toBe('f-here');

	// Back where it was (⌘⇧O); 新建文件夹 there, named in place, chosen once made.
	await page.keyboard.press('ControlOrMeta+Shift+KeyO');
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-here');
	await expect(item(page, `chat:${id}`)).toBeVisible();
	await page.locator('#cm-new-folder').click();
	await manager(page).locator('.cm-folder-name').fill('里面的');
	await manager(page).locator('.cm-folder-name').press('Enter');
	await expect.poll(() => kept().folders.find((folder) => folder.name === '里面的')?.parent).toBe('f-here');
	const inner = kept().folders.find((folder) => folder.name === '里面的')!.id;
	await expect(item(page, `folder:${inner}`)).toHaveAttribute('aria-selected', 'true');
});

test('the search finds in every folder, with where each is; cleared, back in the folder; the column’s 「全部 N 个结果」 opens it here', async ({ page }) => {
	seedChat(1, '密度矩阵', 2);
	const scf = seedChat(2, 'SCF 不收敛', 3);
	seedChat(3, '别的事', 4);
	seedLibrary([{ id: 'f-top', name: '课题' }, { id: 'f-hf', name: 'HF 推导', parent: 'f-top' }, { id: 'f-x', name: '杂项' }], { [scf]: { folder: 'f-hf' } });
	await openChats(page);
	await openManager(page);
	await pane(page, 'folder:f-x').click();
	const search = page.locator('#cm-search');
	await search.fill('hf');
	await expect(list(page)).toHaveAttribute('data-place', 'found');
	await expect(item(page, 'folder:f-hf')).toBeVisible();
	await expect(item(page, `chat:${scf}`).locator('.cm-path')).toHaveText('课题 / HF 推导');
	await search.fill('mdjz');
	await expect(seeded(page).locator('.cm-title')).toHaveText(['密度矩阵']);
	await search.fill('没有这种');
	await expect(list(page).locator('.cm-empty')).toContainText('没有找到');
	await search.press('Escape');
	await expect(search).toHaveValue('');
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-x');
	// A folder found, opened: there.
	await search.fill('推导');
	await item(page, 'folder:f-hf').dblclick();
	await expect(search).toHaveValue('');
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-hf');
	await expect(crumbs(page)).toHaveText(['对话', '课题', 'HF 推导']);
	await list(page).press('Escape');

	// The column's filter: found with where each is.
	await (await chatFilter(page)).fill('SCF');
	await expect(page.locator(`#chat-list .chat-row[data-chat="${scf}"] .chat-row-folder`)).toHaveText('课题 / HF 推导');
});

test('the keys: ↑↓ through the rows, Enter into a folder, ⌘↑ up (the folder come out of chosen), ⌘[ ⌘] back and forward; F2 renames; a double-click opens a conversation', async ({ page }) => {
	const inside = seedChat(1, '文件夹里的', 1);
	const first = seedChat(2, '第一个', 2);
	seedChat(3, '第二个', 3);
	seedLibrary([{ id: 'f-k', name: '课题' }], { [inside]: { folder: 'f-k' } });
	await openChats(page);
	await openManager(page);
	await expect(list(page)).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, 'folder:f-k')).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Enter');
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-k');
	await page.keyboard.press('ArrowDown');
	await expect(item(page, `chat:${inside}`)).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ControlOrMeta+ArrowUp');
	await expect(list(page)).toHaveAttribute('data-place', 'root');
	await expect(item(page, 'folder:f-k')).toHaveAttribute('aria-selected', 'true');
	// Gone back and forward once it has where to (its buttons say so).
	await expect(page.locator('#cm-back')).toBeEnabled();
	await page.keyboard.press('ControlOrMeta+BracketLeft');
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-k');
	await expect(page.locator('#cm-forward')).toBeEnabled();
	await page.keyboard.press('ControlOrMeta+BracketRight');
	await expect(list(page)).toHaveAttribute('data-place', 'root');
	await page.locator('#cm-back').click();
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-k');
	await page.locator('#cm-forward').click();
	await expect(list(page)).toHaveAttribute('data-place', 'root');

	// F2: named in place; Escape gives it up, Enter keeps it.
	await item(page, `chat:${seedId(3)}`).click();
	await page.keyboard.press('F2');
	const name = list(page).locator('.cm-name');
	await expect(name).toHaveValue('第二个');
	await name.fill('不要这个名字');
	await name.press('Escape');
	await expect(name).toHaveCount(0);
	await page.keyboard.press('F2');
	await name.fill('改过的名字');
	await name.press('Enter');
	await expect(item(page, `chat:${seedId(3)}`).locator('.cm-title')).toHaveText('改过的名字');
	await expect.poll(() => readFileSync(join(chats(), seedId(3), 'index.md'), 'utf8')).toContain('改过的名字');

	// A double-click opens the conversation: 对话管理 closes.
	await item(page, `chat:${first}`).dblclick();
	await expect(manager(page)).toBeHidden();
	await expect.poll(() => address(page, 'chat')).toBe(first);
});

test('from the column: a pinned folder opens 对话管理 there; 在对话管理中显示 chooses a conversation where it lives', async ({ page }) => {
	const far = seedChat(1, '藏在深处的对话', 3);
	seedLibrary([{ id: 'f-a', name: '甲' }, { id: 'f-b', name: '乙', parent: 'f-a', pinned: true }], { [far]: { folder: 'f-b' } });
	await openChats(page);
	await page.locator('#chat-list .chat-folder-row[data-folder="f-b"]').click();
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-b');
	await expect(crumbs(page)).toHaveText(['对话', '甲', '乙']);
	await list(page).press('Escape');

	// Found in the column (other files' conversations may push it out of 最近).
	await (await chatFilter(page)).fill('藏在深处');
	await page.locator(`#chat-list .chat-row[data-chat="${far}"]`).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在对话管理中显示' }).click();
	await expect(list(page)).toHaveAttribute('data-place', 'folder:f-b');
	await expect(item(page, `chat:${far}`)).toHaveAttribute('aria-selected', 'true');
});

test('a folder of 2000 conversations: a window of rows drawn, as icons too; End goes to the last', async ({ page }) => {
	const many = 2000;
	const fake = Array.from({ length: many }, (_, at) => `chat-19990103-${String(at).padStart(6, '0')}`);
	seedLibrary([{ id: 'f-many', name: '很多' }], Object.fromEntries(fake.map((id) => [id, { folder: 'f-many' }])));
	// The list as the server gives it, with 2000 more made up (only the list: none of them opened).
	await page.route('**/api/retainnote/conversations', async (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		const response = await route.fetch();
		const body = (await response.json()) as { conversations: object[] };
		const base = Date.now() - 400 * DAY;
		const made = fake.map((id, at) => {
			const when = new Date(base - at * 60_000).toISOString();
			return { id, title: `很多对话 ${at}`, agent: { id: 'pi', name: 'pi' }, created: when, updated: when, state: 'saved', onPage: true };
		});
		await route.fulfill({ response, json: { ...body, conversations: [...body.conversations, ...made] } });
	});
	await openChats(page);
	await openManager(page);
	await pane(page, 'folder:f-many').click();
	const rows = list(page).locator('[data-key^="chat:chat-19990103-"]');
	await expect(rows.first()).toBeVisible();
	expect(await rows.count()).toBeLessThan(150);
	expect(await list(page).evaluate((box) => box.scrollHeight)).toBeGreaterThan(many * 30);
	await expect(manager(page).locator('.cm-count-line')).toHaveText('2000 项');
	// End: the oldest chosen, in sight, still a window.
	await list(page).focus();
	await page.keyboard.press('End');
	await expect(item(page, `chat:${fake.at(-1)}`)).toBeVisible();
	await expect(item(page, `chat:${fake.at(-1)}`)).toHaveAttribute('aria-selected', 'true');
	expect(await rows.count()).toBeLessThan(150);
	// As icons: a window of tiles.
	await page.locator('#cm-look-icons').click();
	await expect(list(page).locator('.cm-tile').first()).toBeVisible();
	expect(await list(page).locator('.cm-tile').count()).toBeLessThan(200);
	await list(page).evaluate((box) => (box.scrollTop = box.scrollHeight));
	await expect(item(page, `chat:${fake.at(-1)}`)).toBeVisible();
	// A list asked for as the test ends is let go of.
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('how it looks (light and dark): screenshots when CHAT_MANAGER_SHOTS names a folder', async ({ page }) => {
	const shots = process.env.CHAT_MANAGER_SHOTS;
	test.skip(!shots, 'only when asked for');
	const one = seedChat(1, '密度矩阵怎么收敛', 0.01, { id: 'claude', name: 'Claude' });
	seedChat(2, 'OCR 模型对比', 0.5, { id: 'codex', name: 'Codex' });
	seedChat(3, 'HF 推导的第二步', 2);
	seedChat(4, '周报', 9);
	const five = seedChat(5, 'SCF 不收敛怎么办', 30, { id: 'claude', name: 'Claude' });
	seedChat(6, '翻译一段摘要', 1, { id: 'codex', name: 'Codex' });
	seedLibrary([{ id: 'f-1', name: '课题' }, { id: 'f-2', name: 'HF 推导', parent: 'f-1' }, { id: 'f-3', name: 'OCR 调研' }, { id: 'f-4', name: '杂项', pinned: true }], { [five]: { folder: 'f-2' }, [one]: { pinned: true } });
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.addInitScript(() => localStorage.removeItem('theme'));
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await openChats(page);
		await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
		await openManager(page);
		await pane(page, 'folder:f-1').locator('.cm-disclosure').click();
		await item(page, `chat:${seedId(2)}`).click();
		await item(page, `chat:${seedId(3)}`).click({ modifiers: ['ControlOrMeta'] });
		await page.waitForTimeout(400);
		await page.screenshot({ path: join(shots!, `chat-manager-${theme}.png`) });
		await page.locator('#cm-look-icons').click();
		await page.waitForTimeout(300);
		await page.screenshot({ path: join(shots!, `chat-manager-icons-${theme}.png`) });
		await page.locator('#cm-look-list').click();
		// Escape lets go of those chosen, then goes back to the conversation.
		await list(page).press('Escape');
		await list(page).press('Escape');
		await page.waitForTimeout(300);
		await page.screenshot({ path: join(shots!, `chat-sidebar-${theme}.png`) });
	}
});
