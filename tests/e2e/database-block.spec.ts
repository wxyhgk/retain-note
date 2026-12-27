import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, writeArticle, menuBranch } from './retainnote.ts';

// 数据库 (editor/database/, server/articles/databases.mjs), as Notion's: a page of its own, the pages under it its rows,
// shown in another page by a block naming it; columns of kinds, named in their menu; values in the rows' own pages;
// sorted, filtered, searched; columns renamed, of another kind, hidden, taken away (the rows with them); a board by a
// choice; rows dragged, deleted.

const page = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
/** The database the tests' rows are of (its page, under the fixture). */
const DB = 'db-table';
/** A row of it; with `parent` null, a page under the fixture. */
const row = (slug: string, title: string, props = '', order = 0, parent: string | null = DB) =>
	writeArticle(slug, `---\ntitle: ${title}\npubDate: 2026-10-01\ndraft: true\nparent: ${parent ?? 'retainnote-fixture'}\n${order ? `order: ${order}\n` : ''}${props ? `props: ${props}\n` : ''}---\n\n正文。\n`);
/** The database, of these settings, shown at the end of the fixture. */
const database = (config: object) => {
	writeArticle(DB, `---\ntitle: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
	appendToFixture(`\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n`);
};
const ROWS = ['db-row-a', 'db-row-b', 'db-row-c', DB];

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of readdirSync(process.env.RETAINNOTE_BLOG_DIR!)) if (ROWS.includes(folder) || folder.startsWith('note-')) removeArticle(folder);
});

const block = (p: Page) => editor(p).locator('.database-block');

async function insertDatabase(p: Page): Promise<void> {
	await editor(p).locator('p', { hasText: '结尾段落' }).click();
	await p.keyboard.press('End');
	await p.keyboard.press('Enter');
	await p.keyboard.type('/数据库');
	await expect(p.locator('.milkdown-slash-menu .menu-groups [data-index] .menu-item-label').first()).toHaveText('数据库');
	await p.waitForTimeout(100);
	await p.keyboard.press('Enter');
}

/** A column added by +: its kind picked, then named in the menu it opens with. */
async function addColumn(p: Page, name: string, type: string): Promise<void> {
	await block(p).locator('[data-database-add-column]').click();
	await p.locator(`[data-database-column-type="${type}"]`).click();
	const field = p.locator('[data-database-column-name]');
	await expect(field).toBeFocused();
	await field.fill(name);
	await p.keyboard.press('Enter');
	await expect(block(p).locator(`[data-column-head="${name}"]`)).toBeVisible();
}

test('/数据库: a database of its own made under this page, shown here; columns added and named; rows made under it, their values in their pages; sorted; its whole page', async ({ page: p }) => {
	row('db-row-a', '一个子页面', '', 0, null);
	await openRetainNote(p);
	await insertDatabase(p);
	await expect(block(p)).toHaveAttribute('data-database', /^note-/u);
	// As Notion's: the keys in its name to be typed, the block not chosen (framed).
	await expect(block(p).locator('[data-database-title]')).toBeFocused();
	await expect(block(p)).not.toHaveClass(/is-selected/u);
	const made = (await block(p).getAttribute('data-database'))!;
	expect(page(made)).toMatch(/^type: database$/mu);
	expect(page(made)).toMatch(/^parent: retainnote-fixture$/mu);
	await expect(block(p).locator('.database-row')).toHaveCount(0);
	await addColumn(p, '能量', 'number');
	await addColumn(p, '方法', 'select');

	// Rows made: pages under it, their titles typed in the table.
	for (const title of ['TS1 优化', 'IM1 优化']) {
		await block(p).locator('[data-database-add-row]').click();
		await expect(block(p).locator('[data-database-input]')).toBeFocused();
		await p.keyboard.type(title);
		await p.keyboard.press('Enter');
		await expect(block(p).locator('.database-title', { hasText: title })).toBeVisible();
	}
	await expect(block(p).locator('.database-row')).toHaveCount(2);
	// Made last, as typed: not first, nor by their titles.
	await expect(block(p).locator('.database-title')).toHaveText(['TS1 优化', 'IM1 优化']);
	const second = (await block(p).locator('.database-row').nth(1).getAttribute('data-row'))!;
	expect(page(second)).toMatch(new RegExp(`^parent: "?${made}"?$`, 'mu'));

	await block(p).locator(`[data-row="${second}"] [data-column="能量"] [data-database-cell]`).click();
	await expect(p.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('-76.52');
	await p.keyboard.press('Enter');
	await expect.poll(() => page(second)).toContain('props: { "能量": -76.52 }');

	// A choice typed: made, chosen, the picker gone (one choice).
	await block(p).locator(`[data-row="${second}"] [data-column="方法"] [data-database-choices]`).click();
	await p.keyboard.type('PBE0');
	await expect(p.locator('[data-database-create-option]')).toBeVisible();
	await p.keyboard.press('Enter');
	await expect.poll(() => page(second)).toContain('"方法": "PBE0"');
	await expect(p.locator('[data-database-new-option]')).toHaveCount(0);
	await expect(block(p).locator(`[data-row="${second}"] [data-column="方法"] .db-pill`)).toHaveText('PBE0');

	// Sorted by 能量 from its menu: the row with none last; the order a chip under the toolbar; its settings its page's.
	await block(p).locator('[data-column-head="能量"]').click();
	await p.locator('[data-database-sort-asc]').click();
	await expect(block(p).locator('.database-row').first()).toHaveAttribute('data-row', second);
	await expect(block(p).locator('[data-database-sort-chip]')).toContainText('能量');
	await expect.poll(() => page(made)).toMatch(/```database\n\{\n {2}"columns": \[[\s\S]*"name": "能量",[\s\S]*"sorts": \[\n {4}\{\n {6}"column": "能量",\n {6}"dir": "asc"/u);

	// Its name typed above it: its page's title. This page: a block naming it, nothing more.
	await block(p).locator('[data-database-title]').fill('计算记录');
	await p.keyboard.press('Enter');
	await expect.poll(() => page(made)).toContain("title: '计算记录'");
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toContain(`\`\`\`database\n{"source":"${made}"}\n\`\`\``);
	// In the tree: the page under this one that is no row a page still; the database a page, its rows under it, folded.
	await expect(p.locator('#article-list .page-item[data-slug="db-row-a"]')).toBeVisible();
	await expect(p.locator(`#article-list .page-item[data-slug="${second}"]`)).toHaveCount(0);
	const node = p.locator(`#article-list .page-item.is-database[data-slug="${made}"]`);
	await expect(node).toContainText('计算记录');
	await expect(node.locator('.page-count')).toHaveText('2');
	await node.hover();
	await node.locator('.page-toggle').click();
	await expect(p.locator(`#article-list .page-item[data-slug="${second}"]`)).toBeVisible();

	// Its whole page: the database the page, its name the page's title (none above it).
	await block(p).locator('[data-database-open-page]').click();
	await expect(p.locator('#article-title-input')).toHaveValue('计算记录');
	const own = editor(p).locator('.database-block.is-own');
	await expect(own.locator('.database-row')).toHaveCount(2);
	await expect(own.locator('[data-database-title]')).toHaveCount(0);
	await expect(own.locator('[data-database-sort-chip]')).toContainText('能量');
});

test('a block from before databases were pages: made one as it is shown (a page under this one), its rows under it, the block naming it', async ({ page: p }) => {
	const legacy = (slug: string, title: string, props: string, order: number) =>
		writeArticle(slug, `---\ntitle: ${title}\npubDate: 2026-10-01\ndraft: true\nparent: retainnote-fixture\norder: ${order}\ndatabase: olddb001\n${props ? `props: ${props}\n` : ''}---\n\n正文。\n`);
	legacy('db-row-a', 'A', '{ "能量": -1 }', 10);
	legacy('db-row-b', 'B', '', 20);
	row('db-row-c', '普通页面', '', 0, null);
	appendToFixture('\n```database\n' + JSON.stringify({ id: 'olddb001', title: '旧的', columns: [{ name: '能量', type: 'number' }], view: 'table' }, null, 2) + '\n```\n');
	await openRetainNote(p, { settled: false });
	await expect(block(p).locator('.database-row')).toHaveCount(2);
	await expect(block(p).locator('[data-row="db-row-a"] [data-column="能量"]')).toHaveText('-1');
	const made = (await block(p).getAttribute('data-database'))!;
	expect(made).toMatch(/^note-/u);
	expect(page(made)).toContain("title: '旧的'");
	expect(page('db-row-a')).toMatch(new RegExp(`^parent: "?${made}"?$`, 'mu'));
	expect(page('db-row-a')).not.toMatch(/^database:/mu);
	expect(page('db-row-c')).toMatch(/^parent: retainnote-fixture$/mu);
	await expect(block(p).locator('[data-database-title]')).toHaveValue('旧的');
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(savedMarkdown).toContain(`{"source":"${made}"}`);
	await expect(p.locator(`#article-list .page-item.is-database[data-slug="${made}"]`)).toContainText('旧的');
});

test('a whole-page database made from the tree: its columns and rows made in it, its settings an edit of its page; a block naming one gone says so', async ({ page: p }) => {
	await openRetainNote(p);
	const fixture = p.locator('#article-list .page-item[data-slug="retainnote-fixture"]');
	await fixture.hover();
	await fixture.locator('.page-more').click();
	await (await menuBranch(p, '在下面新建', '在下面新建数据库')).click();
	// Opened, its title to type; the database the page.
	await expect(p.locator('#article-title-input')).toBeFocused();
	await p.keyboard.type('文献');
	const own = editor(p).locator('.database-block.is-own');
	await expect(own).toBeVisible();
	const made = (await own.getAttribute('data-database'))!;
	expect(page(made)).toMatch(/^type: database$/mu);
	await own.locator('[data-database-add-column]').click();
	await p.locator('[data-database-column-type="number"]').click();
	await p.locator('[data-database-column-name]').fill('年份');
	await p.keyboard.press('Enter');
	await own.locator('[data-database-add-row]').click();
	await expect(own.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('Hartree–Fock 综述');
	await p.keyboard.press('Enter');
	await expect(own.locator('.database-row')).toHaveCount(1);
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page(made)).toMatch(/^title: ["']文献["']$/mu);
	expect(page(made)).toMatch(/^type: database$/mu);
	await expect.poll(() => page(made)).toMatch(/"name": "年份",\n\s+"type": "number"/u);
	// Not shown in the page it is under: only in the tree, there.
	expect(page('retainnote-fixture')).not.toContain(made);
	await expect(p.locator(`#article-list .page-item.is-database[data-slug="${made}"]`)).toContainText('文献');

	// A block naming a database not there.
	appendToFixture('\n```database\n{"source":"no-such-db"}\n```\n');
	await openRetainNote(p);
	await expect(block(p).locator('[data-database-missing]')).toContainText('no-such-db');
});

test('a column renamed, of another kind, a choice renamed, hidden, taken away: the rows’ pages with it', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "方法": "PBE0", "能量": "-1.5", "备注": "x" }');
	row('db-row-b', 'B', '{ "方法": "B3LYP", "能量": "很低" }');
	database({ columns: [{ name: '方法', type: 'select', options: ['PBE0', 'B3LYP'] }, { name: '能量', type: 'text' }, { name: '备注', type: 'text' }], view: 'table' });
	await openRetainNote(p);
	await expect(block(p).locator('.database-row')).toHaveCount(2);

	await block(p).locator('[data-column-head="方法"]').click();
	await p.locator('[data-database-column-name]').fill('泛函');
	await p.keyboard.press('Enter');
	await expect.poll(() => page('db-row-a')).toContain('"泛函": "PBE0"');
	await expect(block(p).locator('[data-column-head="泛函"]')).toBeVisible();

	// 文字 → 数字: what is a number kept as one, the rest gone.
	await block(p).locator('[data-column-head="能量"]').click();
	await p.locator('[data-database-column-type-menu]').click();
	await p.locator('[data-database-column-type="number"]').click();
	await p.keyboard.press('Escape');
	await expect.poll(() => page('db-row-a')).toContain('"能量": -1.5');
	await expect.poll(() => page('db-row-b')).not.toContain('能量');

	// A choice renamed in its ⋯: in the rows that have it.
	await block(p).locator('[data-row="db-row-a"] [data-column="泛函"] [data-database-choices]').click();
	const option = p.locator('.db-option-row', { has: p.locator('[data-database-option="PBE0"]') });
	await option.hover();
	await option.locator('.db-option-more').click();
	await p.locator('[data-database-option-name]').fill('PBE0-D3');
	await p.keyboard.press('Enter');
	await expect.poll(() => page('db-row-a')).toContain('"泛函": "PBE0-D3"');
	await p.keyboard.press('Escape');

	// Hidden from ⋯, then taken away from its menu (asked first).
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-shown-menu]').click();
	await p.locator('[data-database-shown="能量"]').click();
	await p.keyboard.press('Escape');
	await expect(block(p).locator('[data-column-head="能量"]')).toHaveCount(0);
	await block(p).locator('[data-column-head="备注"]').click();
	await p.locator('[data-database-delete-column]').click();
	await p.locator('[data-database-confirm-delete]').click();
	await expect(block(p).locator('[data-column-head="备注"]')).toHaveCount(0);
	await expect.poll(() => page('db-row-a')).not.toContain('备注');
});

test('filtered by a chip (a choice, a number), searched', async ({ page: p }) => {
	row('db-row-a', 'TS1', '{ "方法": "B3LYP", "能量": -76.4 }');
	row('db-row-b', 'IM1', '{ "方法": "PBE0", "能量": -76.5 }');
	row('db-row-c', 'TS2', '{ "方法": "B3LYP" }');
	database({ columns: [{ name: '方法', type: 'select', options: ['B3LYP', 'PBE0'] }, { name: '能量', type: 'number' }], view: 'table' });
	await openRetainNote(p);
	await expect(block(p).locator('.database-row')).toHaveCount(3);

	await block(p).locator('[data-database-filter]').click();
	await p.locator('[data-database-property="方法"]').click();
	await p.locator('[data-database-filter-option="B3LYP"]').click();
	await expect(block(p).locator('.database-row')).toHaveCount(2);
	await expect(block(p).locator('[data-database-filter-chip="方法"]')).toContainText('B3LYP');
	await p.keyboard.press('Escape');

	await block(p).locator('[data-database-add-filter]').click();
	await p.locator('[data-database-property="能量"]').click();
	await p.locator('[data-database-filter-op]').selectOption('lt');
	await p.locator('[data-database-filter-value]').fill('-76');
	await expect(block(p).locator('.database-row')).toHaveCount(1);
	await p.keyboard.press('Escape');
	await expect(block(p).locator('[data-database-filter-chip="能量"]')).toContainText('< -76');

	// The chips taken away, then searched.
	for (const column of ['能量', '方法']) {
		await block(p).locator(`[data-database-filter-chip="${column}"]`).click();
		await p.locator('[data-database-remove-filter]').click();
	}
	await expect(block(p).locator('.database-row')).toHaveCount(3);
	await block(p).locator('[data-database-search]').click();
	await p.keyboard.type('pbe');
	await expect(block(p).locator('.database-row')).toHaveCount(1);
	await expect(block(p).locator('[data-database-count]')).toHaveText(/^计数\s*1$/u);
});

test('the board: lists by a choice; a card dragged to another list takes its choice; a list added', async ({ page: p }) => {
	row('db-row-a', 'TS1', '{ "状态": "在算" }');
	row('db-row-b', 'IM1', '{ "状态": "完成" }');
	database({ columns: [{ name: '状态', type: 'select', options: ['在算', '完成'] }], view: 'table' });
	await openRetainNote(p);
	// The view's layout made a board (its menu, from its tab).
	await block(p).locator('[data-database-view-tab="表格"]').click();
	await p.locator('[data-database-view-layout="board"]').click();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-view-name]')).toHaveCount(0);
	await expect(block(p).locator('[data-board-list="在算"] [data-board-card]')).toHaveCount(1);
	await block(p).locator('[data-board-card="db-row-a"]').dragTo(block(p).locator('[data-board-list="完成"]'));
	await expect(block(p).locator('[data-board-list="完成"] [data-board-card]')).toHaveCount(2);
	await expect.poll(() => page('db-row-a')).toContain('"状态": "完成"');

	await block(p).locator('[data-database-new-group]').click();
	await p.keyboard.type('排队');
	await p.keyboard.press('Enter');
	await expect(block(p).locator('[data-board-list="排队"]')).toBeVisible();
});

test('a row dragged by its ⋮⋮ to another place; deleted from its menu', async ({ page: p }) => {
	row('db-row-a', 'A', '', 10);
	row('db-row-b', 'B', '', 20);
	row('db-row-c', 'C', '', 30);
	database({ columns: [], view: 'table' });
	await openRetainNote(p);
	const order = () => block(p).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-row-a', 'db-row-b', 'db-row-c']);
	await block(p).locator('[data-row="db-row-c"]').hover();
	await block(p).locator('[data-row="db-row-c"] [data-database-row-handle]').dragTo(block(p).locator('[data-row="db-row-a"]'), { targetPosition: { x: 40, y: 4 } });
	await expect.poll(order).toEqual(['db-row-c', 'db-row-a', 'db-row-b']);
	// The tree's order too, kept in the pages.
	await expect.poll(pagesOrder).toEqual(['db-row-c', 'db-row-a', 'db-row-b']);

	await block(p).locator('[data-row="db-row-b"]').hover();
	await block(p).locator('[data-row="db-row-b"] [data-database-row-handle]').click();
	await p.locator('[data-database-delete-row]').click();
	await p.locator('#delete-page-all').click();
	await expect(block(p).locator('.database-row')).toHaveCount(2);
});

/** The rows in the order their pages say (`order:`). */
function pagesOrder(): string[] {
	const orderOf = (slug: string) => Number(/^order: (\S+)$/mu.exec(page(slug))?.[1] ?? Infinity);
	return ROWS.filter((slug) => slug !== DB).sort((a, b) => orderOf(a) - orderOf(b));
}

test('a press in the database leaves the page where it is (the editor not focused, not scrolled back to its caret)', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "状态": "在算" }');
	database({ columns: [{ name: '状态', type: 'select', options: ['在算'] }], view: 'board', group: '状态' });
	await openRetainNote(p);
	await editor(p).locator('p', { hasText: '开头段落' }).click();
	const card = block(p).locator('[data-board-card="db-row-a"]');
	await card.scrollIntoViewIfNeeded();
	const scroll = p.locator('.editor-scroll');
	const before = await scroll.evaluate((element) => element.scrollTop);
	const box = (await card.boundingBox())!;
	await p.mouse.move(box.x + 20, box.y + 10);
	await p.mouse.down();
	await p.waitForTimeout(300);
	expect(await scroll.evaluate((element) => element.scrollTop)).toBe(before);
	await p.mouse.up();
});

