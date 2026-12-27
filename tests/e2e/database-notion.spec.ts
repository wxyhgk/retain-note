import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The database's look and small moves, as Notion's (editor/database/), in a database's own page.

const DB = 'db-look';
const ROWS = ['db-look-a', 'db-look-b', 'db-look-c'];
const page = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const settings = () => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(page(DB))![1]!);
const STATUS = { name: '状态', type: 'select', options: ['未开始', '进行中', '完成'] };

/** The database, of these settings and rows (their values), its own page opened. */
async function open(p: Page, config: object, values: object[] = [{}, {}, {}]): Promise<Locator> {
	values.forEach((props, at) => writeArticle(ROWS[at]!, `---\ntitle: '${'甲乙丙'[at]}'\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\norder: ${(at + 1) * 10}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`));
	writeArticle(DB, `---\ntitle: '看样子'\ndescription: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
	await p.addInitScript(() => void ((window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 200));
	await p.goto(`/retainnote?article=${DB}`);
	const block = editor(p).locator('.database-block');
	await expect(block.locator('.db-bar')).toBeVisible();
	await expect(block.locator('.db-row-icon').first()).toBeVisible();
	return block;
}

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of [DB, ...ROWS]) removeArticle(folder);
});

/** What popped up is gone (it fades; the next opened while it does would be a second one). */
const shut = (p: Page) => expect(p.locator('.db-pop')).toHaveCount(0);
const box = async (part: Locator) => (await part.boundingBox())!;

test('scrolled sideways, the titles and 新建 stay at the left', async ({ page: p }) => {
	const block = await open(p, { columns: Array.from({ length: 8 }, (_, at) => ({ name: `列${at}`, type: 'text' })), view: 'table' });
	const add = block.locator('[data-database-add-row] .db-stays');
	const before = await box(add);
	await block.locator('.db-scroll').evaluate((element) => (element.scrollLeft = 300));
	await expect.poll(async () => (await box(block.locator('[data-column-head="列0"]'))).x).toBeLessThan(before.x + 280 - 200);
	expect(Math.round((await box(add)).x)).toBe(Math.round(before.x));
	// The ring of the cell the keys are at goes under the titles, not over them.
	await block.locator('[data-row="db-look-a"] [data-column="列1"] [data-database-cell]').click();
	await p.keyboard.press('Escape');
	const ringed = block.locator('.db-td.is-cursor');
	await expect(ringed).toHaveAttribute('data-column', '列1');
	const over = await ringed.evaluate((element) => [getComputedStyle(element, '::after').zIndex, getComputedStyle(element.parentElement!.querySelector('.db-td-title')!).zIndex].map(Number));
	expect(over[0]).toBeLessThan(over[1]!);
});

test('each choice its colour, the same in the table, the picker and on the board; its order dragged', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS], views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '板', type: 'board', group: '状态' }] }, [{ 状态: '完成' }, { 状态: '进行中' }, { 状态: '完成' }]);
	const pill = block.locator('[data-row="db-look-a"] .db-pill');
	const tone = (await pill.getAttribute('data-tone'))!;
	expect(tone).toMatch(/^[0-8]$/u);
	expect(tone).not.toBe(await block.locator('[data-row="db-look-b"] .db-pill').getAttribute('data-tone'));
	await expect(block.locator('[data-row="db-look-c"] .db-pill')).toHaveAttribute('data-tone', tone);
	const colour = await pill.evaluate((element) => getComputedStyle(element).backgroundColor);
	// In the picker too; there 完成 dragged above 未开始.
	await block.locator('[data-row="db-look-a"] [data-database-choices]').click();
	const option = (name: string) => p.locator('.db-option-row', { has: p.locator(`[data-database-option="${name}"]`) });
	expect(await option('完成').locator('.db-pill').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(colour);
	await option('完成').dragTo(option('未开始'), { targetPosition: { x: 40, y: 3 } });
	await expect.poll(() => settings().columns[0].options).toEqual(['完成', '未开始', '进行中']);
	await p.keyboard.press('Escape');
	// The board's lists in that order; one dragged by its head after another.
	await block.locator('[data-database-view-tab="板"]').click();
	const lists = () => block.locator('[data-board-list]').evaluateAll((each) => each.map((list) => list.getAttribute('data-board-list')));
	await expect.poll(lists).toEqual(['完成', '未开始', '进行中']);
	await expect(block.locator('[data-board-list="完成"]')).toHaveAttribute('data-tone', tone);
	const to = await box(block.locator('[data-board-list="未开始"]'));
	await block.locator('[data-board-list-head="完成"]').dragTo(block.locator('[data-board-list="未开始"]'), { sourcePosition: { x: 120, y: 15 }, targetPosition: { x: to.width - 10, y: 15 } });
	await expect.poll(lists).toEqual(['未开始', '完成', '进行中']);
	await expect.poll(() => settings().columns[0].options).toEqual(['未开始', '完成', '进行中']);
});

test('rows chosen: the bar over the head, the rows not moved; a choice added to all, a number typed for all', async ({ page: p }) => {
	const block = await open(p, { columns: [{ name: '标签', type: 'multi', options: ['DFT', '文献'] }, { name: '能量', type: 'number' }], view: 'table' }, [{ 标签: ['文献'] }, {}, {}]);
	const row = block.locator('[data-row="db-look-a"]');
	const before = await box(row);
	await row.hover();
	await block.locator('[data-database-choose-row="db-look-a"]').click();
	await block.locator('[data-database-choose-row="db-look-b"]').click();
	await expect(block.locator('[data-database-chosen]')).toContainText('已选 2 行');
	expect((await box(row)).y).toBe(before.y);
	await block.locator('[data-database-chosen-edit]').click();
	await p.locator('[data-database-chosen-column="标签"]').click();
	await p.locator('[data-database-chosen-value="DFT"]').click();
	await expect.poll(() => page('db-look-a')).toContain('"标签": [ "文献", "DFT" ]');
	await expect.poll(() => page('db-look-b')).toContain('"标签": [ "DFT" ]');
	await p.keyboard.press('Escape');
	await block.locator('[data-database-chosen-edit]').click();
	await p.locator('[data-database-chosen-column="能量"]').click();
	await p.locator('[data-database-chosen-input]').fill('-1.5');
	await p.keyboard.press('Enter');
	await expect.poll(() => page('db-look-b')).toContain('"能量": -1.5');
	expect(page('db-look-c')).not.toContain('能量');
	await block.locator('[data-database-chosen-close]').click();
	await expect(block.locator('[data-database-chosen]')).toHaveCount(0);
});

test('the view’s settings, a panel: laid out another way, a column hidden by its eye, put elsewhere, all on their lines, a filter from it; ↑↓ through it', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS, { name: '备注', type: 'text' }], view: 'table' }, [{ 状态: '完成' }, {}, {}]);
	const panel = p.locator('[data-database-settings-page]');
	const heads = () => block.locator('[data-column-head]').evaluateAll((each) => each.map((head) => head.getAttribute('data-column-head')));
	await block.locator('[data-database-settings]').click();
	await expect(panel).toHaveAttribute('data-database-settings-page', 'main');
	await expect(panel.locator('[data-database-shown-menu]')).toContainText('2');
	// 备注 before 状态; then 状态 hidden, there still to be shown again.
	await panel.locator('[data-database-shown-menu]').click();
	const shownRow = (name: string) => panel.locator(`[data-database-shown-row="${name}"]`);
	await shownRow('备注').dragTo(shownRow('状态'), { targetPosition: { x: 40, y: 3 } });
	await expect.poll(heads).toEqual(['标题', '备注', '状态']);
	await panel.locator('[data-database-shown="状态"]').click();
	await expect.poll(heads).toEqual(['标题', '备注']);
	await panel.locator('[data-database-shown-all="show"]').click();
	await expect.poll(heads).toEqual(['标题', '备注', '状态']);
	// ←, then by the keys: ↓ to 布局, ↩.
	await panel.locator('[data-database-settings-back]').click();
	await panel.locator('[data-database-layout-menu]').focus();
	await p.keyboard.press('ArrowDown');
	await expect(panel.locator('[data-database-shown-menu]')).toBeFocused();
	await p.keyboard.press('ArrowUp');
	await p.keyboard.press('Enter');
	await panel.locator('[data-database-wrap-all]').click();
	await expect.poll(() => settings().titleWrap).toBe(true);
	expect(settings().columns.map((column: { wrap?: boolean }) => column.wrap)).toEqual([true, true]);
	await panel.locator('[data-database-layout="board"]').click();
	await expect(block.locator('[data-board-list="完成"]')).toBeVisible();
	// A filter asked for here: the toolbar's list of columns.
	await panel.locator('[data-database-settings-back]').click();
	await panel.locator('[data-database-filter-menu]').click();
	await panel.locator('[data-database-settings-add-filter]').click();
	await p.locator('[data-database-property="状态"]').click();
	await p.locator('[data-database-filter-option="完成"]').click();
	await p.keyboard.press('Escape');
	await expect(block.locator('[data-board-card]')).toHaveCount(1);
	// Opened again: at its first page.
	await block.locator('[data-database-settings]').click();
	await expect(panel).toHaveAttribute('data-database-settings-page', 'main');
	await expect(panel.locator('[data-database-filter-menu]')).toContainText('1');
});

test('sorted by two columns: which decides first dragged by its ⋮⋮; the chips of what is in force in the blue', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS, { name: '能量', type: 'number' }], view: 'table', sorts: [{ column: '能量', dir: 'asc' }, { column: '状态', dir: 'asc' }], filter: [{ column: '状态', op: 'any', value: ['完成', '未开始'] }] }, [{ 状态: '完成', 能量: 1 }, { 状态: '未开始', 能量: 2 }, { 状态: '完成', 能量: 0 }]);
	const order = () => block.locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-look-c', 'db-look-a', 'db-look-b']);
	const blue = await block.locator('[data-database-filter]').evaluate((element) => getComputedStyle(element).color);
	for (const chip of ['[data-database-sort-chip]', '[data-database-filter-chip="状态"]']) await expect(block.locator(chip)).toHaveCSS('color', blue);
	await block.locator('[data-database-sort-chip]').click();
	await p.locator('[data-database-sort-grip="状态"]').dragTo(p.locator('[data-database-sort-row="能量"]'), { targetPosition: { x: 60, y: 3 } });
	await expect.poll(() => settings().sorts.map((sort: { column: string }) => sort.column)).toEqual(['状态', '能量']);
	await expect.poll(order).toEqual(['db-look-b', 'db-look-c', 'db-look-a']);
});

test('a row pressed with the other button: its menu there; a row put over it, with what the filter asks for; opened beside', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS], view: 'table', filter: [{ column: '状态', op: 'any', value: ['完成'] }] }, [{ 状态: '完成' }, { 状态: '完成' }, {}]);
	await expect(block.locator('.database-row')).toHaveCount(2);
	const cell = block.locator('[data-row="db-look-b"] [data-column="状态"]');
	const at = await box(cell);
	await cell.click({ button: 'right', position: { x: 60, y: 10 } });
	const above = p.locator('[data-database-row-action="above"]');
	await expect(above).toBeVisible();
	const menu = await box(p.locator('.db-pop'));
	expect(Math.abs(menu.x - (at.x + 60))).toBeLessThan(4);
	await above.click();
	await expect(block.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('插进来的');
	await p.keyboard.press('Enter');
	await expect(block.locator('.database-title')).toHaveText(['甲', '插进来的', '乙']);
	const made = (await block.locator('.database-row').nth(1).getAttribute('data-row'))!;
	try {
		await expect.poll(() => page(made)).toContain('"状态": "完成"');
		await block.locator('[data-row="db-look-a"] .db-td-title').click({ button: 'right', position: { x: 60, y: 10 } });
		await p.locator('[data-database-row-action="peek"]').click();
		await expect(p.locator('[data-database-peek="db-look-a"]')).toBeVisible();
	} finally {
		removeArticle(made);
	}
});

test('from a column’s menu: what is worked out under it, the rows grouped by it', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS, { name: '能量', type: 'number' }], view: 'table' }, [{ 状态: '完成', 能量: 1 }, { 能量: 2.5 }, {}]);
	await block.locator('[data-column-head="能量"]').click();
	await expect(p.locator('[data-database-group-by]')).toHaveCount(0);
	await p.locator('[data-database-column-calc-menu]').click();
	await p.locator('[data-database-column-calc="sum"]').click();
	await expect(block.locator('[data-database-calc="能量"]')).toContainText('3.5');
	await block.locator('[data-column-head="状态"]').click();
	await p.locator('[data-database-group-by="状态"]').click();
	await expect(block.locator('[data-database-group="完成"] .database-row')).toHaveCount(1);
	await expect.poll(() => settings().tableGroup).toBe('状态');
});

test('the views’ tabs: one dragged before another, the one shown still shown; the menu of one not shown, with the other button', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS], views: [{ id: 'aaaaaa', name: '一', type: 'table' }, { id: 'bbbbbb', name: '二', type: 'table' }, { id: 'cccccc', name: '三', type: 'gallery' }] });
	const tab = (name: string) => block.locator(`[data-database-view-tab="${name}"]`);
	await tab('三').dragTo(tab('一'), { targetPosition: { x: 4, y: 12 } });
	await expect.poll(() => settings().views.map((view: { name: string }) => view.name)).toEqual(['三', '一', '二']);
	await expect(tab('一')).toHaveAttribute('aria-selected', 'true');
	await expect(block.locator('.db-table')).toBeVisible();
	await tab('二').click({ button: 'right' });
	await expect(tab('二')).toHaveAttribute('aria-selected', 'true');
	await expect(p.locator('[data-database-view-name]')).toHaveValue('二');
	await p.locator('[data-database-view-action="delete"]').click();
	await expect.poll(() => settings().views.map((view: { name: string }) => view.name)).toEqual(['三', '一']);
});

test('in a row’s peek: a property renamed from its name, one added there, those hidden listed when asked; in a narrow window, all of it', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS, { name: '备注', type: 'text', hidden: true }], view: 'table' }, [{ 状态: '完成', 备注: '藏着的' }, {}, {}]);
	await block.locator('[data-row="db-look-a"]').hover();
	await block.locator('[data-row="db-look-a"] [data-database-open]').click();
	const peek = p.locator('[data-database-peek="db-look-a"]');
	await expect(peek.locator('.ProseMirror')).toBeVisible();
	await peek.locator('[data-database-peek-property="状态"]').click();
	await p.locator('[data-database-column-name]').fill('进度');
	await p.keyboard.press('Enter');
	await expect(peek.locator('[data-database-peek-property="进度"]')).toBeVisible();
	await expect.poll(() => page('db-look-a')).toContain('"进度": "完成"');
	// A value's picker over the peek, not under it (pressed with the mouse).
	await peek.locator('[data-column="进度"] [data-database-choices]').click();
	await p.locator('[data-database-option="进行中"]').click();
	await expect.poll(() => page('db-look-a')).toContain('"进度": "进行中"');
	await expect(peek.locator('[data-column="备注"]')).toHaveCount(0);
	await peek.locator('[data-database-peek-hidden]').click();
	await expect(peek.locator('[data-column="备注"]')).toContainText('藏着的');
	// Added here: its name typed here (one menu, not the table's behind too).
	await peek.locator('[data-database-peek-add-property]').click();
	await p.locator('[data-database-column-type="number"]').click();
	await expect(p.locator('[data-database-column-name]')).toHaveCount(1);
	await expect(p.locator('[data-database-column-name]')).toBeFocused();
	await p.keyboard.type('能量');
	await p.keyboard.press('Enter');
	await peek.locator('[data-column="能量"] [data-database-cell]').click();
	await p.keyboard.type('7');
	await p.keyboard.press('Enter');
	await expect.poll(() => page('db-look-a')).toContain('"能量": 7');
	await p.setViewportSize({ width: 340, height: 740 });
	await expect.poll(async () => (await box(peek)).width).toBe(340);
	expect(await peek.locator('.db-peek-scroll').evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
	await peek.locator('[data-database-peek-close]').click();
	await expect(peek).toHaveCount(0);
});

test('a narrow window: the tools under the tabs, 新建 on one line, nothing out to the right', async ({ page: p }) => {
	await p.setViewportSize({ width: 340, height: 740 });
	await p.addInitScript(() => localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: false, tab: 'files', width: 340, v: 2 })));
	const block = await open(p, { columns: [STATUS], views: [{ id: 'aaaaaa', name: '全部', type: 'table' }, { id: 'bbbbbb', name: '按状态', type: 'board', group: '状态' }] });
	const tabs = await box(block.locator('.db-tabs'));
	const tools = await box(block.locator('.db-tools'));
	expect(tools.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
	expect(tools.x + tools.width).toBeLessThanOrEqual(340);
	await expect(block.locator('[data-database-view-tab="按状态"]')).toBeInViewport({ ratio: 1 });
	expect((await box(block.locator('[data-database-add]'))).height).toBeLessThan(32);
	expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(340);
	await block.locator('[data-database-settings]').click();
	const panel = await box(p.locator('[data-database-settings-page]'));
	expect(panel.x).toBeGreaterThanOrEqual(0);
	expect(panel.x + panel.width).toBeLessThanOrEqual(340);
});

test('sizes: the head and rows, a new column, a tab, 新建, a choice; a list and its cards; a gallery’s; ⌥ dragging a column narrower than the least', async ({ page: p }) => {
	await p.addInitScript(() => localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: false, tab: 'files', width: 340, v: 2 })));
	const block = await open(p, { columns: [STATUS], views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '板', type: 'board', group: '状态' }, { id: 'cccccc', name: '廊', type: 'gallery' }] }, [{ 状态: '完成' }, { 状态: '进行中' }, {}]);
	const cell = block.locator('[data-row="db-look-a"] [data-column="状态"]');
	const size = async (selector: string) => {
		const { width, height } = await box(block.locator(selector).first());
		return { width: Math.round(width), height: Math.round(height) };
	};
	expect((await size('[data-column-head="状态"]')).height).toBe(36);
	expect((await size('[data-row="db-look-a"]')).height).toBe(37);
	expect(Math.round((await box(cell)).width)).toBe(200);
	expect((await size('.db-tab')).height).toBe(32);
	expect((await size('.db-new')).height).toBe(28);
	expect((await size('.db-pill')).height).toBe(20);
	await expect(block.locator('.db-pill').first()).toHaveCSS('font-size', '14px');
	const narrow = async (by: number, option: boolean) => {
		const handle = await box(block.locator('[data-database-resize="状态"]'));
		const x = handle.x + handle.width / 2;
		if (option) await p.keyboard.down('Alt');
		await p.mouse.move(x, handle.y + 10);
		await p.mouse.down();
		await p.mouse.move(x - by, handle.y + 10, { steps: 4 });
		await p.mouse.up();
		if (option) await p.keyboard.up('Alt');
	};
	await narrow(180, false);
	await expect.poll(async () => Math.round((await box(cell)).width)).toBe(100);
	await narrow(80, true);
	await expect.poll(async () => Math.round((await box(cell)).width)).toBe(60);
	await block.locator('[data-database-view-tab="板"]').click();
	expect((await size('.db-lane')).width).toBe(276);
	expect((await size('.db-lane-head')).height).toBe(40);
	expect((await size('.db-card')).width).toBe(260);
	const lanes = block.locator('.db-lane');
	const [first, second] = [await box(lanes.nth(0)), await box(lanes.nth(1))];
	expect(Math.round(second.x - first.x - first.width)).toBe(12);
	await block.locator('[data-database-view-tab="廊"]').click();
	await expect(block.locator('.db-gallery')).toHaveCSS('column-gap', '16px');
	expect((await size('.db-gallery-card')).width).toBeGreaterThanOrEqual(260);
});

test('the side peek: half the window, its edge dragged or moved with the keys, kept; pressed twice, as at first; in the middle, its text as wide as a page', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS], view: 'table' });
	const window = p.viewportSize()!.width;
	const show = async () => {
		await block.locator('[data-row="db-look-a"]').hover();
		await block.locator('[data-row="db-look-a"] [data-database-open]').click();
		await expect(peek.locator('.ProseMirror')).toBeVisible();
	};
	const peek = p.locator('[data-database-peek="db-look-a"]');
	const width = async () => Math.round((await box(peek)).width);
	await show();
	const usual = Math.max(564, Math.min(window / 2, 980));
	await expect.poll(width).toBe(Math.round(usual));
	// (Slid in.)
	await expect.poll(async () => Math.round((await box(peek)).x)).toBe(Math.round(window - usual));
	const edge = await box(peek.locator('[data-database-peek-edge]'));
	await p.mouse.move(edge.x + 4, 300);
	await p.mouse.down();
	await p.mouse.move(edge.x + 4 - 60, 300, { steps: 4 });
	await p.mouse.up();
	await expect.poll(width).toBe(Math.round(usual) + 60);
	await peek.locator('[data-database-peek-edge]').focus();
	await p.keyboard.press('ArrowRight');
	await expect.poll(width).toBe(Math.round(usual) + 36);
	await peek.locator('[data-database-peek-close]').click();
	await show();
	await expect.poll(width).toBe(Math.round(usual) + 36);
	await peek.locator('[data-database-peek-edge]').dblclick({ position: { x: 4, y: 300 } });
	await expect.poll(width).toBe(Math.round(usual));
	await peek.locator('.db-peek-bar').hover();
	await peek.locator('[data-database-peek-view-trigger]').click();
	await peek.locator('[data-database-peek-mode="center"]').click();
	await expect.poll(width).toBe(960);
	await expect(peek.locator('[data-database-peek-edge]')).toHaveCount(0);
	expect(Math.round((await box(peek.locator('.db-peek-title'))).width)).toBeGreaterThanOrEqual(690);
});

test('a choice’s words over its colour, 4.5 to 1 at the least, each of the nine, light and dark; a list and its cards’ line in its colour', async ({ page: p }, info) => {
	const names = ['文献', '进行中', '未开始', '完成', 'DFT', '过渡态', '溶剂化', '实验', '校对', '归档', '等待', '重算', '失败', '收敛', '初稿', '投稿', '返修', '接收'];
	await p.addInitScript(() => localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: false, tab: 'files', width: 340, v: 2 })));
	const block = await open(p, { columns: [STATUS, { name: '标签', type: 'multi', options: names }, { name: '收敛', type: 'checkbox' }], views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '板', type: 'board', group: '状态' }] }, [{ 状态: '完成', 标签: names.slice(0, 3), 收敛: true }, { 状态: '进行中', 标签: names.slice(3, 6) }, { 状态: '未开始', 标签: names.slice(6, 9) }]);
	// (The one shown already, clicked, would open its menu.)
	const show = async (name: string) => {
		const tab = block.locator(`[data-database-view-tab="${name}"]`);
		if (!(await tab.evaluate((element) => element.classList.contains('is-active')))) await tab.click();
		await expect(tab).toHaveClass(/is-active/u);
	};
	for (const scheme of ['light', 'dark'] as const) {
		await p.emulateMedia({ colorScheme: scheme });
		await expect(p.locator('html')).toHaveAttribute('data-theme', scheme);
		await show('表');
		const chip = block.locator('.db-pill').first();
		await expect(chip).toBeVisible();
		const kinds = await chip.evaluate((element) => {
			// Any colour the browser writes, as it is painted.
			const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
			const light = (color: string) => {
				canvas.fillStyle = color;
				canvas.fillRect(0, 0, 1, 1);
				const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
				return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
			};
			return Array.from({ length: 9 }, (_, tone) => {
				const copy = element.cloneNode(true) as HTMLElement;
				copy.dataset.tone = String(tone);
				element.after(copy);
				const { color, backgroundColor } = getComputedStyle(copy);
				copy.remove();
				const [high, low] = [light(color), light(backgroundColor)].sort((a, b) => b - a);
				return { ground: backgroundColor, contrast: (high! + 0.05) / (low! + 0.05) };
			});
		});
		expect(new Set(kinds.map((kind) => kind.ground)).size).toBe(9);
		for (const kind of kinds) expect(kind.contrast).toBeGreaterThanOrEqual(4.5);
		await p.screenshot({ path: info.outputPath(`table-${scheme}.png`) });
		await show('板');
		const card = block.locator('[data-board-card="db-look-b"]');
		await expect(card).toBeVisible();
		await p.mouse.move(5, 5);
		for (const [part, style] of [['.db-lane', 'backgroundColor'], ['.db-lane .db-card', 'boxShadow']] as const) {
			const seen = await block.locator(part).evaluateAll((all, name) => all.map((element) => getComputedStyle(element)[name]), style);
			expect(new Set(seen).size).toBe(3);
		}
		await p.screenshot({ path: info.outputPath(`board-${scheme}.png`) });
	}
});

test('a choice’s ⋯: another colour, kept in the settings and with it when renamed; taken away once asked; the same from its list on the board and its group in the table', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS], views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '板', type: 'board', group: '状态' }] }, [{ 状态: '完成' }, { 状态: '进行中' }, {}]);
	const cell = block.locator('[data-row="db-look-a"] [data-database-choices]');
	const edit = (option: string) => p.locator(`[data-database-option-menu="${option}"]`);
	const colour = (name: string) => p.locator(`[data-database-option-color="${name}"]`);
	await cell.click();
	await p.locator('.db-option-row', { has: p.locator('[data-database-option="完成"]') }).hover();
	await edit('完成').click();
	await expect(p.locator('[data-database-option-color]')).toHaveCount(9);
	// The one it has ticked; another.
	await colour('red').click();
	await expect(colour('red').locator('svg')).toHaveCount(1);
	await expect(p.locator('.db-menu-note svg')).toHaveCount(1);
	await expect(cell.locator('.db-pill')).toHaveAttribute('data-tone', '8');
	await expect.poll(() => settings().columns[0].colors).toEqual({ 完成: 'red' });
	await p.locator('[data-database-option-name]').fill('做完');
	await p.keyboard.press('Enter');
	await expect.poll(() => settings().columns[0]).toEqual({ name: '状态', type: 'select', options: ['未开始', '进行中', '做完'], colors: { 做完: 'red' } });
	await expect.poll(() => page('db-look-a')).toContain('做完');
	// (Esc closes the menu on top, then the list of choices.)
	await p.keyboard.press('Escape');
	await shut(p);
	// The table grouped by it: its ⋯ and + at the group's head.
	await block.locator('[data-column-head="状态"]').click();
	await p.locator('[data-database-group-by="状态"]').click();
	const group = block.locator('[data-database-group="进行中"]');
	await group.locator('.db-group-head').hover();
	await edit('进行中').click();
	await colour('green').click();
	await expect(group.locator('.db-group-head .db-pill')).toHaveAttribute('data-tone', '6');
	await p.keyboard.press('Escape');
	await shut(p);
	await expect(edit('进行中')).toBeFocused();
	// The board: the list and its cards in that colour; 未开始 taken away from its list's ⋯, once asked.
	await block.locator('[data-database-view-tab="板"]').click();
	await expect(block.locator('[data-board-list="做完"]')).toHaveAttribute('data-tone', '8');
	await block.locator('[data-board-list="未开始"]').hover();
	await edit('未开始').click();
	await p.locator('[data-database-delete-option]').click();
	await expect(block.locator('[data-board-list="未开始"]')).toBeVisible();
	await p.locator('[data-database-confirm-delete-option]').click();
	await expect(block.locator('[data-board-list="未开始"]')).toHaveCount(0);
	await expect.poll(() => settings().columns[0].options).toEqual(['进行中', '做完']);
});

test('a card’s menu, from its ⋯, the other button and the keys: its link copied, a copy of it made, where to move it asked; the arrows from card to card', async ({ page: p, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const block = await open(p, { columns: [STATUS], views: [{ id: 'bbbbbb', name: '板', type: 'board', group: '状态' }, { id: 'cccccc', name: '画廊', type: 'gallery' }] }, [{ 状态: '完成' }, { 状态: '完成' }, { 状态: '进行中' }]);
	const card = (row: string) => block.locator(`[data-board-card="${row}"]`);
	const action = (name: string) => p.locator(`[data-database-row-action="${name}"]`);
	await card('db-look-a').hover();
	await p.locator('[data-database-card-menu="db-look-a"]').click();
	await action('link').click();
	expect(await p.evaluate(() => navigator.clipboard.readText())).toBe('[甲](/blog/db-look-a/)');
	// (The menu's: the card not opened.)
	await shut(p);
	await expect(p.locator('[data-database-peek]')).toHaveCount(0);
	// By the keys: ← to the list before, ↑↓ in a list, ⇧F10 its menu, Esc back on it, ↩ opened.
	await card('db-look-a').focus();
	await p.keyboard.press('ArrowDown');
	await expect(card('db-look-b')).toBeFocused();
	await p.keyboard.press('ArrowLeft');
	await expect(card('db-look-c')).toBeFocused();
	await p.keyboard.press('Shift+F10');
	await expect(action('peek')).toBeVisible();
	await p.keyboard.press('Escape');
	await shut(p);
	await expect(card('db-look-c')).toBeFocused();
	await p.keyboard.press('Enter');
	await expect(p.locator('[data-database-peek="db-look-c"]')).toBeVisible();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-peek]')).toHaveCount(0);
	try {
		await card('db-look-a').click({ button: 'right' });
		await action('duplicate').click();
		await expect(block.locator('[data-board-list="完成"] .db-card-title')).toHaveText(['甲', '甲（副本）', '乙']);
		expect(page('db-look-a-copy')).toMatch(/^parent: ['"]?db-look['"]?$/mu);
		// The gallery's cards have it too; 移到… asks where, and says what ↩ does.
		await block.locator('[data-database-view-tab="画廊"]').click();
		await block.locator('[data-gallery-card="db-look-b"]').hover();
		await p.locator('[data-database-card-menu="db-look-b"]').click();
		await action('move').click();
		await expect(p.locator('#quick-find-dialog')).toContainText('移动');
		await p.locator('#quick-find-dialog .quick-find-item', { hasText: '最上层' }).click();
		await expect(block.locator('[data-gallery-card="db-look-b"]')).toHaveCount(0);
		await expect.poll(() => page('db-look-b')).not.toContain('parent:');
	} finally {
		removeArticle('db-look-a-copy');
	}
});

test('a column’s menu: copied with its values; the order in force ticked, let go of when pressed again; back from its workings; 标题’s own; a view’s settings from its tab', async ({ page: p }) => {
	const block = await open(p, { columns: [STATUS, { name: '能量', type: 'number' }], view: 'table' }, [{ 能量: 3 }, { 能量: 1 }, {}]);
	const head = (name: string) => block.locator(`[data-column-head="${name}"]`);
	await head('能量').click();
	await p.locator('[data-database-duplicate-column]').click();
	await expect.poll(() => settings().columns.map((column: { name: string }) => column.name)).toEqual(['状态', '能量', '能量 副本']);
	await expect.poll(() => page('db-look-a')).toContain('"能量 副本": 3');
	await expect(block.locator('[data-row="db-look-b"] [data-column="能量 副本"]')).toHaveText('1');
	await shut(p);
	await head('能量').click();
	await p.locator('[data-database-sort-asc]').click();
	await shut(p);
	await expect(block.locator('.database-title')).toHaveText(['乙', '甲', '丙']);
	await head('能量').click();
	await expect(p.locator('[data-database-sort-asc] .db-menu-note svg')).toHaveCount(1);
	await expect(p.locator('[data-database-sort-desc] .db-menu-note svg')).toHaveCount(0);
	await p.locator('[data-database-sort-asc]').click();
	await expect(block.locator('.database-title')).toHaveText(['甲', '乙', '丙']);
	await shut(p);
	await head('能量').click();
	await p.locator('[data-database-column-calc-menu]').click();
	await p.locator('[data-database-menu-back]').click();
	await expect(p.locator('[data-database-column-name]')).toBeVisible();
	await p.keyboard.press('Escape');
	await shut(p);
	await head('标题').click();
	await p.locator('[data-database-column-calc-menu]').click();
	await p.locator('[data-database-column-calc="unique"]').click();
	await expect.poll(() => settings().calcs).toEqual({ 标题: 'unique' });
	await shut(p);
	await head('标题').click();
	await p.locator('[data-database-insert-first]').click();
	await expect.poll(() => settings().columns.map((column: { name: string }) => column.name)).toEqual(['文字', '状态', '能量', '能量 副本']);
	await p.keyboard.press('Escape');
	await shut(p);
	await block.locator('[data-database-view-tab]').click();
	await p.locator('[data-database-view-action="settings"]').click();
	await expect(p.locator('[data-database-settings-page="main"]')).toBeVisible();
});

test('a database that cannot be read says so, and is read again when asked', async ({ page: p }) => {
	let broken = true;
	await p.route('**/api/retainnote/databases/db-look', (route) => (broken && route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"读不了"}' }) : route.continue()));
	writeArticle(DB, `---\ntitle: '看样子'\ndescription: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n{"columns":[],"view":"table"}\n\`\`\`\n`);
	await p.goto(`/retainnote?article=${DB}`);
	const block = editor(p).locator('.database-block');
	await expect(block.getByRole('alert')).toContainText('读不了');
	broken = false;
	await block.locator('[data-database-retry]').click();
	await expect(block.getByRole('alert')).toHaveCount(0);
	await expect(block.locator('[data-database-add-row]')).toBeVisible();
});

