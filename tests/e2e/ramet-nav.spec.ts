import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, openSettings, removeArticle, resetFixture, savedMarkdown, saveStatus, slug, writeArticle, writeFixtureFile } from './retainnote.ts';

// Four of Ramet's ways of getting about, in the RetainNote: a click below the last block writes on (block-keys.ts
// writeAtEnd, as Ramet's blank-click.ts), 最近打开 first in ⌘K, `@` and `[[` (state/recent-pages.ts), the left column
// dragged wider, slid out from the edge when folded, ⌘\ (shell/sidebar-edge.ts), and a page renamed in the tree
// with a double-click (pages/tree/PageTree.tsx, wiring/pages.ts retitle).

const PAGES = ['nav-alpha', 'nav-beta', 'nav-gamma', 'nav-links', 'nav-db'];
const page = (folder: string, title: string, body = '正文。') => writeArticle(folder, `---\ntitle: ${title}\ndescription: ''\npubDate: 2026-10-01\ndraft: true\n---\n\n${body}\n`);
const source = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');

test.beforeEach(async ({ page: browser }) => {
	resetFixture();
	await browser.route(/^https:\/\/example\.com\//u, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>别的网站</p>' }));
});
test.afterEach(() => {
	for (const folder of PAGES) removeArticle(folder);
});

async function save(p: Page): Promise<string> {
	await p.waitForTimeout(300);
	await p.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(p)).toHaveText('已保存');
	return savedMarkdown();
}

/** A click in the blank below the article's last block. */
async function clickBelowEnd(p: Page): Promise<void> {
	const last = editor(p).locator('> *').last();
	await last.scrollIntoViewIfNeeded();
	const box = (await last.boundingBox())!;
	await p.mouse.click(box.x + box.width / 2, box.y + box.height + 60);
}

const ENDINGS: Array<{ name: string; markdown: string; shown: string; setup?: () => void }> = [
	{ name: 'a picture', markdown: '![图](./img/plot.png)', shown: 'img', setup: () => writeFixtureFile('img/plot.png', readFileSync(new URL('./fixtures/plot.png', import.meta.url))) },
	{ name: 'a code block', markdown: '```js\nconst a = 1;\n```', shown: '.milkdown-code-block, pre' },
	{ name: 'a formula', markdown: '$$\nE = mc^2\n$$', shown: '.pm-display-math' },
	{ name: 'an embedded page', markdown: '```embed\nhttps://example.com/board\n```', shown: '.embed-block' },
	{
		name: 'a database',
		markdown: '```database\n{"source":"nav-db"}\n```',
		shown: '.database-block',
		setup: () => writeArticle('nav-db', `---\ntitle: 表\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: ${slug}\n---\n\n\`\`\`database\n{"columns":[{"name":"备注","type":"text"}],"view":"table"}\n\`\`\`\n`),
	},
];

for (const ending of ENDINGS) {
	test(`ending in ${ending.name}: a click below it writes on a new line after it; nothing typed, the file is as it was`, async ({ page: p }) => {
		ending.setup?.();
		appendToFixture(`\n${ending.markdown}\n`);
		await openRetainNote(p, { settled: false });
		await expect(editor(p).locator(ending.shown).last()).toBeVisible();
		await p.keyboard.press('ControlOrMeta+s');
		await p.waitForTimeout(300);
		const before = savedMarkdown();

		// Nothing typed: nothing written.
		await clickBelowEnd(p);
		await expect(editor(p).locator('> p').last()).toHaveText('');
		const blocks = await editor(p).locator('> *').count();
		// Again, on the empty line now last: that line, not another.
		await clickBelowEnd(p);
		await expect(editor(p).locator('> *')).toHaveCount(blocks);
		await p.keyboard.press('ControlOrMeta+s');
		await p.waitForTimeout(300);
		expect(savedMarkdown()).toBe(before);

		await p.keyboard.type('接着写');
		await expect(editor(p).locator('> p').last()).toHaveText('接着写');
		expect(await save(p)).toBe(`${before.replace(/\n+$/u, '')}\n\n接着写\n`);
	});
}