test('a row’s own page: the database’s columns under its title, a value changed there saved with the page, a choice added to the database', async ({ page: p }) => {
	row('db-row-a', 'TS1 优化', '{ "方法": "B3LYP", "能量": -76.4, "收敛": true }');
	database({ columns: [{ name: '方法', type: 'select', options: ['B3LYP'] }, { name: '能量', type: 'number' }, { name: '收敛', type: 'checkbox' }, { name: '藏起来', type: 'text', hidden: true }], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-row="db-row-a"]').hover();
	await block(p).locator('[data-row="db-row-a"] [data-database-open]').click();
	// Beside the table first (its side peek); its whole page from there.
	await p.locator('[data-database-peek-page]').click();
	await expect(p.locator('#article-title-input')).toHaveValue('TS1 优化');
	// In the tree: its database left folded (as Notion's sidebar), marked as holding the page open.
	await expect(p.locator(`#article-list .page-item.is-database[data-slug="${DB}"]`)).toHaveClass(/holds-open/u);
	await expect(p.locator('#article-list .page-item[data-slug="db-row-a"]')).toHaveCount(0);
	const properties = p.locator('[data-database-properties]');
	await expect(properties.locator('[data-row-property]')).toHaveText(['方法', '能量', '收敛']);
	await expect(properties.locator('[data-row-value="能量"]')).toHaveValue('-76.4');
	await expect(properties.locator('[data-row-value="收敛"] [role="checkbox"]')).toHaveAttribute('aria-checked', 'true');

	await properties.locator('[data-row-value="能量"]').fill('-76.41');
	await p.keyboard.press('Enter');
	await properties.locator('[data-row-value="收敛"] [role="checkbox"]').click();
	await properties.locator('[data-row-value="方法"]').click();
	await p.keyboard.type('PBE0');
	await p.keyboard.press('Enter');
	await expect(properties.locator('[data-row-value="方法"] .db-pill')).toHaveText('PBE0');
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page('db-row-a')).toContain('props: { "方法": "PBE0", "能量": -76.41 }');
	// The new choice is the database's: in its page.
	await expect.poll(() => page(DB)).toMatch(/"options": \[\n\s+"B3LYP",\n\s+"PBE0"\n\s+\]/u);
});

