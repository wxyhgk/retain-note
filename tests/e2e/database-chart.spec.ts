import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// The database's chart (editor/database/DatabaseChart.tsx); what it counts is in packages/database/test/chart.test.ts.

const HOME = 'db-chart-home';
const DB = 'db-chart';
const text = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const database = (config: object) => writeArticle(DB, `---\ntitle: '计算'\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: ${HOME}\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
const row = (slug: string, title: string, order: number, props: object = {}) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\norder: ${order}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`);
const config = () => JSON.parse(/```database\n([\s\S]*?)\n```/u.exec(text(DB))![1]!);
const block = (p: Page) => editor(p).locator(`.database-block[data-database="${DB}"]`);
const marks = (p: Page) => block(p).locator('[data-chart-mark]');
const said = (p: Page) => marks(p).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));
const listed = (p: Page) => block(p).locator('[data-chart-list] [data-chart-row]').evaluateAll((all) => all.map((each) => each.getAttribute('data-chart-row')));
const settings = async (p: Page) => {
	await block(p).locator('[data-database-settings]').click();
	await p.locator('[data-database-chart-menu]').click();
};

async function open(p: Page): Promise<void> {
	writeArticle(HOME, `---\ntitle: '图表'\npubDate: 2026-10-01\ndraft: true\n---\n\n开头。\n\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n\n结尾。\n`);
	await p.goto(`/retainnote?article=${HOME}`);
	await expect(block(p).locator('.db-bar')).toBeVisible();
}

test.use({ viewport: { width: 1400, height: 1300 } });
test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of readdirSync(process.env.RETAINNOTE_BLOG_DIR!)) if (folder.startsWith('db-chart') || folder.startsWith('note-')) removeArticle(folder);
});

const COLUMNS = [{ name: '方法', type: 'select', options: ['DFT', 'MP2'] }, { name: '能量', type: 'number' }, { name: '耗时', type: 'number' }, { name: '收敛', type: 'checkbox' }];
const rows = () => {
	row('db-chart-a', '甲', 10, { 方法: 'DFT', 能量: -76.4123, 耗时: 1, 收敛: true });
	row('db-chart-b', '乙', 20, { 方法: 'DFT', 能量: -75.1, 耗时: 100 });
	row('db-chart-c', '丙', 30, { 方法: 'MP2', 能量: 2.5, 耗时: 10000, 收敛: true });
	row('db-chart-d', '丁', 40, { 耗时: 10 });
};

test('a chart added as a view: the rows by their choice; a bar clicked lists its rows, opened there; the search and the filters kept to; a value changed, the chart with it', async ({ page: p }) => {
	database({ columns: COLUMNS, view: 'table' });
	rows();
	await open(p);
	await block(p).locator('[data-database-add-view]').click();
	await p.locator('[data-database-new-view="chart"]').click();
	await expect.poll(() => said(p)).toEqual(['DFT，行数 2', 'MP2，行数 1', '未填，行数 1']);
	await expect.poll(() => config().views?.map(({ id: _, ...view }: { id: string }) => view)).toEqual([{ type: 'table' }, { name: '图表', type: 'chart', chart: { x: '方法' } }]);

	await marks(p).first().click();
	await expect.poll(() => listed(p)).toEqual(['db-chart-a', 'db-chart-b']);
	await block(p).locator('[data-chart-row="db-chart-b"]').click();
	await expect(p.locator('[data-database-peek-title]')).toHaveValue('乙');
	// Its value changed there: what is drawn and listed follows.
	await p.locator('[data-database-peek] [data-column="收敛"] input[type="checkbox"], [data-database-peek] [data-column="收敛"] [role="checkbox"]').first().click();
	await expect.poll(() => text('db-chart-b')).toContain('"收敛": true');
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-database-peek]')).toHaveCount(0);
	await expect.poll(() => listed(p)).toEqual(['db-chart-a', 'db-chart-b']);
	await block(p).locator('[data-chart-list-close]').click();
	await expect(block(p).locator('[data-chart-list]')).toHaveCount(0);

	// Its table for who cannot see it: the same numbers.
	await expect(block(p).locator('[data-chart-table] tbody tr')).toHaveText(['DFT2', 'MP21', '未填1']);
	await block(p).locator('[data-database-search]').click();
	await p.locator('[data-database-search-input]').fill('甲');
	await expect.poll(() => said(p)).toEqual(['DFT，行数 1']);
	await p.locator('[data-database-search-input]').fill('没有这一行');
	await expect(marks(p)).toHaveCount(0);
});

