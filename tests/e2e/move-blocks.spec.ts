import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, saveStatus, slug, writeArticle, writeFixtureFile } from './retainnote.ts';

// 移到…, as Notion's「Move to」(and Ramet's page drop): blocks dragged by their handle (or selected as blocks) onto a page
// block of the page, or onto a page in the tree, go to the end of that page, the files they show copied along; the
// block menu's「移到…」asks which page. 撤销 puts them back on both pages. A page block never goes into its own page or
// one under it.

const blog = () => process.env.RETAINNOTE_BLOG_DIR!;
const source = (folder: string) => readFileSync(join(blog(), folder, 'index.md'), 'utf8');
const PAGES = ['move-target', 'move-other', 'move-under'];
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

function page(title: string, extra = ''): string {
	return `---\ntitle: '${title}'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n${extra}---\n\n${title}原有的段落。\n`;
}

const row = (tab: Page, title: string) => tab.locator('.page-item', { has: tab.locator('.page-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
const block = (tab: Page, text: string) => editor(tab).locator('> p', { hasText: text });

/** The handle of the block `target` (hovered first), once it is beside it. */
async function gripOf(tab: Page, target: Locator): Promise<Locator> {
	await target.scrollIntoViewIfNeeded();
	const box = (await target.boundingBox())!;
	await tab.mouse.move(box.x + 20, box.y + box.height / 2);
	const grip = tab.locator('.milkdown-block-handle .operation-item').last();
	await expect.poll(async () => Math.abs(((await grip.boundingBox())?.y ?? -100) - box.y)).toBeLessThan(box.height);
	return grip;
}

/** Pressed at `from` (a point), moved by steps to the middle of `onto`, held there a moment, let go. */
async function dragTo(tab: Page, from: { x: number; y: number }, onto: Locator): Promise<void> {
	await tab.mouse.move(from.x, from.y);
	await tab.mouse.down();
	await tab.mouse.move(from.x + 10, from.y + 20, { steps: 5 });
	const box = (await onto.boundingBox())!;
	await tab.mouse.move(box.x + Math.min(box.width / 2, 60), box.y + box.height / 2, { steps: 15 });
	await tab.mouse.move(box.x + Math.min(box.width / 2, 60) + 2, box.y + box.height / 2, { steps: 2 });
}

/** What the server keeps of the shared documents (server/collab/live-articles.mjs), let go: it may still be writing it a moment. */
function forgetShared(): void {
	rmSync(join(blog(), '.retainnote-cache', 'collab'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

test.beforeEach(() => {
	forgetShared();
	for (const folder of PAGES) removeArticle(folder);
	resetFixture();
	writeArticle('move-target', page('目标页', `parent: ${slug}\n`));
	writeArticle('move-other', page('别处的页'));
	writeArticle('move-under', page('目标页下面', 'parent: move-target\n'));
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n[目标页](/blog/move-target/)\n\n要移走的第一段。\n\n要移走的第二段，带 $x^2$ 公式。\n\n![图](./img/plot.png)\n\n- 列表一\n  - 嵌套二\n\n留下的段落。\n');
});
test.afterEach(() => {
	for (const folder of PAGES) removeArticle(folder);
});

test('a block dragged by its handle onto a page block goes to the end of that page; 撤销 puts it back on both', async ({ page: tab }) => {
	await openRetainNote(tab, { autosaveDelay: 300 });
	const moving = block(tab, '要移走的第一段。');
	const grip = await gripOf(tab, moving);
	const g = (await grip.boundingBox())!;
	const pageBlock = editor(tab).locator('p.pm-page-link', { hasText: '目标页' });
	await dragTo(tab, { x: g.x + g.width / 2, y: g.y + g.height / 2 }, pageBlock);
	// Into the page: the page block marked, no line of where it would go here.
	await expect(pageBlock).toHaveClass(/is-blocks-drop/u);
	await tab.screenshot({ path: process.env.MOVE_BLOCKS_SHOTS ? join(process.env.MOVE_BLOCKS_SHOTS, 'move-onto-page-block.png') : test.info().outputPath('onto.png') });
	await tab.mouse.up();

	await expect(tab.getByText('已移到《目标页》')).toBeVisible();
	await expect(block(tab, '要移走的第一段。')).toHaveCount(0);
	await expect(pageBlock).not.toHaveClass(/is-blocks-drop/u);
	await expect.poll(() => source('move-target')).toMatch(/目标页原有的段落。\n\n要移走的第一段。\n$/u);
	await expect.poll(savedMarkdown).not.toContain('要移走的第一段。');
	// The rest as it was: the page block, the blocks round it.
	expect(savedMarkdown()).toMatch(/\[目标页\]\(\/blog\/move-target\/\)\n\n要移走的第二段/u);
	await tab.screenshot({ path: process.env.MOVE_BLOCKS_SHOTS ? join(process.env.MOVE_BLOCKS_SHOTS, 'move-toast.png') : test.info().outputPath('toast.png') });

	await tab.locator('.retainnote-toast-action', { hasText: '撤销' }).click();
	await expect(block(tab, '要移走的第一段。')).toBeVisible();
	await expect(editor(tab).locator('> p').filter({ hasText: /^(\[|目标页|要移走的第一段|要移走的第二段)/u })).toHaveText(['目标页', '要移走的第一段。', /^要移走的第二段/u]);
	await expect.poll(() => source('move-target')).not.toContain('要移走的第一段。');
	expect(source('move-target')).toMatch(/目标页原有的段落。\n$/u);
	await expect.poll(savedMarkdown).toMatch(/\[目标页\]\(\/blog\/move-target\/\)\n\n要移走的第一段。\n\n要移走的第二段/u);
});

test('blocks selected together, dragged onto a page in the tree: there, with the picture they show (renamed beside one of the same name), formula and list as written', async ({ page: tab }) => {
	// A picture of the same name and other bytes in the page they go to: kept, the one coming in beside it.
	mkdirSync(join(blog(), 'move-other', 'img'), { recursive: true });
	writeFileSync(join(blog(), 'move-other', 'img', 'plot.png'), Buffer.from('other picture'));
	await openRetainNote(tab, { autosaveDelay: 300 });
	// From the second paragraph to the list, as blocks: a drag in the margin, as the author selects them.
	const first = block(tab, '要移走的第二段');
	const last = editor(tab).locator('> ul').first();
	await last.scrollIntoViewIfNeeded();
	const a = (await first.boundingBox())!;
	const b = (await last.boundingBox())!;
	const margin = (await editor(tab).boundingBox())!.x + 4;
	await tab.mouse.move(margin, a.y + a.height / 2);
	await tab.mouse.down();
	await tab.mouse.move(margin + 2, a.y + 20, { steps: 4 });
	await tab.mouse.move(margin + 2, b.y + b.height - 4, { steps: 10 });
	await tab.mouse.up();
	await expect(editor(tab).locator('.pm-block-range')).toHaveCount(3);

	// Dragged from one of them onto 别处的页 in the tree.
	const from = (await first.boundingBox())!;
	const target = row(tab, '别处的页');
	await dragTo(tab, { x: from.x + 30, y: from.y + from.height / 2 }, target);
	await expect(target).toHaveClass(/is-drop-into/u);
	await tab.screenshot({ path: process.env.MOVE_BLOCKS_SHOTS ? join(process.env.MOVE_BLOCKS_SHOTS, 'move-onto-tree-row.png') : test.info().outputPath('tree.png') });
	await tab.mouse.up();

	await expect(tab.getByText('已移到《别处的页》')).toBeVisible();
	await expect(target).not.toHaveClass(/is-drop-into/u);
	await expect(block(tab, '要移走的第二段')).toHaveCount(0);
	await expect(editor(tab).locator('> ul')).toHaveCount(0);
	await expect.poll(() => source('move-other')).toContain('要移走的第二段');
	const there = source('move-other');
	expect(there).toMatch(/别处的页原有的段落。\n\n要移走的第二段，带 \$x\^2\$ 公式。\n\n!\[图\]\(\.\/img\/plot-1\.png\)\n\n[-*] 列表一\n\s+[-*] 嵌套二\n$/u);
	expect(readFileSync(join(blog(), 'move-other', 'img', 'plot-1.png'))).toEqual(PNG);
	expect(readFileSync(join(blog(), 'move-other', 'img', 'plot.png'), 'utf8')).toBe('other picture');
	// The picture stays here too (another block may show it).
	expect(existsSync(join(blog(), slug, 'img', 'plot.png'))).toBe(true);
	await expect.poll(savedMarkdown).not.toContain('要移走的第二段');
	expect(savedMarkdown()).toMatch(/\[目标页\]\(\/blog\/move-target\/\)\n\n要移走的第一段。\n\n留下的段落。/u);

	// Opened there, the picture shows.
	await row(tab, '别处的页').locator('.page-row').click();
	await expect(editor(tab).locator('img[src*="plot-1.png"]')).toHaveCount(1);
});

test('「移到…」 in the block menu asks which page (not the page it is in); the page open in another window takes the blocks in', async ({ page: tab, context }) => {
	await openRetainNote(tab, { autosaveDelay: 300 });
	// 目标页 open in a window of its own.
	const other = await context.newPage();
	await other.goto('/retainnote?article=move-target');
	await expect(other.locator('#save-status')).toHaveText('已载入');

	const grip = await gripOf(tab, block(tab, '要移走的第一段。'));
	await grip.click();
	await expect(tab.locator('.milkdown-block-menu')).toHaveAttribute('data-show', 'true');
	await tab.locator('.milkdown-block-menu [data-key="move-to"]').click();
	await expect(tab.locator('#quick-find-input')).toHaveAttribute('placeholder', '移到哪个页面…');
	// Not the page it is in, nor 最上层.
	await expect(tab.locator('.quick-find-item', { hasText: '别处的页' })).toHaveCount(1);
	await expect(tab.locator('.quick-find-item', { hasText: /^RetainNote 测试夹具/u })).toHaveCount(0);
	await expect(tab.locator('.quick-find-item', { hasText: '最上层' })).toHaveCount(0);
	await tab.locator('#quick-find-input').fill('目标页');
	await tab.screenshot({ path: process.env.MOVE_BLOCKS_SHOTS ? join(process.env.MOVE_BLOCKS_SHOTS, 'move-to-chooser.png') : test.info().outputPath('chooser.png') });
	await tab.locator('.quick-find-item', { hasText: /^目标页/u }).first().click();

	await expect(tab.getByText('已移到《目标页》')).toBeVisible();
	await expect(block(tab, '要移走的第一段。')).toHaveCount(0);
	await expect(editor(other).locator('p', { hasText: '要移走的第一段。' })).toBeVisible({ timeout: 15_000 });
	await expect(editor(other).locator('> p').last()).toHaveText('要移走的第一段。');

	await tab.locator('.retainnote-toast-action', { hasText: '撤销' }).click();
	await expect(block(tab, '要移走的第一段。')).toBeVisible();
	await expect(editor(other).locator('p', { hasText: '要移走的第一段。' })).toHaveCount(0, { timeout: 15_000 });
	await other.close();
});

test('a page block never goes into its own page or one under it; dragged to another page, its page goes there too', async ({ page: tab }) => {
	await openRetainNote(tab, { autosaveDelay: 300 });
	const pageBlock = editor(tab).locator('p.pm-page-link', { hasText: '目标页' });
	// The tree unfolded to show the page under 目标页.
	await expect(row(tab, '目标页')).toBeVisible();
	const toggle = row(tab, '目标页').locator('.page-toggle');
	if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
	await expect(row(tab, '目标页下面')).toBeVisible();

	// Onto its own page, and onto the one under it: nothing marked, nothing moved.
	for (const title of ['目标页', '目标页下面']) {
		const grip = await gripOf(tab, pageBlock);
		const g = (await grip.boundingBox())!;
		await dragTo(tab, { x: g.x + g.width / 2, y: g.y + g.height / 2 }, row(tab, title));
		await expect(row(tab, title)).not.toHaveClass(/is-drop-into/u);
		await tab.mouse.up();
		await expect(pageBlock).toBeVisible();
	}
	expect(source('move-target')).not.toContain('/blog/move-target/');
	expect(source('move-under')).not.toContain('/blog/move-target/');

	// 移到… does not offer them either.
	const grip = await gripOf(tab, pageBlock);
	await grip.click();
	await tab.locator('.milkdown-block-menu [data-key="move-to"]').click();
	await tab.locator('#quick-find-input').fill('目标页');
	await expect(tab.locator('.quick-find-item', { hasText: /^目标页/u })).toHaveCount(0);
	await tab.keyboard.press('Escape');

	// To another page: the page block there, and 目标页 under it in the tree.
	const again = await gripOf(tab, pageBlock);
	const g = (await again.boundingBox())!;
	await dragTo(tab, { x: g.x + g.width / 2, y: g.y + g.height / 2 }, row(tab, '别处的页'));
	await expect(row(tab, '别处的页')).toHaveClass(/is-drop-into/u);
	await tab.mouse.up();
	await expect(tab.getByText('已移到《别处的页》')).toBeVisible();
	await expect(pageBlock).toHaveCount(0);
	await expect.poll(() => source('move-target')).toMatch(/\nparent: "?move-other"?\n/u);
	expect(source('move-other').match(/\[目标页\]\(\/blog\/move-target\/\)/gu)).toHaveLength(1);
	await expect.poll(savedMarkdown).not.toContain('/blog/move-target/');
	await expect(row(tab, '目标页')).toHaveCSS('--depth', '1');
});

test('dragging a block within the page still moves it there, a page block between', async ({ page: tab }) => {
	await openRetainNote(tab);
	const grip = await gripOf(tab, block(tab, '留下的段落。'));
	const g = (await grip.boundingBox())!;
	const pageBlock = (await editor(tab).locator('p.pm-page-link', { hasText: '目标页' }).boundingBox())!;
	await tab.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
	await tab.mouse.down();
	await tab.mouse.move(g.x + 10, g.y - 30, { steps: 5 });
	// Just above the page block (its top edge): above it, as before, not into it.
	await tab.mouse.move(pageBlock.x + 30, pageBlock.y + 2, { steps: 15 });
	await expect(editor(tab).locator('p.pm-page-link.is-blocks-drop')).toHaveCount(0);
	await tab.mouse.up();
	await expect(editor(tab).locator('> p').filter({ hasText: /^(目标页|留下的段落。|要移走的第一段。)$/u })).toHaveText(['留下的段落。', '目标页', '要移走的第一段。']);
	await tab.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(tab)).toHaveText('已保存');
	expect(source('move-target')).not.toContain('留下的段落');
});

/** A window of its own browser, 实时协同 on. */
async function collabWindow(browser: Browser, contexts: BrowserContext[]): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
	contexts.push(context);
	const tab = await context.newPage();
	await tab.addInitScript(() => localStorage.setItem('retainnote.live-collab', 'true'));
	return tab;
}

test('实时协同 on: blocks moved from a shared page into a page open (and shared) in another window', async ({ browser }) => {
	test.setTimeout(120_000);
	const contexts: BrowserContext[] = [];
	try {
		const here = await collabWindow(browser, contexts);
		const there = await collabWindow(browser, contexts);
		await here.goto(`/retainnote?article=${slug}`);
		await expect(here.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
		await there.goto('/retainnote?article=move-target');
		await expect(there.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });

		const grip = await gripOf(here, block(here, '要移走的第一段。'));
		await grip.click();
		await here.locator('.milkdown-block-menu [data-key="move-to"]').click();
		await here.locator('#quick-find-input').fill('目标页');
		await here.locator('.quick-find-item', { hasText: /^目标页/u }).first().click();
		await expect(here.getByText('已移到《目标页》')).toBeVisible();
		await expect(block(here, '要移走的第一段。')).toHaveCount(0);
		await expect(editor(there).locator('p', { hasText: '要移走的第一段。' })).toBeVisible({ timeout: 20_000 });
		await expect.poll(() => source('move-target'), { timeout: 20_000 }).toMatch(/要移走的第一段。\n$/u);
		await expect.poll(savedMarkdown, { timeout: 20_000 }).not.toContain('要移走的第一段。');
	} finally {
		for (const context of contexts) await context.close();
		forgetShared();
	}
});