test('the title column and a column made wider by their right edge dragged, kept in the settings', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "备注": "x" }');
	database({ columns: [{ name: '备注', type: 'text' }], view: 'table' });
	await openRetainNote(p);
	const drag = async (name: string, by: number) => {
		const cell = block(p).locator(`[data-row="db-row-a"] [data-column="${name}"]`);
		const before = (await cell.boundingBox())!.width;
		const handle = block(p).locator(`[data-database-resize="${name}"]`);
		await handle.scrollIntoViewIfNeeded();
		const box = (await handle.boundingBox())!;
		await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await p.mouse.down();
		await p.mouse.move(box.x + box.width / 2 + by / 2, box.y + box.height / 2, { steps: 4 });
		await p.mouse.move(box.x + box.width / 2 + by, box.y + box.height / 2, { steps: 4 });
		await p.mouse.up();
		await expect.poll(async () => Math.round((await cell.boundingBox())!.width)).toBe(Math.round(before + by));
	};
	await drag('标题', 120);
	await expect.poll(() => page(DB)).toContain('"titleWidth": 400');
	await drag('备注', -60);
	await expect.poll(() => page(DB)).toMatch(/"name": "备注",\n\s+"type": "text",\n\s+"width": 140/u);
	// Narrower than the least: the least.
	await drag('标题', -400 + 100);
	await expect.poll(() => page(DB)).toContain('"titleWidth": 100');
});

test('a column on as many lines as its values take, from its menu; the titles too', async ({ page: p }) => {
	row('db-row-a', '一个很长很长的标题，长到一行放不下，看它是不是换行显示出来', '{ "备注": "也很长的一段备注文字，一行放不下，要换行才能看全" }');
	database({ columns: [{ name: '备注', type: 'text' }], view: 'table' });
	await openRetainNote(p);
	const cell = block(p).locator('[data-row="db-row-a"] [data-column="备注"]');
	const before = (await cell.boundingBox())!.height;
	await block(p).locator('[data-column-head="备注"]').click();
	await p.locator('[data-database-wrap="备注"]').click();
	await p.keyboard.press('Escape');
	await expect.poll(async () => (await cell.boundingBox())!.height).toBeGreaterThan(before + 10);
	await block(p).locator('[data-column-head="标题"]').click();
	await p.locator('[data-database-wrap="标题"]').click();
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page(DB)).toMatch(/"name": "备注",\n\s+"type": "text",\n\s+"wrap": true[\s\S]*"titleWrap": true/u);
});

