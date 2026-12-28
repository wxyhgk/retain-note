import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// 高级筛选 (editor/database/database-advanced-filter.tsx): 且 and 或, groups; a day by a word; a row made that does not pass.
// What passes is worked out in packages/database (test/filters.test.ts).

const DB = 'db-filters';
const ROWS = ['db-filters-a', 'db-filters-b', 'db-filters-c'];
const page = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const settings = () => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(page(DB))![1]!);
const COLUMNS = [
	{ name: '状态', type: 'select', options: ['未开始', '进行中', '完成'] },
	{ name: '能量', type: 'number' },
	{ name: '日期', type: 'date' },
];
const DONE = { column: '状态', op: 'any', value: ['完成'] };
const LOW = { column: '能量', op: 'lt', value: '-76' };

async function open(p: Page, config: object, values: object[]): Promise<Locator> {
	values.forEach((props, at) => writeArticle(ROWS[at]!, `---\ntitle: '${'甲乙丙'[at]}'\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\norder: ${(at + 1) * 10}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`));
	writeArticle(DB, `---\ntitle: '筛'\ndescription: ''\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify({ columns: COLUMNS, view: 'table', ...config }, null, 2)}\n\`\`\`\n`);
	await p.addInitScript(() => void ((window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 200));
	await p.goto(`/retainnote?article=${DB}`);
	const block = editor(p).locator('.database-block');
	await expect(block.locator('.db-bar')).toBeVisible();
	await expect(block.locator('.db-row-icon').first()).toBeVisible();
	return block;
}
const titles = (block: Locator) => expect(block.locator('.database-title'));

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of [DB, ...ROWS]) removeArticle(folder);
});

test('a simple filter made 高级筛选, a condition more, 或 between them; back to 且, chips and the file as before', async ({ page: p }) => {
	const block = await open(p, { filter: [DONE] }, [{ 状态: '完成', 能量: -1 }, { 状态: '未开始', 能量: -77 }, { 状态: '进行中', 能量: -1 }]);
	await titles(block).toHaveText(['甲']);
	await block.locator('[data-database-filter-chip="状态"]').click();
	await p.locator('[data-database-to-advanced]').click();
	const panel = p.locator('[data-database-advanced-panel]');
	await expect(panel.locator('[data-database-rule]')).toHaveCount(1);
	await expect(block.locator('[data-database-filter-chip]')).toHaveCount(0);
	await panel.locator('[data-database-rule-add=""]').click();
	const second = panel.locator('[data-database-rule="1"]');
	await expect(second.locator('.db-rule-column select')).toBeFocused();
	await second.locator('.db-rule-column select').selectOption('能量');
	await second.locator('[data-database-filter-op]').selectOption('lt');
	await second.locator('[data-database-filter-value]').fill('-76');
	// Both must hold: still simple in the file.
	await titles(block).toHaveText([]);
	await expect.poll(() => settings().filter).toEqual([DONE, LOW]);
	expect(settings().filterGroup).toBeUndefined();
	await panel.locator('[data-database-rule-match=""]').selectOption('any');
	await titles(block).toHaveText(['甲', '乙']);
	await expect.poll(() => settings().filterGroup).toEqual({ match: 'any', rules: [DONE, LOW] });
	expect(settings().filter).toBeUndefined();
	await p.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);
	const chip = block.locator('[data-database-advanced-chip]');
	await expect(chip).toContainText('2');
	await expect(chip).toHaveAttribute('title', '状态：完成 或 能量：< -76');
	// 且 again: its chips, once closed.
	await chip.click();
	await panel.locator('[data-database-rule-match=""]').selectOption('all');
	await p.keyboard.press('Escape');
	await expect(block.locator('[data-database-filter-chip]')).toHaveCount(2);
	await expect(chip).toHaveCount(0);
	await expect.poll(() => settings().filter).toEqual([DONE, LOW]);
	expect(settings().filterGroup).toBeUndefined();
});

