import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { chartWorkbook } from '../fixtures/chart-workbook.ts';

// Word and Excel files in the AI panel's file view (WordView.tsx, SheetView.tsx: @blog/office, the workbook read in a
// worker, its grid drawing only what is in view), and the card a file named in the conversation shows while the pointer
// rests on it (FilePeek.tsx). The stand-in AI's 「看表格」 and 「看文件」: tests/e2e/fake-agents/fake-acp.mjs; the files
// are tests/e2e/fixtures/office's.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const view = (page: Page) => page.locator('.ai-file-view');
const peek = (page: Page) => page.locator('.file-peek');

async function say(page: Page, words: string, answered: string): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill(words);
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText(answered);
}

const fileRef = (page: Page, text: string) => pane(page).locator('.ai-message').last().locator('code.ai-file-ref', { hasText: text });

test.beforeEach(() => {
	resetFixture();
	for (const name of ['view-office', 'view-demo.ts', 'view-edit.md', 'view-out', 'legacy.csv']) rmSync(join(process.env.RETAINNOTE_BLOG_DIR as string, name), { recursive: true, force: true });
});

test('embedded Excel charts stay anchored at zoom and switch with their sheet', async ({ page }) => {
	await say(page, '看表格', '报告在');
	const body = Buffer.from(await chartWorkbook({ kinds: ['barChart', 'lineChart', 'pieChart', 'scatterChart'] }));
	await page.route('**/file/raw?*', (route) => route.fulfill({ body, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
	await fileRef(page, 'sheets.xlsx').click();
	const charts = view(page).locator('.ai-book-chart');
	await expect(charts).toHaveCount(3);
	await expect(charts.first()).toHaveAttribute('aria-label', 'Count & day');
	await expect(view(page).locator('.ai-book-warning')).toContainText('部分图表无法预览');
	const box = () => charts.first().evaluate((element) => {
		const style = getComputedStyle(element);
		return [style.top, style.width];
	});
	expect(await box()).toEqual(['82px', '280px']);
	await view(page).getByRole('button', { name: '放大表格' }).click();
	await expect.poll(box).toEqual(['90px', '308px']);
	await view(page).getByRole('tab', { name: 'Other' }).click();
	await expect(charts).toHaveCount(0);
	await expect(view(page).locator('.ai-book-warning')).toHaveCount(0);
	await view(page).getByRole('tab', { name: 'Series A' }).click();
	await expect.poll(box).toEqual(['90px', '308px']);
});

test('a Word document: its pages, drawn apart from the page (a shadow root), fitted to the view', async ({ page }) => {
	await say(page, '看表格', '报告在');
	await fileRef(page, 'report.docx').click();
	await expect(view(page).locator('.ai-file-name')).toHaveText('report.docx');
	const pages = view(page).locator('.ai-word-host section.docx');
	await expect(pages.first()).toContainText('水分子的几何优化报告');
	// In its own shadow root: none of its styles in the page.
	expect(await view(page).locator('.ai-word-host').evaluate((host) => host.shadowRoot !== null && document.querySelectorAll('section.docx').length === 0)).toBe(true);
	// Fitted to the column (340px): the page drawn narrower than the view.
	const scroller = view(page).locator('.ai-word-scroll');
	const box = (await scroller.boundingBox())!;
	const drawn = (await pages.first().boundingBox())!;
	expect(drawn.width).toBeLessThanOrEqual(box.width);
	await expect(view(page).locator('.ai-file-unshown')).toHaveCount(0);
});

test('a workbook: its visible sheets as tabs, merges and widths kept; a long CSV as a table, only what is in view drawn, its text a tab away', async ({ page }) => {
	await say(page, '看表格', '报告在');
	await fileRef(page, 'sheets.xlsx').click();
	const tabs = view(page).locator('.ai-book-tab');
	// The hidden sheet (草稿) not among them.
	await expect(tabs).toHaveText(['能量', '频率']);
	await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
	const merged = view(page).locator('.ai-book-cell.is-merged');
	await expect(merged).toHaveText('水分子的能量');
	// Across its three columns (90 + 110 + 70 px).
	expect(Math.round((await merged.boundingBox())!.width)).toBe(270);
	await expect(view(page).locator('.ai-book-cell', { hasText: '-76.4089' })).toBeVisible();
	await expect(view(page).locator('.ai-book-head', { hasText: /^C$/u })).toBeVisible();
	const zoom = view(page).locator('.ai-book-zoom');
	await zoom.getByRole('button', { name: '放大表格' }).click();
	await expect(zoom).toContainText('110%');
	expect(Math.round((await merged.boundingBox())!.width)).toBe(297);
	await tabs.nth(1).click();
	await expect(tabs.nth(1)).toBeFocused();
	await expect(zoom).toContainText('100%');
	await expect(view(page).locator('.ai-book-cell', { hasText: '3657' })).toBeVisible();
	await tabs.nth(0).click();
	await expect(zoom).toContainText('110%');
	await view(page).locator('.ai-book-scroll').press('ControlOrMeta+0');
	await expect(zoom).toContainText('100%');
	await page.keyboard.press('Escape');
	await expect(view(page)).toHaveCount(0);

	// 50,000 rows: shown as a table at once, a few hundred cells drawn, its last row reached by scrolling.
	await fileRef(page, 'rows.csv').click();
	await expect(view(page).getByRole('tab', { name: '表格' })).toHaveAttribute('aria-selected', 'true');
	await expect(view(page).locator('.ai-book-cell', { hasText: '第1行' })).toBeVisible();
	expect(await view(page).locator('.ai-book-cell').count()).toBeLessThan(2000);
	// Far down a virtual sheet the same row remains under the pointer after a wheel zoom.
	const grid = view(page).locator('.ai-book-scroll');
	await grid.focus();
	await grid.evaluate((el) => { el.scrollTop = 100000; });
	const here = () => grid.evaluate((el) => {
		const box = el.getBoundingClientRect();
		return document.elementFromPoint(box.left + 100, box.top + 100)?.textContent;
	});
	await expect.poll(here).toMatch(/^第\d+行$/u);
	const before = await here();
	await grid.evaluate((el) => {
		const box = el.getBoundingClientRect();
		el.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true, clientX: box.left + 100, clientY: box.top + 100, deltaY: -40 }));
	});
	await expect(zoom).toContainText('110%');
	await expect.poll(here).toBe(before);
	expect(await grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(100000);
	await view(page).locator('.ai-book-scroll').evaluate((scroller) => {
		scroller.scrollTop = scroller.scrollHeight;
	});
	await expect(view(page).locator('.ai-book-cell', { hasText: /^第50000行$/u })).toBeVisible();
	await expect(view(page).locator('.ai-book-head.is-row', { hasText: /^50001$/u })).toBeVisible();
	expect(await view(page).locator('.ai-book-cell').count()).toBeLessThan(2000);
	// A CSV has no tabs of sheets; its text a tab away.
	await expect(view(page).locator('.ai-book-tabs')).toHaveCount(0);
	await view(page).getByRole('tab', { name: '源码' }).click();
	await expect(view(page).locator('.ai-file-line').first()).toContainText('名字,值');
});

test('legacy CSV previews use the selected encoding in the worker and source, leaving the file unchanged', async ({ page }) => {
	await say(page, '看表格', '报告在');
	const path = join(process.env.RETAINNOTE_BLOG_DIR!, 'legacy.csv');
	const bytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 44, 65, 10]);
	writeFileSync(path, bytes);
	await fileRef(page, 'rows.csv').evaluate((code, path) => { code.dataset.filePath = path; }, path);
	await fileRef(page, 'rows.csv').click();
	await expect(view(page).locator('.ai-book-cell', { hasText: '中文' })).toBeVisible();
	const encoding = view(page).getByLabel('预览编码');
	await expect(encoding.locator('option:checked')).toContainText('GB18030');
	await encoding.selectOption('windows-1252');
	await expect(view(page).locator('.ai-book-cell', { hasText: 'ÖÐÎÄ' })).toBeVisible();
	await view(page).getByRole('tab', { name: '源码' }).click();
	await expect(view(page).locator('.ai-file-line').first()).toContainText('ÖÐÎÄ,A');
	await encoding.selectOption('');
	await expect(view(page).locator('.ai-file-line').first()).toContainText('中文,A');
	expect(readFileSync(path)).toEqual(bytes);
});