test('the table from the keys, as a spreadsheet: moved through, typed in, a box ticked, a block copied, a block pasted (rows made)', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "能量": -1 }', 10);
	row('db-row-b', 'B', '', 20);
	database({ columns: [{ name: '能量', type: 'number' }, { name: '收敛', type: 'checkbox' }, { name: '方法', type: 'select', options: ['PBE0'] }], view: 'table' });
	await openRetainNote(p);
	const cell = (slug: string, column: string) => block(p).locator(`[data-row="${slug}"] > [data-column="${column}"]`);
	// A cell clicked: typed in; Esc: chosen, the keys the table's.
	await cell('db-row-a', '能量').locator('[data-database-cell]').click();
	await expect(p.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.press('Escape');
	await expect(cell('db-row-a', '能量')).toHaveClass(/is-cursor/u);
	await expect(block(p).locator('.db-table')).toBeFocused();
	// ↓ and a digit: the cell below typed in, beginning with it.
	await p.keyboard.press('ArrowDown');
	await expect(cell('db-row-b', '能量')).toHaveClass(/is-cursor/u);
	await p.keyboard.type('7');
	await expect(p.locator('[data-database-input]')).toHaveValue('7');
	await p.keyboard.type('.5');
	await p.keyboard.press('Enter');
	await expect.poll(() => page('db-row-b')).toContain('"能量": 7.5');
	await expect(block(p).locator('.db-table')).toBeFocused();
	// → and Space: the box ticked.
	await p.keyboard.press('ArrowRight');
	await p.keyboard.press(' ');
	await expect.poll(() => page('db-row-b')).toContain('"收敛": true');
	// Enter on a choice: its picker.
	await p.keyboard.press('ArrowRight');
	await p.keyboard.press('Enter');
	await expect(p.locator('[data-database-option="PBE0"]')).toBeVisible();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-option="PBE0"]')).toBeHidden();

	// A block chosen (a click, ⇧ and a click), copied as a spreadsheet's cells.
	await cell('db-row-a', '标题').click({ position: { x: 4, y: 10 } });
	await cell('db-row-b', '能量').click({ modifiers: ['Shift'] });
	await expect(block(p).locator('.is-in-range')).toHaveCount(4);
	const copied = await block(p).locator('.db-table').evaluate((table) => {
		const data = new DataTransfer();
		table.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
		return data.getData('text/plain');
	});
	expect(copied).toBe('A\t-1\nB\t7.5');

	// A spreadsheet's block pasted from the cell chosen: the rows there changed, one more made; a choice new, added.
	await cell('db-row-a', '能量').click({ position: { x: 4, y: 10 } });
	await p.keyboard.press('Escape');
	await block(p).locator('.db-table').evaluate((table) => {
		const data = new DataTransfer();
		data.setData('text/plain', '-76.41\tyes\tB3LYP\r\n-76.52\tno\tPBE0\r\n-1.5\t✓\tB3LYP\r\n');
		table.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	});
	await expect.poll(() => page('db-row-a')).toContain('props: { "能量": -76.41, "收敛": true, "方法": "B3LYP" }');
	await expect.poll(() => page('db-row-b')).toContain('props: { "能量": -76.52, "方法": "PBE0" }');
	await expect(block(p).locator('.database-row')).toHaveCount(3);
	await expect(block(p).locator('.database-row').nth(2).locator('[data-column="能量"]')).toHaveText('-1.5');
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page(DB)).toMatch(/"options": \[\n\s+"PBE0",\n\s+"B3LYP"\n\s+\]/u);
});

test('under each column, what is worked out of it: chosen from its kind’s, kept in the block, as the rows filtered', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "能量": -76.4, "方法": "PBE0" }', 10);
	row('db-row-b', 'B', '{ "能量": -76.6, "方法": "B3LYP" }', 20);
	database({ columns: [{ name: '能量', type: 'number' }, { name: '方法', type: 'select', options: ['PBE0', 'B3LYP'] }], view: 'table' });
	await openRetainNote(p);
	await expect(block(p).locator('[data-database-count]')).toHaveText(/^计数\s*2$/u);
	await block(p).locator('[data-database-calc="能量"]').click();
	await expect(p.locator('[data-database-calc-kind]')).toHaveText(['不计算', '计数', '已填', '为空', '不重复', '已填占比', '为空占比', '求和', '平均', '中位数', '最小', '最大', '范围']);
	await p.locator('[data-database-calc-kind="sum"]').click();
	await expect(block(p).locator('[data-database-calc="能量"]')).toHaveText(/^求和\s*-153$/u);
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page(DB)).toMatch(/"calcs": \{\n\s+"能量": "sum"\n\s+\}/u);
});