test('最近打开: ⌘K, [[ and @ with nothing typed list the pages opened last first (not the one open, not one deleted)', async ({ page: p }) => {
	page('nav-alpha', '甲页');
	page('nav-beta', '乙页');
	page('nav-gamma', '丙页');
	writeFixtureFile('assets/data.csv', 'a,b\n');
	// Opened before on this machine: one since deleted.
	await p.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('retainnote.recentPages', JSON.stringify(['deleted-long-ago']));
			sessionStorage.setItem('seeded', '1');
		}
	});
	await openRetainNote(p);
	const tree = p.locator('#article-list');
	for (const title of ['丙页', '甲页', 'RetainNote 测试夹具']) {
		await tree.getByText(title, { exact: true }).click();
		await expect(p.locator('#article-title-input')).toHaveValue(title);
	}

	const finder = p.locator('#quick-find-dialog');
	const titles = finder.locator('.quick-find-title');
	await p.keyboard.press('ControlOrMeta+k');
	// ⌘K lists them by the day they were opened (Notion's search); `[[` and `@`, below, under 最近打开.
	await expect(finder.locator('.quick-find-group').first()).toHaveText('今天');
	await expect(titles.nth(0)).toHaveText('甲页');
	await expect(titles.nth(1)).toHaveText('丙页');
	await expect(finder.locator('.quick-find-group').nth(1)).toHaveText('页面');
	await expect(finder.locator('.quick-find-item', { hasText: 'RetainNote 测试夹具' })).toHaveCount(1);
	await expect(finder).not.toContainText('deleted-long-ago');
	// Typed, the pages as found; no 最近打开.
	await p.locator('#quick-find-input').fill('乙');
	await expect(titles.first()).toHaveText('乙页');
	await expect(finder.locator('.quick-find-group')).toHaveCount(0);
	await p.keyboard.press('Escape');

	await editor(p).locator('p', { hasText: '结尾段落' }).click();
	await p.keyboard.press('End');
	await p.keyboard.type(' [[');
	await expect(finder.locator('.quick-find-group').first()).toHaveText('最近打开');
	await expect(titles.nth(0)).toHaveText('甲页');
	await p.keyboard.press('Enter');
	await expect(editor(p).locator('a', { hasText: '甲页' })).toBeVisible();

	await p.keyboard.type(' @');
	await expect(finder.locator('.quick-find-group')).toHaveText(['最近打开', '这篇的文件', '页面']);
	await expect(titles.nth(0)).toHaveText('甲页');
	await expect(titles.nth(2)).toHaveText('data.csv');
	await p.keyboard.press('Escape');
});

test('workspace shell: two wide sidebars leave the editor usable and recover their widths', async ({ page: p }) => {
	await p.setViewportSize({ width: 1600, height: 900 });
	await p.addInitScript(() => {
		localStorage.setItem('retainnote.sidebar-width', '480');
		localStorage.setItem('retainnote.side-panel', JSON.stringify({ width: 720, open: true, tab: 'ai', v: 2 }));
	});
	// The narrow column pushes the lazily rendered chemistry previews below the viewport.
	await p.goto(`/retainnote?article=${slug}`);
	await expect(editor(p)).toBeVisible();
	await expect(saveStatus(p)).toHaveText('已载入');
	const panel = p.locator('#side-panel');
	const workspace = p.locator('.workspace-main');
	await expect(panel).toHaveJSProperty('offsetWidth', 720);
	for (const width of [1150, 1101]) {
		await p.setViewportSize({ width, height: 900 });
		await expect(workspace).toHaveJSProperty('offsetWidth', 360);
		await expect(panel).toHaveJSProperty('offsetWidth', width - 480 - 360);
		await expect.poll(() => panel.evaluate((node) => node.getBoundingClientRect().right)).toBe(width);
		await expect.poll(() => p.locator('#side-ai').evaluate((node) => node.getBoundingClientRect().width - node.parentElement!.clientWidth)).toBe(0);
	}
	await p.setViewportSize({ width: 1100, height: 900 });
	await expect(panel).toHaveCSS('position', 'fixed');
	await p.setViewportSize({ width: 1600, height: 900 });
	await expect(panel).toHaveJSProperty('offsetWidth', 720);
	await expect(p.locator('.article-sidebar')).toHaveJSProperty('offsetWidth', 480);
});

