import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { editor, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// Rows moved: into another database (their menu, several chosen, dragged), onto the tree, among a page's lines; back.

const ROWS = ['db-move-a', 'db-move-b', 'db-move-c'];
const ALL = ['db-move-home', 'db-runs', 'db-papers', ...ROWS, 'db-move-x', 'db-move-page'];
const text = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const parent = (folder: string) => /^parent: ['"]?([^'"\n]*)/mu.exec(text(folder))?.[1] ?? '';
const database = (slug: string, title: string, config: object) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: db-move-home\n---\n\n\`\`\`database\n${JSON.stringify(config, null, 2)}\n\`\`\`\n`);
const row = (slug: string, title: string, of: string, order: number, props: object = {}) => writeArticle(slug, `---\ntitle: '${title}'\npubDate: 2026-10-01\ndraft: true\nparent: ${of}\norder: ${order}\nprops: ${JSON.stringify(props)}\n---\n\n正文。\n`);
const block = (p: Page, slug: string) => editor(p).locator(`.database-block[data-database="${slug}"]`);
const rowsOf = (p: Page, slug: string) => block(p, slug).locator('.database-row').evaluateAll((rows) => rows.map((each) => each.getAttribute('data-row')));

async function openBoth(p: Page, papers: object = {}): Promise<void> {
	database('db-runs', '计算', { columns: [{ name: '方法', type: 'select', options: ['DFT'] }, { name: '能量', type: 'number' }], view: 'table' });
	database('db-papers', '文献', { columns: [{ name: '方法', type: 'multi', options: ['综述'] }], view: 'table', ...papers });
	row('db-move-a', '甲', 'db-runs', 10, { 方法: 'DFT', 能量: -1.5 });
	row('db-move-b', '乙', 'db-runs', 20);
	row('db-move-c', '丙', 'db-runs', 30);
	writeArticle('db-move-page', "---\ntitle: '别的页'\npubDate: 2026-10-01\ndraft: true\n---\n\n正文。\n");
	writeArticle('db-move-home', "---\ntitle: '两个数据库'\npubDate: 2026-10-01\ndraft: true\n---\n" + '\n开头。\n\n```database\n{"source":"db-runs"}\n```\n\n中间一段。\n\n```database\n{"source":"db-papers"}\n```\n');
	await p.setViewportSize({ width: 1400, height: 1400 });
	await p.goto('/retainnote?article=db-move-home');
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(ROWS);
	await expect(block(p, 'db-papers').locator('.db-bar')).toBeVisible();
}
const undo = (p: Page) => p.getByRole('button', { name: '撤销', exact: true });
async function dragRow(p: Page, slug: string, to: Locator, targetPosition?: { x: number; y: number }): Promise<void> {
	const line = editor(p).locator(`[data-row="${slug}"]`);
	await line.hover();
	await line.locator('[data-database-row-handle]').dragTo(to, targetPosition ? { targetPosition } : {});
}

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of ALL) removeArticle(folder);
});

test('a row’s 移到… into another database: both shown at once, its values in the columns there, said so; 撤销 puts it back where it was', async ({ page: p }) => {
	await openBoth(p);
	const before = () => [parent('db-move-a'), /^order: .*$/mu.exec(text('db-move-a'))?.[0], /^props: (.*)$/mu.exec(text('db-move-a'))?.[1]?.replace(/\s/gu, '')];
	const was = before();
	await editor(p).locator('[data-row="db-move-a"]').hover();
	await editor(p).locator('[data-row="db-move-a"] [data-database-row-handle]').click();
	await p.locator('[data-database-row-action="move"]').click();
	const places = p.locator('#quick-find-dialog .quick-find-item');
	// The other databases first, told as such; not the one it is in.
	await expect(places.nth(0)).toContainText('文献');
	await expect(places.nth(0)).toContainText('数据库');
	await expect(places.filter({ hasText: /^\s*计算/u })).toHaveCount(0);
	await places.nth(0).click();
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-a']);
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-b', 'db-move-c']);
	await expect(block(p, 'db-papers').locator('[data-row="db-move-a"] .db-pill')).toHaveText('DFT');
	await expect(p.getByText('已移到《文献》。那里没有「能量」列，值还留在页面里')).toBeVisible();
	expect(text('db-move-a')).toContain('-1.5');
	await undo(p).click();
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(ROWS);
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual([]);
	expect(before()).toEqual(was);
});