test('no row passes the filter: said so', async ({ page: p }) => {
	writeArticle(ROWS[0]!, `---\ntitle: '甲'\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\n---\n\n正文。\n`);
	writeArticle(DB, `---\ntitle: '看样子'\ndescription: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify({ columns: [STATUS], view: 'table', filter: [{ column: '状态', op: 'any', value: ['完成'] }] })}\n\`\`\`\n`);
	await p.goto(`/retainnote?article=${DB}`);
	await expect(editor(p).locator('.database-block [data-database-none]')).toHaveText('没有符合条件的行');
});

test('settings broken by hand: said so, not a table with no columns; mended there, all of it back', async ({ page: p }) => {
	const front = (title: string, type = '') => `---\ntitle: '${title}'\ndescription: ''\npubDate: 2026-10-01\ndraft: true\n${type}parent: retainnote-fixture\n---\n\n`;
	writeArticle(ROWS[0]!, `---\ntitle: '甲'\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\nprops: { 状态: 完成 }\n---\n\n正文。\n`);
	writeArticle(DB, `${front('看样子', 'type: database\n')}\`\`\`database\n{"columns": [{"name": "状态", "type": "select", "options": ["完成"]}\n\`\`\`\n`);
	await p.addInitScript(() => void ((window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 200));
	await p.goto(`/retainnote?article=${DB}`);
	const block = editor(p).locator('.database-block');
	await expect(block.locator('[data-database-broken]')).toContainText('写坏了');
	await expect(block.locator('.database-row')).toHaveCount(0);
	const mend = block.locator('[data-database-mend]');
	await expect(mend).toBeDisabled();
	await block.locator('textarea').fill('{"columns": [{"name": "状态", "type": "select", "options": ["完成"]}]}');
	await mend.click();
	await expect(block.locator('.database-row .db-pill')).toHaveText(['完成']);
	await expect.poll(() => page(DB)).toContain('"完成"]}]}');
	expect(settings().columns).toHaveLength(1);
});

test('values not as their columns have them are shown as they are written, the same in the table and on a card', async ({ page: p }) => {
	const columns = [{ name: '年份', type: 'select', options: ['2024'] }, { name: '能量', type: 'number' }, { name: '完成', type: 'checkbox' }, { name: '说明', type: 'text' }];
	const values = [{ 年份: 2024, 能量: 0.30000000000000004, 完成: 'yes', 说明: { a: 1 } }];
	const block = await open(p, { columns, view: 'table' }, values);
	const row = block.locator('.database-row').first();
	await expect(row.locator('.db-pill')).toHaveText(['2024']);
	await expect(row.locator('[data-column="能量"]')).toHaveText('0.3');
	// Edited, it is there to its last digit.
	await row.locator('[data-column="能量"] [data-database-cell]').click();
	await expect(p.locator('.db-cell-edit :is(input, textarea)')).toHaveValue('0.30000000000000004');
	await p.keyboard.press('Escape');
	await expect(row.locator('[data-column="说明"]')).toHaveText('{"a":1}');
	await expect(row.getByRole('checkbox', { checked: true })).toHaveCount(0);
	await open(p, { columns, view: 'gallery' }, values);
	const card = block.locator('.db-gallery-card').first();
	await expect(card.locator('.db-pill')).toHaveText(['2024']);
	await expect(card).toContainText('0.3');
	await expect(card).toContainText('{"a":1}');
	await expect(card).not.toContainText('完成');
});

test('新建 at the top puts the row first, the + under the rows last; on a board, so in its list', async ({ page: p }) => {
	const columns = [STATUS];
	const made = () => readdirSync(process.env.RETAINNOTE_BLOG_DIR!).filter((folder) => !had.includes(folder));
	const values = [{ 状态: '完成' }, { 状态: '完成' }];
	const block = await open(p, { columns, view: 'table' }, values);
	const had = readdirSync(process.env.RETAINNOTE_BLOG_DIR!);
	const rows = block.locator('.database-row');
	try {
		await block.locator('.db-new').getByRole('button', { name: '新建', exact: true }).first().click();
		await expect(rows).toHaveCount(3);
		await p.keyboard.type('最前');
		await p.keyboard.press('Enter');
		await expect(rows.first()).toContainText('最前');
		await p.keyboard.press('Escape');
		await block.locator('[data-database-add-row]').click();
		await expect(rows).toHaveCount(4);
		await p.keyboard.type('最后');
		await p.keyboard.press('Enter');
		await expect(rows.last()).toContainText('最后');
		await expect(rows.first()).toContainText('最前');
		await open(p, { columns, view: 'board', group: '状态' }, values);
		const lane = block.locator('[data-board-list="完成"]');
		await expect(lane.locator('.db-card')).toHaveCount(2);
		await lane.getByRole('button', { name: '在这一组新建' }).click();
		await expect(lane.locator('.db-card')).toHaveCount(3);
		await expect(lane.locator('.db-card').nth(1)).toContainText('甲');
	} finally {
		for (const folder of made()) removeArticle(folder);
	}
});