test('workspace shell: the hidden sidebar releases focus and skips Tab until shown or peeked', async ({ page: p }) => {
	await openRetainNote(p);
	const sidebar = p.locator('.article-sidebar');
	await p.mouse.move(600, 400);
	await p.locator('#workspace-menu').focus();
	await p.keyboard.press('ControlOrMeta+Backslash');
	await expect(p.locator('#toggle-sidebar')).toBeFocused();
	await expect(sidebar).toHaveJSProperty('inert', true);
	await p.locator('#toggle-side-panel').focus();
	await p.keyboard.press('Tab');
	await expect(p.locator('.article-sidebar :focus')).toHaveCount(0);
	await p.mouse.move(600, 420);
	await p.mouse.move(4, 420, { steps: 3 });
	await expect(sidebar).toHaveJSProperty('inert', false);
	await p.mouse.move(600, 420);
	await expect(sidebar).toHaveJSProperty('inert', true);
	await p.locator('#toggle-sidebar').click();
	await expect(sidebar).toHaveJSProperty('inert', false);
});

test('workspace shell: the search key and accessible hint use Windows modifiers', async ({ page: p }) => {
	await p.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }));
	await openRetainNote(p);
	const search = p.locator('#open-search');
	await expect(search.locator('kbd')).toHaveText('Ctrl+K');
	await expect(search).toHaveAccessibleName('搜索或提问 Ctrl+K');
	await expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K');
});