test('rows chosen by their boxes (⇧, a run of them): a value set in all, deleted together', async ({ page: p }) => {
	row('db-row-a', 'A', '', 10);
	row('db-row-b', 'B', '', 20);
	row('db-row-c', 'C', '', 30);
	database({ columns: [{ name: '方法', type: 'select', options: ['PBE0', 'B3LYP'] }, { name: '备注', type: 'text' }], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-row="db-row-a"]').hover();
	await block(p).locator('[data-database-choose-row="db-row-a"]').click();
	await block(p).locator('[data-database-choose-row="db-row-c"]').click({ modifiers: ['Shift'] });
	await expect(block(p).locator('.database-row.is-chosen')).toHaveCount(3);
	await block(p).locator('[data-database-choose-row="db-row-b"]').click();
	await expect(block(p).locator('[data-database-chosen]')).toContainText('已选 2 行');

	await block(p).locator('[data-database-chosen-edit]').click();
	await p.locator('[data-database-chosen-column="方法"]').click();
	await p.locator('[data-database-chosen-value="B3LYP"]').click();
	await expect.poll(() => page('db-row-a')).toContain('"方法": "B3LYP"');
	await expect.poll(() => page('db-row-c')).toContain('"方法": "B3LYP"');
	expect(page('db-row-b')).not.toContain('方法');

	await block(p).locator('[data-database-chosen-delete]').click();
	await p.locator('#delete-page-all').click();
	await expect(block(p).locator('.database-row')).toHaveCount(1);
	await expect(block(p).locator('[data-database-chosen]')).toHaveCount(0);
	// The box at the head: all the rows.
	await block(p).locator('[data-database-choose-all]').click();
	await expect(block(p).locator('.database-row.is-chosen')).toHaveCount(1);
	await p.keyboard.press('Escape');
});

test('the table grouped by a choice: each group its rows, folded, its 新建 with its choice', async ({ page: p }) => {
	row('db-row-a', 'A', '{ "状态": "完成" }', 10);
	row('db-row-b', 'B', '{ "状态": "进行中" }', 20);
	row('db-row-c', 'C', '{ "状态": "完成" }', 30);
	database({ columns: [{ name: '状态', type: 'select', options: ['进行中', '完成'] }], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-table-group-menu]').click();
	await p.locator('[data-database-table-group="状态"]').click();
	await p.keyboard.press('Escape');
	const group = (value: string) => block(p).locator(`[data-database-group="${value}"]`);
	await expect(group('进行中').locator('.database-row')).toHaveCount(1);
	await expect(group('完成').locator('.database-row')).toHaveCount(2);
	await expect(group('完成').locator('.db-group-count')).toHaveText('2');
	await group('完成').locator('[data-database-group-toggle="完成"]').click();
	await expect(group('完成').locator('.database-row')).toHaveCount(0);
	await group('进行中').locator('[data-database-group-add="进行中"]').click();
	await expect(p.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('D');
	await p.keyboard.press('Enter');
	await expect(group('进行中').locator('.database-row')).toHaveCount(2);
	await p.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => page(DB)).toContain('"tableGroup": "状态"');
});

test('a row opened beside the table: its title, its values changed as in the table, its text written there (saved as it goes to the next row); closed; its whole page instead, as set', async ({ page: p }) => {
	writeArticle('db-row-a', '---\ntitle: TS1 优化\npubDate: 2026-10-01\ndraft: true\nparent: db-table\norder: 10\nprops: { "能量": -76.4 }\n---\n\n用 **B3LYP** 优化，$E = -76.4$。\n');
	row('db-row-b', 'IM1 优化', '', 20);
	database({ columns: [{ name: '能量', type: 'number' }, { name: '收敛', type: 'checkbox' }], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-row="db-row-a"]').hover();
	await block(p).locator('[data-row="db-row-a"] [data-database-open]').click();
	const peek = p.locator('[data-database-peek="db-row-a"]');
	await expect(peek.locator('[data-database-peek-title]')).toHaveValue('TS1 优化');
	// Its text in an editor of its own, as the page's.
	const writing = peek.locator('[data-database-peek-editor] .ProseMirror');
	await expect(writing.locator('strong')).toHaveText('B3LYP');
	await expect(writing.locator('.katex')).toBeVisible();
	await writing.locator('p', { hasText: '优化' }).click();
	await p.keyboard.press('End');
	await p.keyboard.press('Enter');
	await p.keyboard.type('在旁边写的一句。');
	// A value changed there: in its page, and in the table.
	await peek.locator('[data-column="收敛"] [data-database-checkbox]').click();
	await expect.poll(() => page('db-row-a')).toContain('"收敛": true');
	await expect(block(p).locator('[data-row="db-row-a"] [data-column="收敛"] [data-database-checkbox]')).toHaveAttribute('aria-checked', 'true');
	await peek.locator('[data-database-peek-title]').fill('TS1 再优化');
	await peek.locator('[data-database-peek-title]').press('Enter');
	await expect.poll(() => page('db-row-a')).toContain("title: 'TS1 再优化'");
	// ↓: the next row, what was written saved first (its words, nothing else of the page changed).
	await peek.locator('[data-database-peek-next]').click();
	await expect(p.locator('[data-database-peek="db-row-b"] [data-database-peek-title]')).toHaveValue('IM1 优化');
	await expect.poll(() => page('db-row-a')).toContain('用 **B3LYP** 优化，$E = -76.4$。\n\n在旁边写的一句。\n');
	await expect(p.locator('[data-database-peek="db-row-b"] [data-database-peek-editor] .ProseMirror')).toContainText('正文。');
	// Back: what was written there.
	await p.locator('[data-database-peek-prev]').click();
	await expect(p.locator('[data-database-peek="db-row-a"] [data-database-peek-editor] .ProseMirror')).toContainText('在旁边写的一句。');
	await p.locator('[data-database-peek-next]').click();
	await expect(p.locator('[data-database-peek="db-row-b"] [data-database-peek-title]')).toHaveValue('IM1 优化');
	// Esc (out of its text, where Esc chooses the block as in the page): closed, the article still open.
	await p.locator('[data-database-peek="db-row-b"] .db-peek-icon').click();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-peek]')).toHaveCount(0);
	await expect(p.locator('#article-title-input')).toHaveValue('RetainNote 测试夹具');
	// Set to open as a whole page.
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-layout-menu]').click();
	await p.locator('[data-database-open-as-menu]').click();
	await p.locator('[data-database-open-as="page"]').click();
	await p.keyboard.press('Escape');
	await block(p).locator('[data-row="db-row-b"]').hover();
	await block(p).locator('[data-row="db-row-b"] [data-database-open]').click();
	await expect(p.locator('#article-title-input')).toHaveValue('IM1 优化');
});

test('the row peek has Notion-style view controls, center mode, default mode and new tab', async ({ page: p }) => {
	row('db-row-a', 'TS1 优化');
	database({ columns: [], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-row="db-row-a"]').hover();
	await block(p).locator('[data-row="db-row-a"] [data-database-open]').click();
	const peek = p.locator('[data-database-peek="db-row-a"]');
	await expect(peek.locator('[data-database-peek-close]')).toBeVisible();
	await expect(peek.locator('[data-database-peek-page]')).toBeVisible();
	await peek.locator('[data-database-peek-view-trigger]').click();
	await p.locator('[data-database-peek-mode="center"]').click();
	await expect(peek).toHaveAttribute('data-peek-mode', 'center');
	await expect(p.locator('.db-peek-backdrop')).toBeVisible();
	await peek.locator('[data-database-peek-view-trigger]').click();
	await p.locator('[data-database-peek-mode="side"]').click();
	await expect(peek).toHaveAttribute('data-peek-mode', 'side');
	await peek.locator('[data-database-peek-view-trigger]').click();
	await p.locator('[data-database-peek-default="page"]').click();
	await expect.poll(() => page(DB)).toContain('"openAs": "page"');
	await peek.locator('[data-database-peek-view-trigger]').click();
	const tabs = await p.locator('.strip-page').count();
	await p.locator('[data-database-peek-new-tab]').click();
	await expect(p).toHaveURL(/article=db-row-a/u);
	await expect(peek).toHaveCount(0);
	if (tabs) await expect(p.locator('.strip-page')).toHaveCount(tabs + 1);
});

test('a long row beside the table, in its editor: its formulas drawn, its picture from its own folder, as wide as written; its whole page opened with what was written', async ({ page: p }) => {
	const formulas = Array.from({ length: 80 }, (_, at) => `第 ${at + 1} 段：\n\n$$\n\\sum_{i=1}^{${at + 2}} \\frac{1}{i^2} = S_{${at}}\n$$`).join('\n\n');
	writeArticle('db-row-a', `---\ntitle: 长的\npubDate: 2026-10-01\ndraft: true\nparent: db-table\n---\n\n![图](./img/a.png){width=50%}\n\n\`\`\`bash\necho 代码\n\`\`\`\n\n${formulas}\n`);
	database({ columns: [], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-row="db-row-a"]').hover();
	await block(p).locator('[data-row="db-row-a"] [data-database-open]').click();
	const text = p.locator('[data-database-peek-editor] .ProseMirror');
	await expect(text.locator('.pm-display-math').first().locator('.katex')).toBeVisible();
	const picture = text.locator('img').first();
	await expect(picture).toHaveAttribute('src', /\/db-row-a\/files\/img\/a\.png$/u);
	await expect(text).not.toContainText('{width');
	await expect(text).toContainText('echo 代码');
	// Written at its top, then 整页打开: the page in the middle has it (saved before it was read there).
	await text.locator('p', { hasText: '第 1 段' }).click();
	// The line's start (⌘← on a Mac: Home there scrolls).
	await p.keyboard.press('ControlOrMeta+ArrowLeft');
	await p.keyboard.type('开头加的，');
	await p.locator('[data-database-peek-page]').click();
	await expect(p.locator('#article-title-input')).toHaveValue('长的');
	await expect(editor(p)).toContainText('开头加的，第 1 段');
	expect(page('db-row-a')).toContain('开头加的，第 1 段：');
	expect(page('db-row-a')).toContain('![图](./img/a.png){width=50%}');
});

/** The database's settings as its page keeps them. */
const settings = () => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(page(DB))![1]!);

test('several views, as Notion’s tabs: a board added beside the table, each its own hidden columns; renamed, copied, deleted; the one chosen shown again', async ({ page: p }) => {
	row('db-row-a', 'TS1', '{ "状态": "在算", "能量": -1 }');
	row('db-row-b', 'IM1', '{ "状态": "完成", "能量": -2 }');
	database({ columns: [{ name: '状态', type: 'select', options: ['在算', '完成'] }, { name: '能量', type: 'number' }], view: 'table' });
	await openRetainNote(p);
	const tabs = () => block(p).locator('[data-database-view-tab]').evaluateAll((each) => each.map((tab) => `${tab.getAttribute('data-database-view-tab')}:${tab.getAttribute('aria-selected')}`));
	await expect.poll(tabs).toEqual(['表格:true']);

	// + → 看板: shown, by the first choice; the table kept as it was.
	await block(p).locator('[data-database-add-view]').click();
	await p.locator('[data-database-new-view="board"]').click();
	await expect.poll(tabs).toEqual(['表格:false', '看板:true']);
	await expect(block(p).locator('[data-board-list="在算"] [data-board-card]')).toHaveCount(1);
	await expect.poll(() => settings().views?.map((view: { type: string; group?: string }) => `${view.type}:${view.group ?? ''}`)).toEqual(['table:', 'board:状态']);
	expect(settings().columns).toEqual([{ name: '状态', type: 'select', options: ['在算', '完成'] }, { name: '能量', type: 'number' }]);

	// A column hidden in the board: only there.
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-shown-menu]').click();
	await p.locator('[data-database-shown="能量"]').click();
	await p.keyboard.press('Escape');
	await expect.poll(() => settings().views.map((view: { hidden?: string[] }) => view.hidden ?? [])).toEqual([[], ['能量']]);
	await block(p).locator('[data-database-view-tab="表格"]').click();
	await expect.poll(tabs).toEqual(['表格:true', '看板:false']);
	await expect(block(p).locator('[data-column-head="能量"]')).toBeVisible();

	// Renamed in its menu (its name at the top); copied and deleted from it.
	await block(p).locator('[data-database-view-tab="看板"]').click();
	await expect.poll(tabs).toEqual(['表格:false', '看板:true']);
	await block(p).locator('[data-database-view-tab="看板"]').click();
	await expect(p.locator('[data-database-view-name]')).toBeFocused();
	await p.keyboard.type('按状态');
	await p.keyboard.press('Enter');
	await expect.poll(tabs).toEqual(['表格:false', '按状态:true']);
	await block(p).locator('[data-database-view-tab="按状态"]').click();
	await p.locator('[data-database-view-action="duplicate"]').click();
	await expect.poll(tabs).toEqual(['表格:false', '按状态:false', '按状态 副本:true']);
	await expect.poll(() => settings().views.map((view: { hidden?: string[] }) => view.hidden ?? [])).toEqual([[], ['能量'], ['能量']]);
	await block(p).locator('[data-database-view-tab="按状态 副本"]').click();
	await p.locator('[data-database-view-action="delete"]').click();
	await expect.poll(tabs).toEqual(['表格:false', '按状态:true']);
	await expect.poll(() => settings().views.length).toBe(2);

	// Shown again (a reload): the view chosen last.
	await p.reload();
	await expect.poll(tabs).toEqual(['表格:false', '按状态:true']);
	await expect(block(p).locator('[data-board-list="完成"] [data-board-card]')).toHaveCount(1);
});

test('the gallery, as Notion’s: cards with the page’s picture or a 网址 column’s, as big as set; dragged to another place; searched; a card opens its row', async ({ page: p, baseURL }) => {
	// A picture of the row's own (a dot), and the address of it as a 网址 column's value.
	const picture = `${baseURL}/api/retainnote/articles/db-row-a/files/img/mol.png?from=url`;
	writeArticle('db-row-a', `---\ntitle: 甲\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\norder: 10\nprops: { "图": "${picture}", "方法": "B3LYP" }\n---\n\n\`\`\`md\n![不是](./img/code.png)\n\`\`\`\n\n![结构](./img/mol.png)\n`);
	mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, 'db-row-a', 'img'), { recursive: true });
	writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, 'db-row-a', 'img', 'mol.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
	row('db-row-b', '乙', '{ "方法": "PBE0" }', 20);
	row('db-row-c', '丙', '', 30);
	database({ columns: [{ name: '图', type: 'url' }, { name: '方法', type: 'text' }], view: 'table' });
	await openRetainNote(p);
	await block(p).locator('[data-database-add-view]').click();
	await p.locator('[data-database-new-view="gallery"]').click();
	const cards = () => block(p).locator('[data-gallery-card]').evaluateAll((each) => each.map((card) => card.getAttribute('data-gallery-card')));
	await expect.poll(cards).toEqual(['db-row-a', 'db-row-b', 'db-row-c']);
	await expect.poll(() => settings().views?.map((view: { type: string }) => view.type)).toEqual(['table', 'gallery']);
	// The page's picture (not one in a code block), from its own folder; none: an empty cover.
	await expect(block(p).locator('[data-gallery-card="db-row-a"] .db-gallery-cover img')).toHaveAttribute('src', /\/db-row-a\/files\/img\/mol\.png$/u);
	await expect(block(p).locator('[data-gallery-card="db-row-b"] [data-gallery-cover="none"]')).toBeVisible();
	await expect(block(p).locator('[data-gallery-card="db-row-a"]')).toContainText('B3LYP');

	// The 网址 column's picture instead; then the cards larger; both kept in the view.
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-layout-menu]').click();
	await p.locator('[data-database-cover-menu]').click();
	await p.locator('[data-database-cover="图"]').click();
	await expect(block(p).locator('[data-gallery-card="db-row-a"] .db-gallery-cover img')).toHaveAttribute('src', picture);
	// ←, back among the layout's settings.
	await p.locator('[data-database-settings-back]').click();
	await p.locator('[data-database-card-size-menu]').click();
	await p.locator('[data-database-card-size="large"]').click();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-settings-page]')).toHaveCount(0);
	await expect(block(p).locator('[data-database-gallery]')).toHaveClass(/is-large/u);
	await expect.poll(() => settings().views[1]).toMatchObject({ type: 'gallery', cover: { column: '图' }, cardSize: 'large' });

	// Hidden from the cards, as in the board.
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-shown-menu]').click();
	await p.locator('[data-database-shown="方法"]').click();
	await p.keyboard.press('Escape');
	await expect(block(p).locator('[data-gallery-card="db-row-a"]')).not.toContainText('B3LYP');

	// 丙 dragged before 甲: there, and so in the pages.
	const sourceCard = block(p).locator('[data-gallery-card="db-row-c"]');
	const targetCard = block(p).locator('[data-gallery-card="db-row-a"]');
	// Keep both cards on screen so the browser never scrolls the drag source away.
	await p.setViewportSize({ width: 1400, height: 1500 });
	await block(p).locator('[data-database-gallery]').scrollIntoViewIfNeeded();
	const title = sourceCard.getByText('丙', { exact: true });
	await expect(title).toBeInViewport({ ratio: 1 });
	await expect(targetCard).toBeInViewport({ ratio: 1 });
	await title.hover();
	const start = (await title.boundingBox())!;
	const target = (await targetCard.boundingBox())!;
	await p.mouse.down();
	try {
		await p.mouse.move(start.x + start.width / 2 - 16, start.y + start.height / 2, { steps: 4 });
		await p.mouse.move(target.x + 12, target.y + 40, { steps: 8 });
		await p.mouse.move(target.x + 10, target.y + 40);
		await expect(targetCard).toHaveClass(/is-drop-before/u);
	} finally {
		await p.mouse.up();
	}
	await expect.poll(cards).toEqual(['db-row-c', 'db-row-a', 'db-row-b']);
	await expect.poll(pagesOrder).toEqual(['db-row-c', 'db-row-a', 'db-row-b']);

	// Searched: only those found.
	await block(p).locator('[data-database-search]').click();
	await p.keyboard.type('乙');
	await expect.poll(cards).toEqual(['db-row-b']);
	await p.keyboard.press('Escape');

	// A card clicked: its row beside the database.
	await block(p).locator('[data-gallery-card="db-row-b"]').click();
	await expect(p.locator('[data-database-peek-editor]')).toBeVisible();
});

