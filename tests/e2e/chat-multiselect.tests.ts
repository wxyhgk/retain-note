import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// Several conversations chosen at once, as in Finder: in the left column's short list (⌘-click, ⇧-click; dragged
// together onto a folder, their menu, ⌫, Escape) and in 对话管理 (⌘ ⇧ in every place: the top, 最近, 已归档, what the
// search found; the lasso, pressed on empty space and dragged, in the list and as icons, scrolling itself, out of sight
// in a folder of 2000; a row's name still dragged to move it). Run in Chromium (chat-multiselect.spec.ts) and WebKit,
// the Mac app's (chat-multiselect-webkit.spec.ts). The conversations are made up, kept in the tests' chats/ (never
// spoken to here), and so is chats/library.json.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const libraryFile = () => join(chats(), 'library.json');
const SEEDED = 'chat-19990104-';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
let round = 0;
const seedId = (n: number) => `${SEEDED}${String(n).padStart(6, '0')}-${round}`;

/** A conversation spoken in `hours` before a day from now (newer than what the tests' other files made): its id. */
function seedChat(n: number, title: string, hours: number): string {
	const id = seedId(n);
	const at = new Date(Date.now() + DAY - hours * HOUR).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } }, { kind: 'message', id: 'm0', text: '好的。' }];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
	return id;
}
function seedLibrary(folders: Array<{ id: string; name: string; parent?: string | null; pinned?: boolean }>, placed: Record<string, object> = {}): void {
	writeFileSync(libraryFile(), JSON.stringify({ folders: folders.map((folder) => ({ parent: null, created: Date.now(), ...folder })), chats: placed, digests: {} }));
}
type Kept = { folders: Array<{ id: string; name: string; parent: string | null }>; chats: Record<string, { folder?: string | null; pinned?: boolean; archived?: boolean }> };
const kept = (): Kept => (existsSync(libraryFile()) ? JSON.parse(readFileSync(libraryFile(), 'utf8')) : { folders: [], chats: {} });
const folderOf = (id: string) => kept().chats[id]?.folder ?? null;
function clean(): void {
	rmSync(libraryFile(), { force: true });
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (id.startsWith(SEEDED)) rmSync(join(chats(), id), { recursive: true, force: true });
}

const column = (page: Page) => page.locator('#chat-list');
const row = (page: Page, id: string) => column(page).locator(`.chat-row[data-chat="${id}"] .chat-row-box`);
const chosenInColumn = (page: Page) => column(page).locator('[data-selected]');
const manager = (page: Page) => page.locator('#chat-manager');
const list = (page: Page) => page.locator('#cm-list');
const pane = (page: Page, place: string) => manager(page).locator(`[data-pane="${place}"]`);
const item = (page: Page, key: string) => list(page).locator(`[data-key="${key}"]`);
const chosen = (page: Page) => list(page).locator('[aria-selected="true"]');
const countLine = (page: Page) => manager(page).locator('.cm-count-line');

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(column(page)).toBeVisible();
}
async function openManager(page: Page): Promise<void> {
	if (!(await manager(page).isVisible())) await page.locator('#open-chat-manager').click();
	await expect(manager(page)).toBeVisible();
}

/** Dragged by the mouse, from (a point of) one element onto another. */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
	const start = (await from.boundingBox())!;
	await page.mouse.move(start.x + Math.min(12, start.width / 2), start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(start.x + Math.min(12, start.width / 2), start.y + start.height / 2 + 8, { steps: 4 });
	await to.hover();
	const end = (await to.boundingBox())!;
	await page.mouse.move(end.x + end.width / 2 + 2, end.y + end.height / 2, { steps: 3 });
	await page.mouse.up();
}
/** A point inside an element: `x`, `y` as fractions of its width and height (or px from its right when negative). */
async function pointIn(target: Locator, x: number, y = 0.5): Promise<{ x: number; y: number }> {
	const box = (await target.boundingBox())!;
	return { x: x < 0 ? box.x + box.width + x : box.x + box.width * x, y: box.y + box.height * y };
}
/** A lasso: pressed at `from`, dragged to `to` in steps, let go (or held, `hold`). */
async function lasso(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, { hold = false } = {}): Promise<void> {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + (to.x - from.x) / 4, from.y + (to.y - from.y) / 4, { steps: 3 });
	await expect(list(page).locator('.cm-lasso')).toBeVisible();
	await page.mouse.move(to.x, to.y, { steps: 6 });
	if (hold) return;
	await page.mouse.up();
	await expect(list(page).locator('.cm-lasso')).toHaveCount(0);
}