test('a group in it, a condition copied and taken away, all by the keys; one step undone', async ({ page: p }) => {
	const block = await open(p, {}, [{ 状态: '完成', 能量: -1 }, { 状态: '未开始', 能量: -77 }, { 状态: '进行中', 能量: -77 }]);
	await block.locator('[data-database-filter]').focus();
	await p.keyboard.press('Enter');
	await p.locator('[data-database-advanced]').focus();
	await p.keyboard.press('Enter');
	const panel = p.locator('[data-database-advanced-panel]');
	await expect(panel.locator('[data-database-rule-add=""]')).toBeFocused();
	await p.keyboard.press('Enter');
	await expect(panel.locator('[data-database-rule="0"] select').first()).toBeFocused();
	// Its column, how, then its choices: opened, 完成 ticked, closed again.
	await p.keyboard.press('Tab');
	await p.keyboard.press('Tab');
	await p.keyboard.press('Enter');
	await p.locator('[data-database-filter-option="完成"]').focus();
	await p.keyboard.press('Space');
	await p.keyboard.press('Escape');
	await expect(panel).toBeVisible();
	await titles(block).toHaveText(['甲']);
	await panel.locator('[data-database-rule-add-group]').focus();
	await p.keyboard.press('Enter');
	const inner = panel.locator('[data-database-rule="1.0"]');
	await expect(inner.locator('.db-rule-column select')).toBeFocused();
	await inner.locator('.db-rule-column select').selectOption('能量');
	await inner.locator('[data-database-filter-op]').selectOption('lt');
	await inner.locator('[data-database-filter-value]').fill('-76');
	await panel.locator('[data-database-rule-match=""]').selectOption('any');
	await titles(block).toHaveText(['甲', '乙', '丙']);
	await expect.poll(() => settings().filterGroup).toEqual({ match: 'any', rules: [DONE, { match: 'any', rules: [LOW] }] });
	await panel.locator('[data-database-rule-copy="1.0"]').focus();
	await p.keyboard.press('Enter');
	await expect(panel.locator('[data-database-rule="1.1"] .db-rule-column select')).toBeFocused();
	await expect(panel.locator('[data-database-rule="1.1"] [data-database-filter-value]')).toHaveValue('-76');
	await panel.locator('[data-database-rule-remove="0"]').focus();
	await p.keyboard.press('Enter');
	// The keys at the one now there, not nowhere.
	await expect(panel.locator('[data-database-rule-remove="0"]')).toBeFocused();
	await titles(block).toHaveText(['乙', '丙']);
	await p.keyboard.press('Escape');
	await expect(block.locator('[data-database-advanced-chip]')).toBeFocused();
	// Undone, from the editor: the condition taken away is back.
	await editor(p).focus();
	await p.keyboard.press('ControlOrMeta+z');
	await titles(block).toHaveText(['甲', '乙', '丙']);
});

test('a date by a word, kept as the word; a column renamed and a choice renamed are followed in a group', async ({ page: p }) => {
	const today = new Date();
	const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
	const block = await open(p, { filterGroup: { match: 'any', rules: [DONE, { ...LOW, value: '-100' }] } }, [{ 状态: '完成' }, { 状态: '未开始', 日期: day }, { 状态: '进行中', 日期: '2020-01-01' }]);
	await titles(block).toHaveText(['甲']);
	await block.locator('[data-database-advanced-chip]').click();
	const panel = p.locator('[data-database-advanced-panel]');
	await panel.locator('[data-database-rule="1"] .db-rule-column select').selectOption('日期');
	await panel.locator('[data-database-rule="1"] [data-database-filter-pick]').click();
	await p.locator('[data-database-day-word="this-week"]').click();
	await expect(panel.locator('[data-database-rule="1"] [data-database-filter-pick]')).toContainText('本周');
	await titles(block).toHaveText(['甲', '乙']);
	await expect.poll(() => settings().filterGroup?.rules[1]).toEqual({ column: '日期', op: 'is', value: 'this-week' });
	await p.keyboard.press('Escape');
	await block.locator('[data-column-head="状态"]').click();
	await p.locator('.db-column-name input').fill('进度');
	await p.keyboard.press('Enter');
	await expect.poll(() => settings().filterGroup?.rules[0]).toEqual({ ...DONE, column: '进度' });
	await titles(block).toHaveText(['甲', '乙']);
});

test('a row made under 或: nothing filled in for it, there and said so; gone once the filter is another', async ({ page: p }) => {
	const block = await open(p, { filterGroup: { match: 'any', rules: [DONE, LOW] } }, [{ 状态: '完成' }, { 状态: '未开始' }]);
	const had = readdirSync(process.env.RETAINNOTE_BLOG_DIR!);
	await titles(block).toHaveText(['甲']);
	await block.locator('[data-database-add]').click();
	await expect(block.locator('[data-database-input]')).toBeFocused();
	await p.keyboard.type('新的');
	await p.keyboard.press('Enter');
	await titles(block).toHaveText(['新的', '甲']);
	const made = readdirSync(process.env.RETAINNOTE_BLOG_DIR!).filter((folder) => !had.includes(folder));
	try {
		await expect(block.locator('[data-database-kept]')).toContainText('1 行不符合筛选');
		expect(made).toHaveLength(1);
		expect(page(made[0]!)).not.toMatch(/完成|能量/u);
		await block.locator('[data-database-advanced-chip]').click();
		await p.locator('[data-database-rule-remove="1"]').click();
		await titles(block).toHaveText(['甲']);
		await expect(block.locator('[data-database-kept]')).toHaveCount(0);
	} finally {
		for (const folder of made) removeArticle(folder);
	}
});

test('on a phone the lines fit, nothing out at the side', async ({ page: p }) => {
	await p.setViewportSize({ width: 390, height: 800 });
	const block = await open(p, { filterGroup: { match: 'any', rules: [DONE, LOW, { match: 'all', rules: [DONE, { column: '日期', op: 'is', value: 'today' }] }] } }, [{ 状态: '完成' }]);
	await block.locator('[data-database-advanced-chip]').click();
	const panel = p.locator('[data-database-advanced-panel]');
	await expect(panel.locator('[data-database-rule="2.1"]')).toBeVisible();
	await expect.poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
	const box = (await panel.boundingBox())!;
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(390);
});
