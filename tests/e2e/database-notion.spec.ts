import { readFileSync } from 'node:fs';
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

const box = async (part: Locator) => (await part.boundingBox())!;

test('scrolled sideways, the titles and 新建 stay at the left', async ({ page: p }) => {
	const block = await open(p, { columns: Array.from({ length: 8 }, (_, at) => ({ name: `列${at}`, type: 'text' })), view: 'table' });
	const add = block.locator('[data-database-add-row] .db-stays');
	const before = await box(add);
	await block.locator('.db-scroll').evaluate((element) => (element.scrollLeft = 300));
	await expect.poll(async () => (await box(block.locator('[data-column-head="列0"]'))).x).toBeLessThan(before.x + 280 - 200);
	expect(Math.round((await box(add)).x)).toBe(Math.round(before.x));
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
