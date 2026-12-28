import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The database's timeline (editor/database/DatabaseTimeline.tsx), and the calendar's rows over several days.

const HOME = 'db-timeline-home';
const DB = 'db-timeline';
const OTHER = 'db-timeline-other';
const text = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const database = (slug: string, title: string, config: object) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: ${HOME}\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
const row = (slug: string, title: string, order: number, props: object = {}, of = DB) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\nparent: ${of}\norder: ${order}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`);
const config = (slug = DB) => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(text(slug))![1]!);
const block = (p: Page, slug = DB) => editor(p).locator(`.database-block[data-database="${slug}"]`);
/** The day `by` days from today, as the page has it. */
const day = (by: number) => { const now = new Date(); return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + by)).toISOString().slice(0, 10); };
const bar = (p: Page, slug: string) => block(p).locator(`[data-timeline-bar="${slug}"]`);
const line = (p: Page, slug: string) => block(p).locator(`[data-timeline-row="${slug}"]`);
const days = (p: Page, slug: string) => bar(p, slug).evaluate((each) => [each.dataset.from, each.dataset.to]);
/** A row's days as its page has them. */
const kept = (slug: string) => [...text(slug).split('---')[1]!.matchAll(/(开始|结束)\W+(\d{4}-\d\d-\d\d)/gu)].map((each) => each[2]);
const order = (p: Page) => block(p).locator('[data-timeline-row]').evaluateAll((rows) => rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((each) => (each as HTMLElement).dataset.timelineRow));
const undo = (p: Page) => p.getByRole('button', { name: '撤销', exact: true });
const DAY = 36;

async function open(p: Page, other = false): Promise<void> {
	writeArticle(HOME, `---\ntitle: '时间'\npubDate: 2026-10-01\ndraft: true\n---\n\n开头。\n\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n\n结尾。\n${other ? `\n\`\`\`database\n{"source":"${OTHER}"}\n\`\`\`\n` : ''}`);
	await p.goto(`/retainnote?article=${HOME}`);
	await expect(block(p).locator('.db-bar')).toBeVisible();
}
/** Pressed `at` (from the bar's left, or its right if less than nought), moved so many px, let go of. */
async function drag(p: Page, slug: string, at: number, by: number, keep = true): Promise<void> {
	const box = (await bar(p, slug).boundingBox())!;
	const x = at < 0 ? box.x + box.width + at : box.x + at;
	await p.mouse.move(x, box.y + box.height / 2);
	await p.mouse.down();
	await p.mouse.move(x + by / 2, box.y + box.height / 2, { steps: 3 });
	await p.mouse.move(x + by, box.y + box.height / 2, { steps: 3 });
	if (!keep) await p.keyboard.press('Escape');
	await p.mouse.up();
}

test.use({ viewport: { width: 1400, height: 1000 }, contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of readdirSync(process.env.RETAINNOTE_BLOG_DIR!)) if (folder.startsWith('db-timeline') || folder.startsWith('tl-') || folder.startsWith('note-')) removeArticle(folder);
});

const COLUMNS = [{ name: '开始', type: 'date' }, { name: '结束', type: 'date' }, { name: '方法', type: 'select', options: ['DFT', 'MP2'] }];
const TIMELINE = { columns: COLUMNS, view: 'timeline', calendarBy: '开始', endBy: '结束' };

test('a bar dragged moves both days, by an end that one; one 撤销 or ⌘Z puts it back; Esc gives it up; a click opens it', async ({ page: p }) => {
	database(DB, '计算', TIMELINE);
	row('tl-a', '甲', 10, { 开始: day(1), 结束: day(6), 方法: 'DFT' });
	await open(p);
	await expect(bar(p, 'tl-a')).toContainText('甲');
	await expect(bar(p, 'tl-a').locator('.db-pill')).toHaveText('DFT');
	expect((await bar(p, 'tl-a').boundingBox())!.width).toBeCloseTo(6 * DAY - 2, 0);
	const before = [day(1), day(6)];

	await drag(p, 'tl-a', 60, 3 * DAY);
	await expect.poll(() => text('tl-a')).toContain(day(9));
	expect(text('tl-a')).toContain(day(4));
	expect(await days(p, 'tl-a')).toEqual([day(4), day(9)]);
	await expect(p.locator('.db-peek')).toHaveCount(0);
	await undo(p).click();
	await expect.poll(() => kept('tl-a')).toEqual(before);
	await expect(bar(p, 'tl-a')).toBeFocused();
	// (Drawn back too, before where it is is asked.)
	await expect.poll(() => days(p, 'tl-a')).toEqual(before);

	// (Away from the edge, where a pointer held scrolls it.)
	await drag(p, 'tl-a', -3, -2 * DAY);
	await expect.poll(() => text('tl-a')).toContain(day(4));
	expect(await days(p, 'tl-a')).toEqual([day(1), day(4)]);
	await bar(p, 'tl-a').focus();
	await p.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => kept('tl-a')).toEqual(before);
	await expect.poll(() => days(p, 'tl-a')).toEqual(before);
	// By its beginning, not past its end.
	await drag(p, 'tl-a', 3, 9 * DAY);
	await expect.poll(() => days(p, 'tl-a')).toEqual([day(6), day(6)]);
	await undo(p).last().click();
	await expect.poll(() => kept('tl-a')).toEqual(before);
	await expect.poll(() => days(p, 'tl-a')).toEqual(before);

	await drag(p, 'tl-a', 60, 4 * DAY, false);
	expect(await days(p, 'tl-a')).toEqual([day(1), day(6)]);
	await p.waitForTimeout(300);
	expect(kept('tl-a')).toEqual(before);
	await bar(p, 'tl-a').click();
	await expect(p.locator('.db-peek')).toBeVisible();
});

test('the keys: ← → move, with ⇧ the end, written once they rest and undone as one; ↑ ↓ to the next; ⏎ opens; on a line with none, today', async ({ page: p }) => {
	database(DB, '计算', TIMELINE);
	row('tl-a', '甲', 10, { 开始: day(1), 结束: day(3) });
	row('tl-b', '乙', 20);
	await open(p);
	const before = [day(1), day(3)];
	await bar(p, 'tl-a').focus();
	for (let n = 0; n < 3; n += 1) await p.keyboard.press('ArrowRight');
	await p.keyboard.press('Shift+ArrowRight');
	expect(await days(p, 'tl-a')).toEqual([day(4), day(7)]);
	await expect.poll(() => text('tl-a')).toContain(day(7));
	expect(text('tl-a')).toContain(day(4));
	await expect(bar(p, 'tl-a')).toBeFocused();
	await p.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => kept('tl-a')).toEqual(before);
	await p.keyboard.press('ArrowDown');
	await expect(block(p).locator('[data-timeline-none="tl-b"]')).toBeFocused();
	await p.keyboard.press('ArrowRight');
	await expect.poll(() => text('tl-b')).toContain(day(0));
	await expect(bar(p, 'tl-b')).toBeFocused();
	await p.keyboard.press('ArrowUp');
	await expect(bar(p, 'tl-a')).toBeFocused();
	await p.keyboard.press('Enter');
	await expect(p.locator('.db-peek')).toBeVisible();
});

test('rows with no days, or days not right, are on their lines, said and counted; a press or a drag on the line gives days', async ({ page: p }) => {
	database(DB, '计算', TIMELINE);
	row('tl-a', '没填', 10);
	row('tl-b', '去年', 20, { 开始: '去年' });
	row('tl-c', '反了', 30, { 开始: day(4), 结束: day(1) });
	row('tl-d', '只有结束', 40, { 结束: day(2) });
	row('tl-e', '好的', 50, { 开始: day(2) });
	await open(p);
	await expect(line(p, 'tl-a')).toContainText('没有日期');
	await expect(line(p, 'tl-b')).toContainText('「去年」不是日期');
	await expect(line(p, 'tl-c')).toContainText('早于开始');
	await expect(line(p, 'tl-d')).toContainText('没有开始日期');
	expect(await days(p, 'tl-c')).toEqual([day(4), day(4)]);
	expect(await days(p, 'tl-e')).toEqual([day(2), day(2)]);
	await expect(block(p).locator('[data-timeline-count="none"]')).toHaveText('没有日期 1');
	const wrong = block(p).locator('[data-timeline-count="wrong"]');
	await expect(wrong).toHaveText('日期有误 3');
	await wrong.click();
	await expect(block(p).locator('[data-timeline-none="tl-b"]')).toBeFocused();
	await wrong.click();
	await expect(bar(p, 'tl-c')).toBeFocused();

	const at = async (slug: string, by: number) => { const today = (await block(p).locator('[data-timeline-today]').boundingBox())!; const box = (await line(p, slug).locator('[data-timeline-track]').boundingBox())!; return [today.x + 1 + by * DAY, box.y + box.height / 2] as const; };
	await p.mouse.click(...(await at('tl-a', 3)));
	await expect.poll(() => text('tl-a')).toContain(day(3));
	expect(text('tl-a')).not.toContain('结束');
	const [x, y] = await at('tl-b', 5);
	await p.mouse.move(x, y);
	await p.mouse.down();
	await p.mouse.move(x - 2 * DAY, y, { steps: 5 });
	await p.mouse.move(x - 3 * DAY, y, { steps: 3 });
	await expect(block(p).locator('[data-timeline-tip]')).toContainText('4 天');
	await p.mouse.up();
	await expect.poll(() => days(p, 'tl-b')).toEqual([day(2), day(5)]);
	await undo(p).last().click();
	await expect.poll(() => text('tl-b')).toContain('去年');
	// Its last day dragged puts an end before its start right.
	await drag(p, 'tl-c', -3, DAY);
	await expect.poll(() => days(p, 'tl-c')).toEqual([day(4), day(5)]);
});

test('no date column: both added there; the scale and the titles kept in the view; the columns’ new names followed; an end chosen later', async ({ page: p }) => {
	database(DB, '计算', { columns: [], view: 'table' });
	row('tl-a', '甲', 10);
	await open(p);
	await block(p).locator('[data-database-add-view]').click();
	await p.locator('[data-database-new-view="timeline"]').click();
	await block(p).locator('[data-timeline-make-dates]').click();
	await expect.poll(() => config().columns).toEqual([{ name: '开始', type: 'date' }, { name: '结束', type: 'date' }]);
	const view = () => { const { id: _, ...rest } = config().views[1]; return rest; };
	expect(view()).toEqual({ name: '时间线', type: 'timeline', calendarBy: '开始', endBy: '结束' });
	await block(p).locator('[data-timeline-scale-menu]').click();
	await p.locator('[data-timeline-scale="quarter"]').click();
	await block(p).locator('[data-timeline-titles]').click();
	await expect(block(p).locator('[data-timeline-title]')).toHaveCount(0);
	await expect(line(p, 'tl-a')).toContainText('甲');
	await expect.poll(view).toEqual({ name: '时间线', type: 'timeline', calendarBy: '开始', endBy: '结束', timelineScale: 'quarter', timelineTitles: false });
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-layout-menu]').click();
	await p.locator('[data-database-end-by-menu]').click();
	await p.locator('[data-database-end-by=""]').click();
	await expect.poll(() => view().endBy).toBeUndefined();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-settings-page]')).toHaveCount(0);
	await block(p).locator('[data-timeline-set-end]').click();
	await p.locator('[data-database-end-by="结束"]').click();
	await expect.poll(() => view().endBy).toBe('结束');
	// A column renamed in the table: the timeline's too.
	await block(p).locator('[data-database-view-tab="表格"]').click();
	await block(p).locator('.db-th-button', { hasText: '结束' }).click();
	await p.locator('.db-pop .db-column-name input').fill('到期');
	await p.keyboard.press('Enter');
	await expect.poll(() => view().endBy).toBe('到期');
});

test('scrolled without an end: to 1990 and back to today; bars out of sight have an arrow; the day in the middle stays at another scale', async ({ page: p }) => {
	database(DB, '计算', TIMELINE);
	row('tl-a', '古早', 10, { 开始: '1990-05-01', 结束: '1990-05-09' });
	row('tl-b', '今天', 20, { 开始: day(0), 结束: day(3) });
	row('tl-c', '很久以后', 30, { 开始: '2090-01-01' });
	await open(p);
	const seen = async (slug: string) => { const [a, b] = [(await bar(p, slug).boundingBox())!, (await block(p).locator('[data-timeline-scroll]').boundingBox())!]; return a.x + a.width > b.x + 220 && a.x < b.x + b.width; };
	expect(await seen('tl-a')).toBe(false);
	await expect(line(p, 'tl-a').locator('[data-timeline-away="before"]')).toBeVisible();
	await expect(line(p, 'tl-b').locator('[data-timeline-away]')).toHaveCount(0);
	await line(p, 'tl-a').locator('[data-timeline-away="before"]').click();
	await expect.poll(() => seen('tl-a')).toBe(true);
	await expect(block(p).locator('.db-tl-head')).toContainText('1990年5月');
	await expect(line(p, 'tl-a').locator('[data-timeline-away]')).toHaveCount(0);
	await line(p, 'tl-c').locator('[data-timeline-away="after"]').click();
	await expect.poll(() => seen('tl-c')).toBe(true);
	await block(p).locator('[data-timeline-go="today"]').click();
	await expect.poll(() => seen('tl-b')).toBe(true);
	for (const scale of ['year', 'week']) {
		await block(p).locator('[data-timeline-scale-menu]').click();
		await p.locator(`[data-timeline-scale="${scale}"]`).click();
		await expect(block(p).locator('[data-database-timeline]')).toHaveAttribute('data-database-timeline', scale);
	}
	const now = (await block(p).locator('[data-timeline-today]').boundingBox())!.x;
	expect(Math.abs(now - (await block(p).locator('[data-timeline-scroll]').boundingBox())!.x)).toBeLessThan(1400);
	// Far on by scrolling alone, past what is first there to scroll.
	const start = await block(p).locator('.db-tl-over').first().textContent();
	for (let n = 0; n < 4; n += 1) {
		await block(p).locator('[data-timeline-scroll]').evaluate((each) => { each.scrollLeft = each.scrollWidth; });
		await p.waitForTimeout(100);
	}
	const reached = await block(p).locator('.db-tl-over').first().textContent();
	expect(Number(reached!.slice(0, 4)) - Number(start!.slice(0, 4))).toBeGreaterThan(40);
});

test('filters with 或, sorts, hidden columns and groups kept to; a row made on a day, in a group, its title typed; dragged into order', async ({ page: p }) => {
	database(DB, '计算', { ...TIMELINE, tableGroup: '方法', filterGroup: { match: 'any', rules: [{ column: '方法', op: 'any', value: ['DFT'] }, { column: '标题', op: 'contains', value: '乙' }] } });
	row('tl-a', '甲', 10, { 开始: day(0), 结束: day(2), 方法: 'DFT' });
	row('tl-b', '乙', 20, { 开始: day(1), 方法: 'MP2' });
	row('tl-c', '丙', 30, { 开始: day(1), 方法: 'MP2' });
	row('tl-d', '丁', 40, { 开始: day(1), 方法: 'DFT' });
	await open(p);
	await expect.poll(() => order(p)).toEqual(['tl-a', 'tl-d', 'tl-b']);
	await block(p).locator('[data-database-group-toggle="DFT"]').click();
	await expect.poll(() => order(p)).toEqual(['tl-b']);
	await block(p).locator('[data-database-group-toggle="DFT"]').click();
	await block(p).locator('[data-timeline-title="tl-d"]').dragTo(line(p, 'tl-a').locator('[data-timeline-title]'), { targetPosition: { x: 60, y: 3 } });
	await expect.poll(() => order(p)).toEqual(['tl-d', 'tl-a', 'tl-b']);

	// Made in the MP2 group: of it, though the filter (或) does not let it through; today's.
	await block(p).locator('[data-timeline-new="MP2"]').click();
	await expect(block(p).locator('[data-timeline-title] [data-database-input]')).toBeFocused();
	await p.keyboard.type('新算的');
	await p.keyboard.press('Enter');
	const made = (await order(p)).at(-1)!;
	await expect.poll(() => text(made)).toContain('新算的');
	expect(text(made)).toContain('MP2');
	expect(text(made)).toContain(day(0));
	await bar(p, made).click({ button: 'right' });
	await p.locator('[data-database-row-action="duplicate"]').click();
	await expect.poll(async () => readdirSync(process.env.RETAINNOTE_BLOG_DIR!).filter((each) => each.startsWith(made)).length).toBe(2);
});

test('a row of another database dropped on a day; one dragged there by its title', async ({ page: p }) => {
	await p.setViewportSize({ width: 1400, height: 1300 });
	database(DB, '排期', TIMELINE);
	database(OTHER, '清单', { columns: COLUMNS, view: 'list' });
	row('tl-a', '甲', 10, { 开始: day(1), 结束: day(2) });
	row('tl-b', '乙', 10, {}, OTHER);
	row('tl-c', '丙', 20, {}, OTHER);
	await open(p, true);
	const today = (await block(p).locator('[data-timeline-today]').boundingBox())!;
	const box = (await line(p, 'tl-a').boundingBox())!;
	const target = line(p, 'tl-a');
	await block(p, OTHER).locator('[data-list-row="tl-b"]').dragTo(target, { targetPosition: { x: today.x + 1 + 5 * DAY - box.x, y: box.height - 3 }, force: true });
	await expect.poll(() => text('tl-b')).toContain(day(5));
	await expect.poll(() => order(p)).toEqual(['tl-a', 'tl-b']);
	await block(p).locator('[data-timeline-title="tl-a"]').dragTo(block(p, OTHER).locator('[data-list-row="tl-c"]'), { targetPosition: { x: 60, y: 3 } });
	await expect.poll(() => order(p)).toEqual(['tl-b']);
	expect(text('tl-a')).toContain(day(2));
});

test.describe('a finger, little room', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	test('the titles folded, on the bars; scrolled; a tap opens a row to give it days, never sets them', async ({ page: p }) => {
		database(DB, '计算', TIMELINE);
		row('tl-a', '甲', 10, { 开始: day(1), 结束: day(3) });
		row('tl-b', '乙', 20);
		await open(p);
		await expect(block(p).locator('[data-timeline-title]')).toHaveCount(0);
		await expect(bar(p, 'tl-a')).toContainText('甲');
		expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
		const before = text('tl-b');
		await line(p, 'tl-b').locator('[data-timeline-track]').tap({ position: { x: (await block(p).locator('[data-timeline-scroll]').evaluate((each) => each.scrollLeft)) + 260, y: 20 } });
		await expect(p.locator('.db-peek')).toBeVisible();
		expect(text('tl-b')).toBe(before);
	});
});

test('the calendar with an end column: a row on each of its days, over a week’s end; dragged by any of them, moved whole', async ({ page: p }) => {
	const now = new Date();
	const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
	const on = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
	database(DB, '计算', { ...TIMELINE, view: 'calendar' });
	row('tl-a', '甲', 10, { 开始: on(8), 结束: on(16) });
	await open(p);
	const shown = () => block(p).locator('[data-calendar-day]:has([data-calendar-row="tl-a"])').evaluateAll((each) => each.map((one) => (one as HTMLElement).dataset.calendarDay));
	const nine = Array.from({ length: 9 }, (_, n) => on(8 + n));
	await expect.poll(shown).toEqual(nine);
	await block(p).locator(`[data-calendar-day="${on(12)}"] [data-calendar-row]`).dragTo(block(p).locator(`[data-calendar-day="${on(14)}"]`));
	await expect.poll(() => text('tl-a')).toContain(on(18));
	expect(text('tl-a')).toContain(on(10));
	await undo(p).click();
	await expect.poll(shown).toEqual(nine);
});

test('the whole block chosen (the arrows come to it, all of the page): a bar and a column’s edge are dragged as ever', async ({ page: p }) => {
	database(DB, '计算', { ...TIMELINE, view: undefined, views: [{ id: 'aaaaaa', name: '线', type: 'timeline', calendarBy: '开始', endBy: '结束' }, { id: 'bbbbbb', name: '表', type: 'table' }] });
	row('tl-a', '甲', 10, { 开始: day(1), 结束: day(6) });
	await open(p);
	const choose: Array<() => Promise<void>> = [
		() => p.keyboard.press('ArrowDown'),
		async () => { for (let n = 0; n < 2; n += 1) await p.keyboard.press('ControlOrMeta+a'); },
	];
	let end = 6;
	for (const chosen of choose) {
		await editor(p).getByText('开头。').click();
		await chosen();
		await expect(block(p)).toHaveClass(/is-selected|pm-block-range/u);
		end -= 1;
		await drag(p, 'tl-a', -3, -DAY);
		await expect.poll(() => kept('tl-a')).toEqual([day(1), day(end)]);
	}
	await block(p).locator('[data-database-view-tab="表"]').click();
	const edge = block(p).locator('[data-database-resize="开始"]');
	await expect(edge).toBeAttached();
	await editor(p).getByText('开头。').click();
	await choose[1]!();
	await expect(block(p)).toHaveClass(/pm-block-range/u);
	const box = (await edge.boundingBox())!;
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await p.mouse.move(at.x, at.y);
	await p.mouse.down();
	await p.mouse.move(at.x + 60, at.y, { steps: 6 });
	await p.mouse.up();
	await expect.poll(() => text(DB)).toMatch(/"widths": \{\s*"开始": \d+/u);
});