test('pages dragged into a database, as Notion’s: a page’s line by its handle, a page from the tree; rows of it where let go, the line gone', async ({ page: p }) => {
	row('db-row-a', 'TS1', '', 10);
	row('db-row-b', '外面的页', '', 0, null);
	writeArticle('db-row-c', '---\ntitle: 树上的页\npubDate: 2026-10-01\ndraft: true\n---\n\n正文。\n');
	database({ columns: [], view: 'table' });
	appendToFixture('\n[外面的页](/blog/db-row-b/)\n');
	await openRetainNote(p);
	const order = () => block(p).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-row-a']);

	// The line, by its handle, let go on the lower half of TS1: after it.
	const line = editor(p).getByText('外面的页', { exact: true });
	await line.scrollIntoViewIfNeeded();
	const box = (await line.boundingBox())!;
	await p.mouse.move(box.x + 20, box.y + box.height / 2);
	const grip = p.locator('.milkdown-block-handle .operation-item').last();
	await expect.poll(async () => Math.abs(((await grip.boundingBox())?.y ?? -100) - box.y)).toBeLessThan(box.height);
	const at = (await grip.boundingBox())!;
	await p.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
	await p.mouse.down();
	const data = await p.evaluateHandle(() => new DataTransfer());
	await grip.dispatchEvent('dragstart', { dataTransfer: data });
	const target = block(p).locator('[data-row="db-row-a"]');
	const over = (await target.boundingBox())!;
	const point = { clientX: over.x + 60, clientY: over.y + over.height - 4 };
	for (let step = 0; step < 3; step += 1) await target.dispatchEvent('dragover', { dataTransfer: data, ...point });
	await expect(block(p)).toHaveClass(/is-page-drop/u);
	await target.dispatchEvent('drop', { dataTransfer: data, ...point });
	await grip.dispatchEvent('dragend', { dataTransfer: data });
	await p.mouse.up();
	await expect.poll(order).toEqual(['db-row-a', 'db-row-b']);
	expect(page('db-row-b')).toMatch(/^parent: "?db-table"?$/mu);
	await expect(block(p)).not.toHaveClass(/is-page-drop/u);
	// (Its title is in the table now; the line, a page link, is not in the page.)
	await expect(editor(p).locator('.pm-page-link', { hasText: '外面的页' })).toHaveCount(0);
	await expect.poll(() => savedMarkdown()).not.toContain('/blog/db-row-b/');

	// A page from the tree, let go on the upper half of TS1: before it.
	await p.locator('.page-item[data-slug="db-row-c"]').dragTo(target, { targetPosition: { x: 60, y: 3 } });
	await expect.poll(order).toEqual(['db-row-c', 'db-row-a', 'db-row-b']);
	expect(page('db-row-c')).toMatch(/^parent: "?db-table"?$/mu);
});