test('a path the pointer rests on: a card of it (the lines named marked, a folder\'s files, a picture), opened from it', async ({ page }) => {
	await say(page, '看文件', '子 AI 的输出');
	// Passing over it shows nothing; resting on it, its card.
	await fileRef(page, 'view-demo.ts:12').hover();
	await expect(peek(page)).toBeVisible();
	await expect(peek(page).locator('.file-peek-name')).toHaveText('view-demo.ts');
	await expect(peek(page).locator('.file-peek-lines')).toHaveText('L12');
	await expect(peek(page).locator('.file-peek-line.is-marked')).toHaveAttribute('data-peek-line', '12');
	await expect(peek(page).locator('.file-peek-line.is-marked')).toContainText('line12 = 12');
	await expect(peek(page).locator('.file-peek-line')).toHaveCount(60);
	// In its language's colours.
	await expect(peek(page).locator('.file-peek-code [class^="tok-"]').first()).toBeVisible();
	// Into the card and out of both: it goes.
	await peek(page).hover();
	await expect(peek(page)).toBeVisible();
	await page.mouse.move(5, 5);
	await expect(peek(page)).toHaveCount(0);

	// A folder: its files.
	await fileRef(page, 'view-out/').hover();
	await expect(peek(page).locator('.file-peek-entry-name')).toHaveText(['data.csv', 'report.md']);
	await page.mouse.move(5, 5);
	await expect(peek(page)).toHaveCount(0);

	// A picture a step read.
	const capsule = pane(page).locator('.activity-capsule-label').last();
	if ((await capsule.count()) && (await capsule.getAttribute('aria-expanded')) === 'false') await capsule.click();
	const group = pane(page).locator('[data-kind="explore"] > .activity-row-toggle').last();
	if ((await group.getAttribute('aria-expanded')) === 'false') await group.click();
	await pane(page).locator('[data-kind="read"] .activity-path.is-file', { hasText: 'plot.png' }).hover();
	const picture = peek(page).locator('.file-peek-picture img');
	await expect(picture).toBeVisible();
	await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
	await page.mouse.move(5, 5);
	await expect(peek(page)).toHaveCount(0);

	// Opened from its card: the file view, at the lines named.
	await fileRef(page, 'view-demo.ts:12').hover();
	await peek(page).getByRole('button', { name: '打开 view-demo.ts' }).click();
	await expect(peek(page)).toHaveCount(0);
	await expect(view(page).locator('.ai-file-name')).toHaveText('view-demo.ts');
	await expect(view(page).locator('.ai-file-line.is-marked')).toHaveAttribute('data-line', '12');
	await page.keyboard.press('Escape');

	// Clicked, then the file view closed over a pointer at rest on it: no card till the pointer moves (it would cover
	// the next line, as the pointer goes on to it).
	await fileRef(page, 'view-demo.ts:12').click();
	await expect(view(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(view(page)).toHaveCount(0);
	await page.waitForTimeout(800);
	await expect(peek(page)).toHaveCount(0);
});

test('a file not there, or one that keeps keys: the card says so (what may be read is the file view\'s)', async ({ page }) => {
	await say(page, '看文件', '子 AI 的输出');
	await fileRef(page, 'view-demo.ts:12').evaluate((code) => {
		code.dataset.filePath = 'nothing-here.md';
	});
	await fileRef(page, 'view-demo.ts:12').hover();
	await expect(peek(page).locator('.file-peek-note.is-failed')).toContainText('没有这个文件');
	await page.mouse.move(5, 5);
	await expect(peek(page)).toHaveCount(0);
	await fileRef(page, 'view-out/').evaluate((code) => {
		code.dataset.filePath = '.env';
	});
	await fileRef(page, 'view-out/').hover();
	await expect(peek(page).locator('.file-peek-note.is-failed')).toContainText('密钥');
});