test('“or” filters: only the rows that pass are in it', async ({ page: p }) => {
	database({ columns: COLUMNS, view: 'chart', chart: { x: '方法' }, filterGroup: { match: 'any', rules: [{ column: '方法', op: 'any', value: ['MP2'] }, { column: '能量', op: 'lt', value: '-76' }] } });
	rows();
	const before = text(DB);
	await open(p);
	await expect.poll(() => said(p)).toEqual(['DFT，行数 1', 'MP2，行数 1']);
	expect(text(DB)).toBe(before);
});

test('its settings, in force as chosen: what kind, of which number, in series; numbers as they were written; the rows with none told', async ({ page: p }) => {
	database({ columns: COLUMNS, view: 'chart', chart: { x: '方法' } });
	rows();
	await open(p);
	await settings(p);
	await p.locator('[data-chart-calc]').selectOption('min');
	await expect.poll(() => said(p)).toEqual(['DFT，最小 · 能量 -76.4123，2 行', 'MP2，最小 · 能量 2.5，1 行']);
	await p.locator('[data-chart-kind="line"]').click();
	await p.locator('[data-chart-series]').selectOption('收敛');
	await expect(block(p).locator('[data-chart-legend] li')).toHaveText(['已勾选', '未勾选']);
	await expect.poll(() => config().chart).toEqual({ x: '方法', calc: 'min', y: '能量', kind: 'line', series: '收敛' });
	await p.locator('[data-chart-kind="scatter"]').click();
	await p.locator('[data-chart-x]').selectOption('耗时');
	await p.locator('[data-chart-toggle="log-x"]').click();
	await expect.poll(async () => (await said(p))[0]).toBe('甲，耗时 1，能量 -76.4123，已勾选');
	await expect(marks(p)).toHaveCount(3);
	await p.keyboard.press('Escape');
	await block(p).locator('[data-chart-left]').click();
	await expect.poll(() => listed(p)).toEqual(['db-chart-d']);
});

test('with the keys: one Tab in, the arrows from one to the next, what it is shown; Enter lists its rows, Esc back to it', async ({ page: p }) => {
	database({ columns: COLUMNS, view: 'chart', chart: { x: '方法', series: '收敛' } });
	rows();
	await open(p);
	await expect(block(p).locator('[data-chart-mark][tabindex="0"]')).toHaveCount(1);
	await marks(p).first().focus();
	await p.keyboard.press('ArrowRight');
	await expect(p.locator('[data-chart-mark]:focus')).toHaveAttribute('aria-label', 'MP2，已勾选，行数 1');
	await expect(block(p).locator('[data-chart-tip]')).toContainText('MP2');
	await p.keyboard.press('Home');
	await p.keyboard.press('ArrowUp');
	await expect(p.locator('[data-chart-mark]:focus')).toHaveAttribute('aria-label', 'DFT，未勾选，行数 1');
	await p.keyboard.press('Enter');
	await expect(block(p).locator('[data-chart-row="db-chart-b"]')).toBeFocused();
	await p.keyboard.press('Escape');
	await expect(p.locator('[data-chart-mark]:focus')).toHaveAttribute('aria-label', 'DFT，未勾选，行数 1');
	await expect(block(p).locator('[data-chart-list]')).toHaveCount(0);
});