test('several page lines selected (from the margin), dragged in together by the handle of one', async ({ page: p }) => {
	// Room for a margin: at the usual width it is under the sidebar.
	await p.setViewportSize({ width: 1800, height: 1000 });
	row('db-row-a', 'TS1', '', 10);
	row('db-row-b', '甲页', '', 0, null);
	row('db-row-c', '乙页', '', 0, null);
	database({ columns: [], view: 'table' });
	appendToFixture('\n[甲页](/blog/db-row-b/)\n\n[乙页](/blog/db-row-c/)\n');
	await openRetainNote(p);
	const order = () => block(p).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-row-a']);
	const jia = editor(p).locator('.pm-page-link', { hasText: '甲页' });
	await jia.scrollIntoViewIfNeeded();
	// Selected as the author would: from the margin, a drag down over both lines.
	const a = (await jia.boundingBox())!;
	const b = (await editor(p).locator('.pm-page-link', { hasText: '乙页' }).boundingBox())!;
	await p.mouse.move(a.x + 20, a.y + a.height / 2);
	const handle = (await p.locator('.milkdown-block-handle').boundingBox())!;
	await p.mouse.move(handle.x - 12, a.y + 4);
	await p.mouse.down();
	await p.mouse.move(handle.x - 12, b.y + b.height - 4, { steps: 8 });
	await p.mouse.up();
	await expect(editor(p).locator('.pm-block-range')).toHaveText(['甲页', '乙页']);
	await p.mouse.move(b.x + 20, b.y + b.height / 2);
	const grip = p.locator('.milkdown-block-handle .operation-item').last();
	await expect.poll(async () => Math.abs(((await grip.boundingBox())?.y ?? -100) - b.y)).toBeLessThan(b.height);
	const g = (await grip.boundingBox())!;
	const target = (await block(p).locator('[data-row="db-row-a"]').boundingBox())!;
	await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
	await p.mouse.down();
	await p.mouse.move(g.x + 10, g.y - 30, { steps: 5 });
	await p.mouse.move(target.x + 60, target.y + target.height - 4, { steps: 10 });
	await p.mouse.up();
	await expect.poll(order).toEqual(['db-row-a', 'db-row-b', 'db-row-c']);
	await expect(editor(p).locator('.pm-page-link', { hasText: /甲页|乙页/u })).toHaveCount(0);
});

test('several pages chosen in the tree (⌘-click), dragged in together: under the page open, chosen with them, which is not', async ({ page: p }) => {
	row('db-row-a', 'TS1', '', 10);
	// Under the page open (the fixture, the database's too), as the author's were.
	row('db-row-b', '甲页', '', 0, null);
	row('db-row-c', '乙页', '', 0, null);
	database({ columns: [], view: 'table' });
	await openRetainNote(p);
	const order = () => block(p).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-row-a']);
	await p.locator('.page-item[data-slug="db-row-b"]').click({ modifiers: ['ControlOrMeta'] });
	await p.locator('.page-item[data-slug="db-row-c"]').click({ modifiers: ['ControlOrMeta'] });
	// The page open too, by the first ⌘-click (as Finder).
	await expect(p.locator('.page-item.is-chosen')).toHaveCount(3);
	const target = block(p).locator('[data-row="db-row-a"]');
	const box = (await target.boundingBox())!;
	await p.locator('.page-item[data-slug="db-row-c"]').dragTo(target, { targetPosition: { x: 60, y: box.height - 4 } });
	await expect.poll(order).toEqual(['db-row-a', 'db-row-b', 'db-row-c']);
	expect(page('db-row-b')).toMatch(/^parent: "?db-table"?$/mu);
	await expect(p.getByText(/没能放进数据库/u)).toHaveCount(0);
});