/** The tests, for the file that runs them in its browser. */
export function multiselectTests(): void {
	let before = new Set<string>();
	const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);
	test.beforeEach(async ({ page, request }) => {
		resetFixture();
		clean();
		round = (Date.now() % 1_000_000) + Math.floor(Math.random() * 1000);
		before = new Set(await listed(request));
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

	test('the column: ⌘ and ⇧ choose several (a plain click still opens one); dragged together onto a pinned folder and onto 对话管理’s tree; their menu; ⌫ deletes them with 撤销; Escape lets go', async ({ page }) => {
		const [a, b, c, d] = [seedChat(1, '多选甲', 1), seedChat(2, '多选乙', 2), seedChat(3, '多选丙', 3), seedChat(4, '多选丁', 4)];
		seedLibrary([{ id: 'f-pin', name: '收着', pinned: true }, { id: 'f-other', name: '别处' }]);
		await openChats(page);
		await expect(row(page, d)).toBeVisible();

		// A plain click opens 甲 (chosen alone, as always); ⇧ to 丙: 甲 乙 丙; ⌘ lets 乙 go, takes 丁.
		// (Again, should the new conversation AI 问答 begins with come after the click: still shown a moment later.)
		await expect(async () => {
			await row(page, a).click();
			await page.waitForTimeout(1500);
			await expect(row(page, a)).toHaveAttribute('aria-current', 'true', { timeout: 500 });
		}).toPass();
		await expect(chosenInColumn(page)).toHaveCount(0);
		await row(page, c).click({ modifiers: ['Shift'] });
		await expect(chosenInColumn(page)).toHaveCount(3);
		await row(page, b).click({ modifiers: ['ControlOrMeta'] });
		await row(page, d).click({ modifiers: ['ControlOrMeta'] });
		await expect.poll(() => chosenInColumn(page).evaluateAll((rows) => rows.map((each) => each.closest<HTMLElement>('[data-chat]')?.dataset.chat))).toEqual([a, c, d]);
		// Still 甲 shown: choosing opened nothing.
		await expect(row(page, a)).toHaveAttribute('aria-current', 'true');

		// Dragged (丁, one of them) onto the pinned folder: all three go.
		await drag(page, row(page, d), column(page).locator('.chat-folder-row[data-folder="f-pin"]'));
		await expect.poll(() => [folderOf(a), folderOf(b), folderOf(c), folderOf(d)]).toEqual(['f-pin', null, 'f-pin', 'f-pin']);
		// Escape lets go of them.
		await row(page, d).focus();
		await page.keyboard.press('Escape');
		await expect(chosenInColumn(page)).toHaveCount(0);

		// Their menu: for both (甲 shown joins the first ⌘-click); 置顶 pins both.
		await row(page, b).click({ modifiers: ['ControlOrMeta'] });
		await expect(chosenInColumn(page)).toHaveCount(2);
		await row(page, b).click({ button: 'right' });
		await page.getByRole('menuitem', { name: '置顶（2 个）' }).click();
		await expect.poll(() => [kept().chats[a]?.pinned, kept().chats[b]?.pinned]).toEqual([true, true]);

		// ⌫: both gone at once, 撤销 under the list brings them back; nothing deleted meanwhile.
		await row(page, c).click();
		await expect(row(page, c)).toHaveAttribute('aria-current', 'true');
		await row(page, d).click({ modifiers: ['ControlOrMeta'] });
		await expect(chosenInColumn(page)).toHaveCount(2);
		await expect(row(page, d)).toBeFocused();
		await page.keyboard.press('Backspace');
		await expect(row(page, c)).toHaveCount(0);
		await expect(row(page, d)).toHaveCount(0);
		const undo = page.locator('.chat-undo');
		await expect(undo).toContainText('删除了 2 个对话');
		await undo.getByRole('button', { name: '撤销' }).click();
		await expect(row(page, c)).toHaveCount(1);
		await expect(row(page, d)).toHaveCount(1);
		expect(existsSync(join(chats(), c))).toBe(true);

		// Dragged from the column onto a folder of 对话管理's tree: both go.
		await row(page, a).click();
		await row(page, b).click({ modifiers: ['ControlOrMeta'] });
		await expect(chosenInColumn(page)).toHaveCount(2);
		await page.keyboard.press('ControlOrMeta+Shift+KeyO');
		await expect(manager(page)).toBeVisible();
		await expect(chosenInColumn(page)).toHaveCount(2);
		await drag(page, row(page, b), pane(page, 'folder:f-other'));
		await expect.poll(() => [folderOf(a), folderOf(b)]).toEqual(['f-other', 'f-other']);
	});

	test('对话管理: ⌘ and ⇧ choose at the top, in 最近, in 已归档 and in what the search found', async ({ page }) => {
		const [a, b, c, d] = [seedChat(1, '多选甲', 1), seedChat(2, '多选乙', 2), seedChat(3, '多选丙', 3), seedChat(4, '多选丁', 4)];
		const [e, f] = [seedChat(5, '多选戊', 5), seedChat(6, '多选己', 6)];
		seedLibrary([{ id: 'f-x', name: '杂项' }], { [e]: { archived: true }, [f]: { archived: true } });
		await openChats(page);
		await openManager(page);
		const check = async () => {
			await item(page, `chat:${a}`).click();
			await item(page, `chat:${c}`).click({ modifiers: ['Shift'] });
			await expect(chosen(page)).toHaveCount(3);
			await item(page, `chat:${b}`).click({ modifiers: ['ControlOrMeta'] });
			await item(page, `chat:${d}`).click({ modifiers: ['ControlOrMeta'] });
			await expect.poll(() => chosen(page).evaluateAll((rows) => rows.map((each) => (each as HTMLElement).dataset.key))).toEqual([`chat:${a}`, `chat:${c}`, `chat:${d}`]);
			await expect(countLine(page)).toContainText('已选 3 项');
		};
		// The top (对话).
		await pane(page, 'root').click();
		await expect(list(page)).toHaveAttribute('data-place', 'root');
		await check();
		// 最近.
		await pane(page, 'recent').click();
		await expect(list(page)).toHaveAttribute('data-place', 'recent');
		await expect(chosen(page)).toHaveCount(0);
		await check();
		// What the search found.
		await page.locator('#cm-search').fill('多选');
		await expect(list(page)).toHaveAttribute('data-place', 'found');
		await check();
		await page.locator('#cm-search').press('Escape');
		// 已归档.
		await pane(page, 'archived').click();
		await expect(list(page)).toHaveAttribute('data-place', 'archived');
		await item(page, `chat:${e}`).click();
		await item(page, `chat:${f}`).click({ modifiers: ['ControlOrMeta'] });
		await expect(chosen(page)).toHaveCount(2);
		// ⌘ lets 己 go (the run now from it); ⇧ to 戊: both.
		await item(page, `chat:${f}`).click({ modifiers: ['ControlOrMeta'] });
		await expect(chosen(page)).toHaveCount(1);
		await item(page, `chat:${e}`).click({ modifiers: ['Shift'] });
		await expect(chosen(page)).toHaveCount(2);
	});

	test('对话管理’s lasso in the list: from a row’s blank part, what it touches chosen; ⌘ adds; a click on empty space lets go; a row’s name still dragged to move it', async ({ page }) => {
		const ids = Array.from({ length: 6 }, (_, at) => seedChat(at + 1, `套索 ${at + 1}`, at + 1));
		seedLibrary([{ id: 'f-l', name: '套索' }, { id: 'f-m', name: '放这里' }], Object.fromEntries(ids.map((id) => [id, { folder: 'f-l' }])));
		await openChats(page);
		await openManager(page);
		await pane(page, 'folder:f-l').click();
		await expect(list(page)).toHaveAttribute('data-place', 'folder:f-l');
		await expect(list(page).locator('[data-key^="chat:"]')).toHaveCount(6);

		// From row 2's blank end (its status column) down to row 4: 2, 3, 4 chosen; nothing moved.
		await lasso(page, await pointIn(item(page, `chat:${ids[1]}`), -20), await pointIn(item(page, `chat:${ids[3]}`), 0.6));
		await expect.poll(() => chosen(page).evaluateAll((rows) => rows.map((each) => (each as HTMLElement).dataset.key))).toEqual([ids[1], ids[2], ids[3]].map((id) => `chat:${id}`));
		expect(ids.map(folderOf)).toEqual(ids.map(() => 'f-l'));
		// No words chosen on the page by it.
		expect(await page.evaluate(() => String(window.getSelection() ?? ''))).toBe('');

		// ⌘ held: row 6 added, those chosen kept; from below the last row (empty space) up into it.
		await page.keyboard.down('ControlOrMeta');
		const below = await pointIn(item(page, `chat:${ids[5]}`), 0.5, 2.5);
		await lasso(page, below, await pointIn(item(page, `chat:${ids[5]}`), 0.5, 0.5));
		await page.keyboard.up('ControlOrMeta');
		await expect(chosen(page)).toHaveCount(4);
		await expect(item(page, `chat:${ids[5]}`)).toHaveAttribute('aria-selected', 'true');
		await expect(countLine(page)).toContainText('已选 4 项');

		// A click on empty space: let go of.
		await page.mouse.click(below.x, below.y);
		await expect(chosen(page)).toHaveCount(0);

		// Pressed on a row's name: dragged to move it, not a lasso.
		await drag(page, item(page, `chat:${ids[0]}`).locator('.cm-title'), pane(page, 'folder:f-m'));
		await expect.poll(() => folderOf(ids[0]!)).toBe('f-m');
		await expect(item(page, `chat:${ids[0]}`)).toHaveCount(0);
	});

	test('对话管理’s lasso as icons: from the gaps between the tiles; ⇧ adds', async ({ page }) => {
		const ids = Array.from({ length: 6 }, (_, at) => seedChat(at + 1, `图标 ${at + 1}`, at + 1));
		seedLibrary([{ id: 'f-i', name: '图标' }], Object.fromEntries(ids.map((id) => [id, { folder: 'f-i' }])));
		await openChats(page);
		await openManager(page);
		await pane(page, 'folder:f-i').click();
		await page.locator('#cm-look-icons').click();
		await expect(list(page).locator('.cm-tile')).toHaveCount(6);
		const tile = (n: number) => item(page, `chat:${ids[n]}`);
		const [first, second] = [(await tile(0).boundingBox())!, (await tile(1).boundingBox())!];
		// Between the first two tiles, down and across to the third: the second and third (the first not touched).
		const gap = { x: (first.x + first.width + second.x) / 2, y: first.y + 6 };
		await lasso(page, gap, await pointIn(tile(2), 0.5, 0.5));
		await expect.poll(() => chosen(page).evaluateAll((tiles) => tiles.map((each) => (each as HTMLElement).dataset.key))).toEqual([`chat:${ids[1]}`, `chat:${ids[2]}`]);
		// ⇧: from the list's padding left of the first tile, into it: added.
		await page.keyboard.down('Shift');
		await lasso(page, { x: first.x - 3, y: first.y + first.height - 4 }, await pointIn(tile(0), 0.3, 0.7));
		await page.keyboard.up('Shift');
		await expect(chosen(page)).toHaveCount(3);
		await expect(tile(0)).toHaveAttribute('aria-selected', 'true');
	});

	test('对话管理’s lasso in a folder of 2000: it scrolls itself near the bottom; those scrolled out of sight are chosen too', async ({ page }) => {
		const many = 2000;
		const fake = Array.from({ length: many }, (_, at) => `chat-19990105-${String(at).padStart(6, '0')}`);
		seedLibrary([{ id: 'f-many', name: '很多' }], Object.fromEntries(fake.map((id) => [id, { folder: 'f-many' }])));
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
		await expect(countLine(page)).toHaveText('2000 项');
		const at = (n: number) => item(page, `chat:${fake[n]}`);
		const box = (await list(page).boundingBox())!;
		// From row 3's blank end, down past the list's bottom, held there: it scrolls itself.
		await lasso(page, await pointIn(at(2), -20), { x: box.x + box.width - 40, y: box.y + box.height + 12 }, { hold: true });
		await expect.poll(() => list(page).evaluate((element) => element.scrollTop), { timeout: 20_000 }).toBeGreaterThan(3000);
		await page.mouse.up();
		await expect(list(page).locator('.cm-lasso')).toHaveCount(0);
		const words = (await countLine(page).textContent()) ?? '';
		const count = Number(/已选 (\d+) 项/u.exec(words)?.[1]);
		expect(count).toBeGreaterThan(100);
		// Still a window of rows drawn.
		expect(await list(page).locator('[data-key]').count()).toBeLessThan(150);
		// The first and the last chosen, and one between that was scrolled past: chosen; those either side not.
		const last = 2 + count - 1;
		const look = async (n: number, selected: boolean) => {
			await list(page).evaluate((element, top) => (element.scrollTop = top), Math.max(0, n * 30 - 200));
			await expect(at(n)).toHaveAttribute('aria-selected', String(selected));
		};
		await look(1, false);
		await look(2, true);
		await look(Math.floor((2 + last) / 2), true);
		await look(last, true);
		await look(last + 1, false);
		// A list asked for as the test ends is let go of.
		await page.unrouteAll({ behavior: 'ignoreErrors' });
	});
}