test('the left column: dragged wider and kept, double-click back; ⌘\\ folds it; folded, the left edge slides it out', async ({ page: p }) => {
	page('nav-alpha', '甲页');
	await p.setViewportSize({ width: 1400, height: 900 });
	await openRetainNote(p);
	const sidebar = p.locator('.article-sidebar');
	const shell = p.locator('.retainnote-shell');
	const width = async () => Math.round((await sidebar.boundingBox())!.width);
	const initialWidth = await shell.evaluate((node) => parseFloat(getComputedStyle(node).getPropertyValue('--retainnote-sidebar-width')));
	expect(await width()).toBe(initialWidth);

	const resizer = p.locator('.sidebar-resizer');
	const drag = async (by: number) => {
		const box = (await resizer.boundingBox())!;
		await p.mouse.move(box.x + box.width / 2, box.y + 300);
		await p.mouse.down();
		await p.mouse.move(box.x + box.width / 2 + by / 2, box.y + 300, { steps: 4 });
		await p.mouse.move(box.x + box.width / 2 + by, box.y + 300, { steps: 4 });
		await p.mouse.up();
	};
	await drag(110);
	await expect.poll(width).toBe(initialWidth + 110);
	await p.reload();
	await expect(editor(p)).toBeVisible();
	expect(await width()).toBe(initialWidth + 110);
	// No wider than 480, no narrower than 180.
	await drag(600);
	await expect.poll(width).toBe(480);
	await drag(-600);
	await expect.poll(width).toBe(180);
	await resizer.dblclick();
	await expect.poll(width).toBe(initialWidth);
	expect(await p.evaluate(() => localStorage.getItem('retainnote.sidebar-width'))).toBeNull();
	await drag(50);
	await expect.poll(width).toBe(initialWidth + 50);

	// ⌘\ folds it, from the editor too.
	await editor(p).locator('p', { hasText: '结尾段落' }).click();
	await p.keyboard.press('ControlOrMeta+Backslash');
	await expect(shell).toHaveClass(/sidebar-collapsed/u);
	await expect(p.locator('#toggle-sidebar')).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(width).toBeLessThanOrEqual(1);

	// The pointer at the left edge: slid out over the page, as wide as it was left; a page opened from it.
	await p.mouse.move(600, 400);
	await p.mouse.move(4, 400, { steps: 3 });
	await expect(shell).toHaveClass(/sidebar-peek/u);
	await expect.poll(width).toBe(initialWidth + 50);
	await expect(sidebar).toHaveCSS('opacity', '1');
	await p.mouse.move(120, 400, { steps: 3 });
	await sidebar.getByText('甲页', { exact: true }).click();
	await expect(p.locator('#article-title-input')).toHaveValue('甲页');
	await expect(shell).toHaveClass(/sidebar-peek/u);
	// Away from it: gone again; the page laid out as folded all the while.
	await p.mouse.move(700, 400, { steps: 3 });
	await expect(shell).not.toHaveClass(/sidebar-peek/u);
	await expect(shell).toHaveClass(/sidebar-collapsed/u);

	// ⌘\ again: back, as wide as it was.
	await p.keyboard.press('ControlOrMeta+Backslash');
	await expect(shell).not.toHaveClass(/sidebar-collapsed/u);
	await expect.poll(width).toBe(initialWidth + 50);
	// Folded with ⌘\ while the pointer is at the edge: not slid out till it has left the edge and come back.
	await p.mouse.move(4, 400, { steps: 2 });
	await p.keyboard.press('ControlOrMeta+Backslash');
	await expect(shell).toHaveClass(/sidebar-collapsed/u);
	await p.mouse.move(6, 420, { steps: 2 });
	await p.waitForTimeout(200);
	await expect(shell).not.toHaveClass(/sidebar-peek/u);
	await p.mouse.move(600, 420, { steps: 2 });
	await p.mouse.move(4, 420, { steps: 2 });
	// Straight on into it, quicker than it slides in: it stays.
	await p.mouse.move(150, 500, { steps: 2 });
	await p.waitForTimeout(400);
	await expect(shell).toHaveClass(/sidebar-peek/u);
	// The bar's button unfolds it.
	await p.locator('#toggle-sidebar').click();
	await expect(shell).not.toHaveClass(/sidebar-collapsed|sidebar-peek/u);

	// Listed in 设置 › 通用 › 快捷键.
	const general = await openSettings(p, 'general');
	await general.locator('[data-fold-trigger="general-keys"]').click();
	const mac = await p.evaluate(() => /Mac/u.test(navigator.platform));
	await expect(p.locator('#shortcut-settings [data-shortcut-row]', { hasText: '收起、展开左边栏' }).locator('kbd')).toHaveText([mac ? '⌘\\' : 'Ctrl+\\']);
});

test('folded, the pointer on the bar’s button slides the left column out at once; clicked, it stays there', async ({ page: p }) => {
	await p.setViewportSize({ width: 1400, height: 900 });
	await openRetainNote(p);
	const shell = p.locator('.retainnote-shell');
	const sidebar = p.locator('.article-sidebar');
	const button = p.locator('#toggle-sidebar');
	const width = (await sidebar.boundingBox())!.width;
	await button.click();
	await expect(shell).toHaveClass(/sidebar-collapsed/u);
	// Just folded with it: not out again under the pointer still there.
	const at = (await button.boundingBox())!;
	await p.mouse.move(at.x + 6, at.y + 12);
	await p.waitForTimeout(350);
	await expect(shell).not.toHaveClass(/sidebar-peek/u);
	// Off the button and back, not past the column's width: still not. Past it and back: out at once, and still out on
	// the way down to it.
	await p.mouse.move(at.x + 6, at.y + 60);
	await button.hover();
	await p.waitForTimeout(100);
	await expect(shell).not.toHaveClass(/sidebar-peek/u);
	await p.mouse.move(700, 400);
	await expect.poll(async () => Math.round((await sidebar.boundingBox())!.width)).toBeLessThanOrEqual(1);
	await button.hover();
	await expect(shell).toHaveClass(/sidebar-peek/u);
	await p.mouse.move(60, 60, { steps: 3 });
	await p.mouse.move(60, 300, { steps: 5 });
	await p.waitForTimeout(300);
	await expect(shell).toHaveClass(/sidebar-peek/u);
	expect((await sidebar.boundingBox())!.width).toBe(width);
	await p.mouse.move(700, 400, { steps: 3 });
	await expect(shell).not.toHaveClass(/sidebar-peek/u);
	// Clicked while it is out: there for good, its whole width at once.
	await button.hover();
	await expect(shell).toHaveClass(/sidebar-peek/u);
	await button.click();
	expect(await shell.evaluate((node) => [node.classList.contains('sidebar-collapsed'), node.classList.contains('sidebar-peek'), node.querySelector<HTMLElement>('.article-sidebar')!.offsetWidth])).toEqual([false, false, width]);
});