test('blocks selected, dragged from one of them (not its handle), as Notion’s: all go', async ({ page: p }) => {
	// Room for a margin: at the usual width it is under the sidebar.
	await p.setViewportSize({ width: 1800, height: 1000 });
	row('db-row-a', 'TS1', '', 10);
	row('db-row-b', '甲页', '', 0, null);
	row('db-row-c', '乙页', '', 0, null);
	database({ columns: [], view: 'table' });
	appendToFixture('\n[甲页](/blog/db-row-b/)\n\n[乙页](/blog/db-row-c/)\n');
	await openRetainNote(p);
	const order = () => block(p).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));
	await expect.poll(order).toEqual(['db-row-a']);
	const jia = editor(p).locator('.pm-page-link', { hasText: '甲页' });
	const yi = editor(p).locator('.pm-page-link', { hasText: '乙页' });
	await jia.scrollIntoViewIfNeeded();
	const select = async () => {
		const a = (await jia.boundingBox())!;
		const b = (await yi.boundingBox())!;
		await p.mouse.move(a.x + 20, a.y + a.height / 2);
		const handle = (await p.locator('.milkdown-block-handle').boundingBox())!;
		await p.mouse.move(handle.x - 12, a.y + 4);
		await p.mouse.down();
		await p.mouse.move(handle.x - 12, b.y + b.height - 4, { steps: 8 });
		await p.mouse.up();
		await expect(editor(p).locator('.pm-block-range')).toHaveText(['甲页', '乙页']);
	};

	// Pressed on 乙页's words and dragged onto TS1's lower half: both after it, both lines gone.
	await select();
	const b = (await yi.boundingBox())!;
	const target = (await block(p).locator('[data-row="db-row-a"]').boundingBox())!;
	await p.mouse.move(b.x + 30, b.y + b.height / 2);
	await p.mouse.down();
	await p.mouse.move(b.x + 40, b.y - 20, { steps: 5 });
	await p.mouse.move(target.x + 60, target.y + target.height - 4, { steps: 10 });
	await p.mouse.up();
	await expect.poll(order).toEqual(['db-row-a', 'db-row-b', 'db-row-c']);
	await expect(editor(p).locator('.pm-page-link', { hasText: /甲页|乙页/u })).toHaveCount(0);
});

test('blocks selected: a click on one of them puts the caret there (they are let go of)', async ({ page: p }) => {
	appendToFixture('\n甲段。\n\n乙段。\n');
	await openRetainNote(p);
	const jia = editor(p).getByText('甲段。', { exact: true });
	await jia.scrollIntoViewIfNeeded();
	await jia.click();
	await p.keyboard.press('Escape');
	await p.keyboard.press('Shift+ArrowDown');
	await expect(editor(p).locator('.pm-block-range')).toHaveText(['甲段。', '乙段。']);
	const box = (await editor(p).getByText('乙段。', { exact: true }).boundingBox())!;
	await p.mouse.click(box.x + 4, box.y + box.height / 2);
	await expect(editor(p).locator('.pm-block-range')).toHaveCount(0);
	await p.keyboard.type('X');
	await expect(editor(p).getByText(/^乙?X?乙?段。$/u)).toHaveCount(1);
});

test('a page of only a database: opened, not framed as chosen (the editor chose it, having nowhere else, not the author); framed once the editor is used', async ({ page: p }) => {
	row('db-row-a', 'A');
	writeArticle(DB, `---\ntitle: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: db-host\n---\n\n\`\`\`database\n{"columns":[],"view":"table"}\n\`\`\`\n`);
	writeArticle('db-host', `---\ntitle: 博客\npubDate: 2026-10-01\ndraft: true\n---\n\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n`);
	try {
		await openRetainNote(p);
		await p.goto('/retainnote?article=db-host');
		await expect(block(p).locator('[data-database-cell], .db-title').first()).toBeVisible();
		const framed = () => block(p).evaluate((element) => getComputedStyle(element).boxShadow);
		// The editor put its selection on it as the page opened: chosen, not shown so.
		await expect(block(p)).toHaveClass(/\bis-selected\b/u);
		expect(await framed()).toBe('none');
		// The editor used (focused, the block still chosen): framed.
		await editor(p).evaluate((element) => ((element.closest('.ProseMirror') ?? element.querySelector('.ProseMirror') ?? element) as HTMLElement).focus());
		await expect(block(p)).toHaveClass(/\bis-selected\b/u);
		await expect.poll(framed).not.toBe('none');
	} finally {
		removeArticle('db-host');
	}
});

test('an AI’s set_row_props and edit_database (the retainnote command, from outside): the database shown reads its rows and columns again when told its pages changed, the window not left', async ({ page: p }) => {
	database({ columns: [{ name: '能量', type: 'number' }, { name: '方法', type: 'select', options: ['B3LYP'] }] });
	row('db-row-a', 'H2O', '{ "能量": -76.4, "方法": "B3LYP" }', 1);
	row('db-row-b', 'NH3', '{ "能量": -56.5 }', 2);
	await openRetainNote(p);
	await expect(block(p).locator('.database-row')).toHaveCount(2);
	const cell = (slug: string, column: string) => block(p).locator(`[data-row="${slug}"] [data-column="${column}"]`);
	await expect(cell('db-row-a', '能量')).toContainText('-76.4');
	// What the page does when the blog watcher says the rows' pages changed (wiring/disk-changes.ts: databasesTouched,
	// tests/database-changes.test.ts); said here directly, the watcher not being what is tested.
	const told = (database: string | null) => p.evaluate((detail) => window.dispatchEvent(new CustomEvent('retainnote:database-rows', { detail })), database);

	// As an AI runs it, on the test's notes (never the author's).
	const notes = mkdtempSync(join(tmpdir(), 'retainnote-e2e-notes-'));
	const retainnote = (...args: string[]) => execFileSync(process.execPath, [join(process.cwd(), 'bin', 'retainnote.mjs'), ...args], { env: { ...process.env, RETAINNOTE_NOTES_DIR: notes }, encoding: 'utf8' });
	try {
		retainnote('set-row-props', '--rows', 'db-row-a,db-row-b', '--props', '{"方法": "PBE0"}');
		expect(page('db-row-b')).toContain('"方法": "PBE0"');
		await told(DB);
		await expect(cell('db-row-a', '方法')).toContainText('PBE0');
		await expect(cell('db-row-b', '方法')).toContainText('PBE0');

		retainnote('edit-database', '--database', DB, '--ops', '[{"op": "rename_column", "column": "能量", "name": "E"}, {"op": "add_column", "name": "收敛", "type": "checkbox"}, {"op": "add_row", "title": "CH4", "props": {"E": -40.5}}]');
		expect(page('db-row-a')).toContain('"E": -76.4');
		await told(null);
		await expect(block(p).locator('[data-column-head="E"]')).toBeVisible();
		await expect(block(p).locator('[data-column-head="收敛"]')).toBeVisible();
		await expect(block(p).locator('[data-column-head="能量"]')).toHaveCount(0);
		await expect(block(p).locator('.database-row')).toHaveCount(3);
		await expect(block(p).locator('.database-title', { hasText: 'CH4' })).toBeVisible();
		await expect(cell('db-row-a', 'E')).toContainText('-76.4');
	} finally {
		rmSync(notes, { recursive: true, force: true });
	}
});

test('a link in a row’s peek back to the database open closes the peek; a row deleted on disk while in its peek leaves the table', async ({ page: p }) => {
	writeArticle('db-row-a', '---\ntitle: TS1\npubDate: 2026-10-01\ndraft: true\nparent: db-table\norder: 10\n---\n\n回到 [数据表](/blog/db-table/) 看看。\n');
	row('db-row-b', 'IM1', '', 20);
	database({ columns: [], view: 'table' });
	await p.goto('/retainnote?article=db-table');
	const rows = editor(p).locator('.database-row');
	await expect(rows).toHaveCount(2);
	const open = async () => {
		await editor(p).locator('[data-row="db-row-a"]').hover();
		await editor(p).locator('[data-row="db-row-a"] [data-database-open]').click();
	};
	const peek = p.locator('.db-peek');
	await open();
	await peek.locator('.ProseMirror a[href]', { hasText: '数据表' }).click();
	await expect(peek).toHaveCount(0);
	await expect(p).toHaveURL(/article=db-table/u);
	await open();
	await expect(peek.locator('.ProseMirror')).toContainText('看看');
	removeArticle('db-row-a');
	await p.evaluate(() => window.dispatchEvent(new CustomEvent('retainnote:database-rows', { detail: 'db-table' })));
	await expect(peek).toHaveCount(0);
	await expect(rows).toHaveCount(1);
});