test('several rows chosen: 移到… moves them together, and back together', async ({ page: p }) => {
	await openBoth(p);
	await editor(p).locator('[data-row="db-move-a"]').hover();
	await p.locator('[data-database-choose-row="db-move-a"]').click();
	await p.locator('[data-database-choose-row="db-move-c"]').click();
	await p.locator('[data-database-chosen-move]').click();
	await p.locator('#quick-find-dialog .quick-find-item', { hasText: '文献' }).click();
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-a', 'db-move-c']);
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-b']);
	await expect(p.locator('[data-database-chosen]')).toHaveCount(0);
	await undo(p).click();
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(ROWS);
});

test('a row dragged into another database: an empty one, then beside a row there; within its own still only put elsewhere', async ({ page: p }) => {
	await openBoth(p);
	await dragRow(p, 'db-move-b', block(p, 'db-papers').locator('.db-bar'), { x: 200, y: 10 });
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-b']);
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-a', 'db-move-c']);
	await expect(block(p, 'db-papers').locator('.is-row-drop')).toHaveCount(0);
	await dragRow(p, 'db-move-c', editor(p).locator('[data-row="db-move-b"]'), { x: 60, y: 3 });
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-c', 'db-move-b']);
	await dragRow(p, 'db-move-b', editor(p).locator('[data-row="db-move-c"]'), { x: 60, y: 3 });
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-b', 'db-move-c']);
	expect(parent('db-move-b')).toBe('db-papers');
});

test('a row dragged into a list of another database’s board: of that choice', async ({ page: p }) => {
	await openBoth(p, { columns: [{ name: '状态', type: 'select', options: ['在读', '读完'] }], view: 'board', group: '状态' });
	row('db-move-x', '丁', 'db-papers', 10, { 状态: '读完' });
	await p.reload();
	await expect(p.locator('[data-board-card="db-move-x"]')).toBeVisible();
	await dragRow(p, 'db-move-a', p.locator('[data-board-list="在读"]'));
	await expect(p.locator('[data-board-list="在读"] [data-board-card="db-move-a"]')).toBeVisible();
	expect(text('db-move-a')).toContain('在读');
	await undo(p).click();
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(ROWS);
	expect(text('db-move-a')).not.toContain('在读');
});

test('a row dragged onto a page of the tree, and among the lines of the page: under it, a page block there', async ({ page: p }) => {
	await openBoth(p);
	await dragRow(p, 'db-move-a', p.locator('.page-item[data-slug="db-move-page"] > .page-row'));
	await expect.poll(() => parent('db-move-a')).toBe('db-move-page');
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-b', 'db-move-c']);
	await dragRow(p, 'db-move-b', editor(p).getByText('中间一段。'), { x: 20, y: 3 });
	await expect.poll(() => parent('db-move-b')).toBe('db-move-home');
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-c']);
	await expect(editor(p).locator('.pm-page-link', { hasText: '乙' })).toHaveCount(1);
	await expect.poll(() => text('db-move-home').match(/\/blog\/db-move-b\//gu)?.length).toBe(1);
	await undo(p).click();
	await expect.poll(() => rowsOf(p, 'db-runs')).toEqual(['db-move-b', 'db-move-c']);
	await expect(editor(p).locator('.pm-page-link', { hasText: '乙' })).toHaveCount(0);
});

test('a page moved in the tree into a database shown: a row of it at once; a page moved while open keeps what is typed after', async ({ page: p }) => {
	await openBoth(p);
	const item = (slug: string) => p.locator(`.page-item[data-slug="${slug}"] > .page-row`);
	const over = (await item('db-papers').boundingBox())!;
	await item('db-move-page').dragTo(item('db-papers'), { targetPosition: { x: 80, y: over.height / 2 } });
	await expect.poll(() => rowsOf(p, 'db-papers')).toEqual(['db-move-page']);
	await item('db-papers').hover();
	await p.locator('.page-item[data-slug="db-papers"] .page-toggle').first().click();
	// The page open itself moved: what is typed after is saved in it where it is now.
	await item('db-move-page').click();
	await expect(editor(p)).toContainText('正文。');
	await item('db-move-page').dragTo(p.locator('.page-item[data-slug="db-runs"] > .page-row'), { targetPosition: { x: 80, y: over.height / 2 } });
	await expect.poll(() => parent('db-move-page')).toBe('db-runs');
	await editor(p).getByText('正文。').click();
	await p.keyboard.press('End');
	await p.keyboard.type('后来写的');
	await expect.poll(() => text('db-move-page'), { timeout: 15_000 }).toContain('正文。后来写的');
	expect(parent('db-move-page')).toBe('db-runs');
});