test('a column of it renamed, then taken away: its settings follow; a scatter short of numbers says so, one added there', async ({ page: p }) => {
	database({ columns: COLUMNS.slice(0, 2), views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '图', type: 'chart', chart: { x: '方法', calc: 'sum', y: '能量' } }, { id: 'cccccc', name: '散', type: 'chart', chart: { kind: 'scatter', y: '能量' } }] });
	rows();
	await open(p);
	await block(p).locator('[data-column-head="能量"]').click();
	await p.locator('[data-database-column-name]').fill('E');
	await p.keyboard.press('Enter');
	await expect.poll(() => config().views.slice(1).map((view: { chart: object }) => view.chart)).toEqual([{ x: '方法', calc: 'sum', y: 'E' }, { kind: 'scatter', y: 'E' }]);
	await expect(block(p).locator('[data-column-head="E"]')).toBeVisible();
	// Of another kind: no sum of words.
	await block(p).locator('[data-column-head="方法"]').click();
	await p.locator('[data-database-column-type-menu]').click();
	await p.locator('[data-database-column-type="text"]').click();
	await p.keyboard.press('Escape');
	await expect.poll(() => config().columns[0].type).toBe('text');
	expect(config().views[1].chart).toEqual({ x: '方法', calc: 'sum', y: 'E' });
	await block(p).locator('[data-database-view-tab="散"]').click();
	await expect(block(p).locator('[data-chart-no-numbers]')).toContainText('现在只有「E」');
	await block(p).locator('[data-chart-make-number]').click();
	await expect.poll(() => config().columns.map((each: { name: string }) => each.name)).toEqual(['方法', 'E', '数字']);
	await expect(block(p).locator('[data-chart-wrong]')).toContainText('都有数字');
	// Taken away: what is left of the settings stays.
	await block(p).locator('[data-database-view-tab="表"]').click();
	await block(p).locator('[data-column-head="E"]').click();
	await p.locator('[data-database-delete-column]').click();
	await p.locator('[data-database-confirm-delete]').click();
	await expect.poll(() => config().views.slice(1).map((view: { chart: object }) => view.chart)).toEqual([{ x: '方法', calc: 'sum' }, { kind: 'scatter' }]);
});

test('a new row made in a chart is opened beside it, its title to be typed; narrow, nothing runs over the page', async ({ page: p }) => {
	database({ columns: COLUMNS, view: 'chart', chart: { kind: 'donut', x: '方法' } });
	rows();
	await open(p);
	await expect(marks(p)).toHaveCount(3);
	await block(p).locator('[data-database-add]').first().click();
	await expect(p.locator('[data-database-peek-title]')).toBeFocused();
	await p.setViewportSize({ width: 390, height: 844 });
	await p.goto(`/retainnote?article=${HOME}`);
	await expect(marks(p)).toHaveCount(3);
	expect(await block(p).locator('.db-chart').evaluate((at) => at.scrollWidth - at.clientWidth)).toBeLessThanOrEqual(0);
});

test('a thousand rows, fifty kinds: drawn, gone over and set without a wait', async ({ page: p }) => {
	test.setTimeout(180_000);
	const options = Array.from({ length: 50 }, (_, index) => `方法${index}`);
	database({ columns: [{ name: '方法', type: 'select', options }, { name: '能量', type: 'number' }, { name: '耗时', type: 'number' }], view: 'chart', chart: { x: '方法' } });
	for (let index = 0; index < 1000; index += 1) row(`db-chart-${index}`, `第${index}行`, index, { 方法: options[index % 50], 能量: Math.sin(index) * 100, 耗时: index + 1 });
	await open(p);
	await expect(marks(p)).toHaveCount(50, { timeout: 60_000 });
	await settings(p);
	/** From a choice made to what it drew on the screen. */
	const timed = (mark: string, many: number) => p.evaluate(async ([mark, many]) => {
		const from = performance.now();
		document.querySelector<HTMLElement>(mark as string)!.click();
		while (document.querySelectorAll('[data-chart-mark]').length !== many && performance.now() - from < 20_000) await new Promise(requestAnimationFrame);
		await new Promise(requestAnimationFrame);
		return Math.round(performance.now() - from);
	}, [mark, many] as const);
	const scatter = await timed('[data-chart-kind="scatter"]', 1000);
	const ring = await timed('[data-chart-kind="donut"]', 9);
	const bars = await timed('[data-chart-kind="column"]', 50);
	await timed('[data-chart-kind="scatter"]', 1000);
	const over = await p.evaluate(async () => {
		const at = document.querySelector('[data-chart-drawing]')!;
		const box = at.getBoundingClientRect();
		const frames: number[] = [];
		for (let index = 0; index < 40; index += 1) {
			const from = performance.now();
			at.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: box.left + (box.width * index) / 40, clientY: box.top + 150 }));
			await new Promise(requestAnimationFrame);
			frames.push(performance.now() - from);
		}
		// (The first ones still pay for the drawing just put there.)
		const after = frames.slice(3).sort((a, b) => a - b);
		return [Math.round(after[after.length >> 1]!), Math.round(after.at(-1)!)];
	});
	console.log(`chart, 1000 rows: scatter ${scatter} ms, donut ${ring} ms, columns ${bars} ms, hover frame ${over[0]} ms, slowest ${over[1]} ms`);
	expect(Math.max(scatter, ring, bars)).toBeLessThan(2000);
	expect(over[0]).toBeLessThan(100);
});
