import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The database's calendar and list (editor/database/DatabaseCalendar.tsx, DatabaseList.tsx).

const HOME = 'db-views-home';
const DB = 'db-views';
const OTHER = 'db-views-other';
const ROWS = ['db-view-a', 'db-view-b', 'db-view-c', 'db-view-d', 'db-view-e', 'db-view-f'];
const text = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const database = (slug: string, title: string, config: object) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: ${HOME}\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
const row = (slug: string, title: string, order: number, props: object = {}, of = DB) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\nparent: ${of}\norder: ${order}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`);
const config = (slug = DB) => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(text(slug))![1]!);
const block = (p: Page, slug = DB) => editor(p).locator(`.database-block[data-database="${slug}"]`);
/** A day of the month shown first (this one). */
const month = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; };
const day = (n: number) => `${month()}-${String(n).padStart(2, '0')}`;
const cell = (p: Page, n: number) => block(p).locator(`[data-calendar-day="${day(n)}"]`);
const on = (p: Page, n: number) => cell(p, n).locator('[data-calendar-row]').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-calendar-row')));
const listed = (p: Page) => block(p).locator('[data-list-row]').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-list-row')));
const undo = (p: Page) => p.getByRole('button', { name: '撤销', exact: true });

async function open(p: Page, other = false): Promise<void> {
	writeArticle(HOME, `---\ntitle: '视图'\npubDate: 2026-10-01\ndraft: true\n---\n\n开头。\n\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n\n结尾。\n${other ? `\n\`\`\`database\n{"source":"${OTHER}"}\n\`\`\`\n` : ''}`);
	await p.goto(`/retainnote?article=${HOME}`);
	await expect(block(p).locator('.db-bar')).toBeVisible();
}

test.use({ viewport: { width: 1400, height: 1300 } });
test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of readdirSync(process.env.RETAINNOTE_BLOG_DIR!)) if ([HOME, DB, OTHER, ...ROWS].includes(folder) || folder.startsWith('note-')) removeArticle(folder);
});

const DATED = [{ name: '日期', type: 'date' }, { name: '方法', type: 'select', options: ['DFT', 'MP2'] }];

test('the calendar: added as a view, by the date column; a row dragged to another day takes it, 撤销 and ⌘Z put it back; the rows with none found and given a day', async ({ page: p }) => {
	database(DB, '计算', { columns: DATED, view: 'table' });
	row('db-view-a', '甲', 10, { 日期: day(10), 方法: 'DFT' });
	row('db-view-b', '乙', 20, { 日期: '去年' });
	row('db-view-c', '丙', 30);
	await open(p);
	await block(p).locator('[data-database-add-view]').click();
	await p.locator('[data-database-new-view="calendar"]').click();
	await expect.poll(() => on(p, 10)).toEqual(['db-view-a']);
	await expect(cell(p, 10).locator('.db-pill')).toHaveText('DFT');
	// The table's settings as they were.
	await expect.poll(() => config().views?.map(({ id: _, ...view }: { id: string }) => view)).toEqual([{ type: 'table' }, { name: '日历', type: 'calendar', calendarBy: '日期' }]);

	await cell(p, 10).locator('[data-calendar-row]').dragTo(cell(p, 18));
	await expect.poll(() => text('db-view-a')).toContain(day(18));
	expect(await on(p, 18)).toEqual(['db-view-a']);
	await undo(p).click();
	await expect.poll(() => text('db-view-a')).toContain(day(10));
	expect(await on(p, 18)).toEqual([]);
	await cell(p, 10).locator('[data-calendar-row]').dragTo(cell(p, 17));
	await expect.poll(() => text('db-view-a')).toContain(day(17));
	await expect(cell(p, 17).locator('[data-calendar-row]')).toBeFocused();
	await p.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => text('db-view-a')).toContain(day(10));

	// With no day, or what is none: counted, listed, dragged onto one; what it had put back as it was written.
	const none = block(p).locator('[data-calendar-none]');
	await expect(none).toHaveText('没有日期 2');
	await none.click();
	await block(p).locator('[data-calendar-undated] [data-calendar-row="db-view-b"]').dragTo(cell(p, 12));
	await expect.poll(() => text('db-view-b')).toContain(day(12));
	await expect(none).toHaveText('没有日期 1');
	await undo(p).click();
	await expect.poll(() => text('db-view-b')).toContain('去年');
	// Off its day.
	await cell(p, 10).locator('[data-calendar-row]').dragTo(block(p).locator('[data-calendar-undated]'));
	await expect.poll(() => text('db-view-a')).not.toContain(day(10));
	await expect(none).toHaveText('没有日期 3');
});

test('the calendar: + makes a row of that day, its title typed there; a day with many shows a few; the months gone through; opened as the other views; filters and hidden columns kept to', async ({ page: p }) => {
	database(DB, '计算', { columns: DATED, view: 'calendar', calendarBy: '日期', hidden: [], filter: [{ column: '方法', op: 'any', value: ['DFT'] }] });
	for (const [index, slug] of ROWS.slice(0, 5).entries()) row(slug, `第${index}行`, (index + 1) * 10, { 日期: day(10), 方法: 'DFT' });
	row('db-view-f', '别的', 60, { 日期: day(10), 方法: 'MP2' });
	const before = text(DB);
	await open(p);
	await expect.poll(() => on(p, 10)).toEqual(ROWS.slice(0, 3));
	const more = block(p).locator(`[data-calendar-more="${day(10)}"]`);
	await expect(more).toHaveText('还有 2 条');
	await more.click();
	await expect.poll(() => on(p, 10)).toEqual(ROWS.slice(0, 5));
	await more.click();

	await cell(p, 14).hover();
	await cell(p, 14).locator('[data-calendar-add]').click();
	await expect(cell(p, 14).locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('新算的');
	await p.keyboard.press('Enter');
	await expect(cell(p, 14).locator('[data-calendar-row]')).toHaveText(/新算的/u);
	await expect(cell(p, 14).locator('[data-calendar-row]')).toBeFocused();
	const made = (await on(p, 14))[0]!;
	await expect.poll(() => text(made)).toContain('新算的');
	expect(text(made)).toContain(day(14));
	expect(text(made)).toContain('DFT');

	// Opened beside, by a click; its menu; the arrows from one to another.
	await p.keyboard.press('Enter');
	await expect(p.locator('.db-peek')).toBeVisible();
	await p.keyboard.press('Escape');
	await expect(p.locator('.db-peek')).toHaveCount(0);
	await cell(p, 14).locator('[data-calendar-row]').click({ button: 'right' });
	await expect(p.locator('[data-database-row-action="duplicate"]')).toBeVisible();
	await p.locator('[data-database-row-action="below"]').click();
	await expect(cell(p, 14).locator('[data-database-input]')).toBeFocused();
	await p.keyboard.press('Escape');
	await expect.poll(async () => (await on(p, 14)).length).toBe(2);

	const calendar = block(p).locator('[data-database-calendar]');
	// (Two on: today may be among the days before the next month's first.)
	for (let n = 0; n < 2; n += 1) await block(p).locator('[data-calendar-go="after"]').click();
	await expect(calendar).not.toHaveAttribute('data-database-calendar', month());
	// 新建 at the top: today, gone to.
	await block(p).locator('[data-database-add]').click();
	await expect(calendar).toHaveAttribute('data-database-calendar', month());
	await expect(block(p).locator('.db-day.is-today [data-database-input]')).toBeFocused();
	await p.keyboard.press('Escape');
	// Nothing of the settings was written.
	expect(text(DB)).toBe(before);
});

test('a calendar with no date column says so, one added there; which column it is by chosen in its settings, following its new name', async ({ page: p }) => {
	database(DB, '计算', { columns: [], view: 'calendar' });
	row('db-view-a', '甲', 10);
	await open(p);
	await block(p).locator('[data-calendar-make-date]').click();
	await expect.poll(() => config()).toEqual({ columns: [{ name: '日期', type: 'date' }], view: 'calendar', calendarBy: '日期' });
	await expect(block(p).locator('[data-calendar-none]')).toHaveText('没有日期 1');
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-layout-menu]').click();
	await p.locator('[data-database-calendar-by-menu]').click();
	await expect(p.locator('[data-database-calendar-by="日期"]')).toBeVisible();
	await p.keyboard.press('Escape');
});

test('no room for a month: the days with rows, one under another', async ({ page: p }) => {
	await p.setViewportSize({ width: 390, height: 844 });
	database(DB, '计算', { columns: DATED, view: 'calendar', calendarBy: '日期' });
	row('db-view-a', '甲', 10, { 日期: day(10) });
	row('db-view-b', '乙', 20, { 日期: day(20) });
	await open(p);
	await expect(cell(p, 10)).toBeVisible();
	await expect(cell(p, 10)).toContainText('10日 周');
	await expect(cell(p, 20)).toBeVisible();
	const empty = [11, 12].find((n) => n !== new Date().getDate())!;
	await expect(cell(p, empty)).toBeHidden();
	expect(await block(p).locator('[data-database-calendar]').evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(1);
	await cell(p, 10).locator('[data-calendar-row]').click();
	await expect(p.locator('.db-peek')).toBeVisible();
});

test('the list: icon, title, values; made, dragged into order, opened; its row’s menu the table’s; sorted, not dragged', async ({ page: p }) => {
	database(DB, '计算', { columns: DATED, view: 'table' });
	row('db-view-a', '甲', 10, { 日期: day(10), 方法: 'DFT' });
	row('db-view-b', '乙', 20, { 方法: 'MP2' });
	row('db-view-c', '丙', 30);
	await open(p);
	await block(p).locator('[data-database-view-tab="表格"]').click();
	await p.locator('[data-database-view-layout="list"]').click();
	await p.keyboard.press('Escape');
	await expect.poll(() => listed(p)).toEqual(['db-view-a', 'db-view-b', 'db-view-c']);
	await expect.poll(() => config()).toEqual({ columns: DATED, view: 'list' });
	await expect(block(p).locator('[data-list-row="db-view-a"]')).toContainText('DFT');
	await block(p).locator('[data-list-row="db-view-c"]').dragTo(block(p).locator('[data-list-row="db-view-a"]'), { targetPosition: { x: 60, y: 3 } });
	await expect.poll(() => listed(p)).toEqual(['db-view-c', 'db-view-a', 'db-view-b']);
	await p.reload();
	await expect.poll(() => listed(p)).toEqual(['db-view-c', 'db-view-a', 'db-view-b']);

	await block(p).locator('[data-list-new]').click();
	await expect(block(p).locator('.db-list [data-database-input]')).toBeFocused();
	await p.keyboard.type('丁');
	await p.keyboard.press('Enter');
	await expect.poll(async () => (await listed(p)).length).toBe(4);
	const made = (await listed(p))[3]!;
	await expect(block(p).locator(`[data-list-row="${made}"]`)).toBeFocused();
	await p.keyboard.press('ArrowUp');
	await expect(block(p).locator('[data-list-row="db-view-b"]')).toBeFocused();
	await p.keyboard.press('Enter');
	await expect(p.locator('.db-peek')).toBeVisible();
	await p.keyboard.press('Escape');
	await block(p).locator(`[data-list-row="${made}"]`).click({ button: 'right' });
	await p.locator('[data-database-row-action="duplicate"]').click();
	await expect.poll(async () => (await listed(p)).length).toBe(5);
});

test('rows of another database dropped on a day, and among the list', async ({ page: p }) => {
	database(DB, '日程', { columns: DATED, view: 'calendar', calendarBy: '日期' });
	database(OTHER, '清单', { columns: DATED, view: 'list' });
	row('db-view-a', '甲', 10, { 日期: day(10) });
	row('db-view-b', '乙', 10, { 日期: day(3) }, OTHER);
	row('db-view-c', '丙', 20, {}, OTHER);
	await open(p, true);
	const others = () => block(p, OTHER).locator('[data-list-row]').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-list-row')));
	await expect.poll(others).toEqual(['db-view-b', 'db-view-c']);
	await block(p, OTHER).locator('[data-list-row="db-view-c"]').dragTo(cell(p, 15));
	await expect.poll(() => on(p, 15)).toEqual(['db-view-c']);
	await expect.poll(() => text('db-view-c')).toContain(day(15));
	await cell(p, 10).locator('[data-calendar-row]').dragTo(block(p, OTHER).locator('[data-list-row="db-view-b"]'), { targetPosition: { x: 60, y: 3 } });
	await expect.poll(others).toEqual(['db-view-a', 'db-view-b']);
	await undo(p).click();
	await expect.poll(others).toEqual(['db-view-b']);
	await expect.poll(() => on(p, 10)).toEqual(['db-view-a']);
});

test('another view’s tab clicked with this one’s menu open: that view shown, no menu over it', async ({ page: p }) => {
	database(DB, '计算', { columns: [{ name: '截止', type: 'date' }], views: [{ id: 'aaaaaa', name: '一', type: 'table' }, { id: 'bbbbbb', name: '二', type: 'list' }] });
	await open(p);
	const tab = (name: string) => block(p).locator(`[data-database-view-tab="${name}"]`);
	const menu = p.locator('[data-database-view-name]');
	await tab('二').click();
	await expect(tab('二')).toHaveAttribute('aria-selected', 'true');
	await expect(menu).toHaveCount(0);
	await tab('二').click();
	await expect(menu).toHaveValue('二');
	await tab('一').click();
	await expect(tab('一')).toHaveAttribute('aria-selected', 'true');
	await expect(menu).toHaveCount(0);
});