test('a page renamed in the tree with a double-click, as its title typed: links follow, its folder kept; Esc gives up', async ({ page: p }) => {
	page('nav-alpha', '旧标题');
	page('nav-beta', '另一页');
	page('nav-links', '链接页', '见[旧标题](/blog/nav-alpha/)和[另一页](/blog/nav-beta/)。');
	const opened: string[] = [];
	p.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (request.method() === 'GET' && path === '/api/retainnote/articles/nav-alpha') opened.push(path);
	});
	await openRetainNote(p);
	const tree = p.locator('#article-list');
	const field = tree.locator('input.page-rename');

	// A double-click: opened once (by its first click), its title in a field, selected.
	await tree.getByText('旧标题', { exact: true }).dblclick();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('旧标题');
	await expect(p.locator('#article-title-input')).toHaveValue('旧标题');
	await p.keyboard.type('新标题');
	await p.keyboard.press('Enter');
	await expect(field).toHaveCount(0);
	await expect(tree.getByText('新标题', { exact: true })).toBeVisible();
	// The page open: its header has it, saved as typed there.
	await expect(p.locator('#article-title-input')).toHaveValue('新标题');
	await expect.poll(() => source('nav-alpha')).toMatch(/\ntitle: ["']?新标题["']?\n/u);
	expect(opened).toHaveLength(1);
	// Its folder (its address) kept; the links whose words were its title follow it.
	await expect.poll(() => source('nav-links'), { timeout: 10_000 }).toContain('见[新标题](/blog/nav-alpha/)和[另一页](/blog/nav-beta/)。');

	// Esc: given up, nothing changed.
	await tree.getByText('新标题', { exact: true }).dblclick();
	await p.keyboard.type('不要了');
	await p.keyboard.press('Escape');
	await expect(field).toHaveCount(0);
	await expect(tree.getByText('新标题', { exact: true })).toBeVisible();
	await expect(tree.locator('.page-row').first()).toBeVisible();

	// Another page (not open), from its menu: written into its file the same way; leaving the field keeps it.
	await tree.getByText('另一页', { exact: true }).click({ button: 'right' });
	await p.getByRole('menuitem', { name: '重命名' }).click();
	await expect(field).toBeFocused();
	await p.keyboard.type('第二页');
	await editor(p).locator('p').first().click();
	await expect(field).toHaveCount(0);
	await expect(tree.getByText('第二页', { exact: true })).toBeVisible();
	await expect.poll(() => source('nav-beta')).toMatch(/\ntitle: ["']?第二页["']?\n/u);
	await expect(p.locator('#article-title-input')).toHaveValue('新标题');
	await expect.poll(() => source('nav-links'), { timeout: 10_000 }).toContain('和[第二页](/blog/nav-beta/)。');

	// F2 on a row from the keys; a single click still opens, a drag still moves.
	await tree.getByText('第二页', { exact: true }).click();
	await expect(p.locator('#article-title-input')).toHaveValue('第二页');
	await tree.locator('.page-item[data-slug="nav-beta"] > .page-row').focus();
	await p.keyboard.press('F2');
	await expect(field).toBeFocused();
	await p.keyboard.press('Escape');
	await tree.getByText('第二页', { exact: true }).dragTo(tree.getByText('新标题', { exact: true }));
	await expect.poll(() => source('nav-beta')).toMatch(/\nparent: ["']?nav-alpha["']?\n/u);
});
