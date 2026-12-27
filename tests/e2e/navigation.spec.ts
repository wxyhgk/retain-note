import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { blogHasArticle, fixtureHas, openRetainNote, removeArticle, resetFixture, savedMarkdown, slug, workspaceMenu, writeArticle, writeFixtureFile } from './retainnote.ts';

// Getting about as in Notion: ⌘K finds titles and text, ⋯ on a row, the trash.

const TITLE = 'RetainNote 测试夹具';
const COPY = `${slug}-copy`;
const PLOT = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
const row = (page: Page, title: string) => page.locator('.page-item', { has: page.locator('.page-row', { hasText: title }) });

test.beforeEach(() => {
	removeArticle(COPY);
	resetFixture();
});
test.afterAll(() => {
	removeArticle(COPY);
	resetFixture();
});

test('⌘K finds an article by its text, and opening it shows where', async ({ page }) => {
	await openRetainNote(page);
	await page.keyboard.press('ControlOrMeta+k');
	const dialog = page.locator('#quick-find-dialog');
	await expect(dialog).toBeVisible();
	await page.locator('#quick-find-input').fill('结尾段');
	const result = dialog.locator('.quick-find-item').first();
	await expect(result.locator('.quick-find-title')).toHaveText(TITLE);
	await expect(result.locator('.quick-find-snippet mark')).toHaveText('结尾段');
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	// Marked where it is: the mark lies over the paragraph that holds it, which is in view.
	const mark = await page.locator('.editor-scroll .search-flash').boundingBox();
	const paragraph = page.locator('.ProseMirror p', { hasText: '结尾段落' });
	await expect(paragraph).toBeInViewport();
	const box = (await paragraph.boundingBox())!;
	expect(mark && Math.abs(mark.y - box.y) < 8 && Math.abs(mark.height - box.height) < 10).toBe(true);

	await page.locator('#open-search').click();
	await page.locator('#quick-find-input').fill('没有这样的字');
	await expect(dialog.locator('.quick-find-empty')).toHaveText('没有找到');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test('⌘K finds a page by its pinyin, whole, by initials or cut short, a word allowed in the page above; the text by every word', async ({ page }) => {
	writeArticle('pinyin-parent', '---\ntitle: 课题\npubDate: 2026-10-01\ndraft: true\n---\n\n上面的页面。\n');
	writeArticle('pinyin-weekly', '---\ntitle: 周报\nparent: pinyin-parent\npubDate: 2026-10-01\ndraft: true\n---\n\n这周算了过渡态，\n\n虚频只有一个的才是过渡态。\n');
	writeArticle('pinyin-hf', '---\ntitle: HF 推导\npubDate: 2026-10-01\ndraft: true\n---\n\n自洽场。\n');
	try {
		await openRetainNote(page);
		await page.keyboard.press('ControlOrMeta+k');
		const dialog = page.locator('#quick-find-dialog');
		const first = dialog.locator('.quick-find-item').first();
		for (const typed of ['zhoubao', 'zb', 'zhoub', 'ke zb']) {
			await page.locator('#quick-find-input').fill(typed);
			// The path is part of the title line, so duplicate names can be distinguished.
			await expect(first.locator('.quick-find-title')).toHaveText('周报课题');
			await expect(first.locator('.quick-find-where')).toHaveText('课题');
		}
		// Where the pinyin matched, marked.
		await page.locator('#quick-find-input').fill('zb');
		await expect(first.locator('.quick-find-title mark')).toHaveText('周报');
		await page.locator('#quick-find-input').fill('hf tui');
		await expect(first.locator('.quick-find-title')).toHaveText('HF 推导');
		await expect(first.locator('.quick-find-title mark')).toHaveText(['HF', '推']);

		// The text: every word, the line where they are together, both marked.
		await page.locator('#quick-find-input').fill('虚频 过渡态');
		const found = dialog.locator('.quick-find-item', { hasText: '周报' });
		await expect(found.locator('.quick-find-snippet')).toHaveText('虚频只有一个的才是过渡态。');
		await expect(found.locator('.quick-find-snippet mark')).toHaveText(['虚频', '过渡态']);
		await page.keyboard.press('Escape');
	} finally {
		for (const folder of ['pinyin-parent', 'pinyin-weekly', 'pinyin-hf']) removeArticle(folder);
	}
});

test('a row’s ⋯ opens what can be done to it', async ({ page }) => {
	await openRetainNote(page);
	const item = row(page, TITLE);
	await item.hover();
	await item.locator('.page-more').click();
	await expect(page.getByRole('menuitem')).toHaveText(['加入常用', '复制链接', '复制一份', '重命名F2', '移到…', '移到回收站⌫', '在下面新建', '在新标签页打开', '在旁边打开']);
	await expect(page.locator('.context-menu')).toContainText(/上次编辑：/u);
	await page.getByRole('menuitem', { name: '在下面新建' }).press('ArrowRight');
	await expect(page.locator('.context-menu, [data-slot="dropdown-menu-sub-content"]').last().getByRole('menuitem')).toHaveText(['在下面新建页面', '在侧栏新建子页面Insert', '在下面新建数据库']);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menuitem')).toHaveCount(0);
});

/** The page's ⋯ opened, and one of its lines taken. */
async function fromPageMenu(page: Page, name: string): Promise<void> {
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name, exact: true }).click();
}

test('the page’s ⋯ in Notion’s order: the page itself first, then how it looks, the AI, in and out, the blog, its versions, when it was edited at the foot', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	const lines = await page.locator('.context-menu [role^="menuitem"]').allTextContents();
	expect(lines.slice(0, 10)).toEqual(['加入常用', '复制链接', '复制页面内容', '复制一份', '移到…', '移到回收站', '全宽', '标题编号', '中英文之间加空格', '问这篇']);
	// Nothing it had before is gone.
	for (const line of ['导入到这页下面', '导出', '存为模板…', '发布到博客…', '复制博客链接']) expect(lines).toContain(line);
	expect(lines.some((line) => /^在 ?(Finder|文件管理器) ?中显示$/u.test(line))).toBe(true);
	expect(lines.at(-1)).toBe('历史版本…');
	await expect(page.locator('.context-menu')).toContainText(/上次编辑：(刚刚|.+前|昨天|前天)$/u);
	await page.getByRole('menuitem', { name: '导入到这页下面' }).click();
	for (const name of ['导入 Markdown 文件…', '导入 Markdown 文件夹…', '从 Notion 导入…', '剪藏网页…']) await expect(page.getByRole('menuitem', { name })).toBeVisible();
	await page.getByRole('menuitem', { name: '导出', exact: true }).click();
	for (const name of ['导出 Markdown', '发送到 Notion']) await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
});

test('⋯ › 复制页面内容 saves what was just typed, then copies the page’s Markdown; refused, or not saved, it says so', async ({ page }) => {
	await page.addInitScript(() => {
		const holder = window as unknown as { taken: string[]; refuse: boolean };
		holder.taken = [];
		holder.refuse = false;
		Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => {
			if (holder.refuse) throw new DOMException('refused', 'NotAllowedError');
			holder.taken.push(text);
		} } });
		// The other way to the clipboard (an event), refused with it.
		const command = document.execCommand.bind(document);
		document.execCommand = (name, ...rest) => (name === 'copy' && holder.refuse ? false : command(name, ...rest));
	});
	await openRetainNote(page);
	const taken = () => page.evaluate(() => (window as unknown as { taken: string[] }).taken);
	const last = page.locator('#crepe-editor .milkdown .ProseMirror p', { hasText: '结尾段落' });
	await last.click();
	await page.keyboard.press('End');
	await page.keyboard.type('刚打的字');
	await fromPageMenu(page, '复制页面内容');
	await expect(page.getByText('已复制页面内容', { exact: true })).toBeVisible();
	const [text] = await taken();
	expect(text).toContain('刚打的字');
	// The body as it is in the file, without the properties before it.
	expect(savedMarkdown()).toContain('刚打的字');
	expect(savedMarkdown().endsWith(text!)).toBe(true);
	expect(text).not.toMatch(/^---\n/u);
	expect(text).not.toContain('pubDate');

	await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = true));
	await fromPageMenu(page, '复制页面内容');
	await expect(page.getByText('浏览器不允许写入剪贴板', { exact: true })).toBeVisible();
	await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = false));

	// Not saved: not copied, so that what is pasted is never older than what is seen.
	await page.route(`**/api/retainnote/articles/${slug}`, (route) => (route.request().method() === 'GET' ? route.continue() : route.fulfill({ status: 500, json: { error: '磁盘满了' } })));
	await last.click();
	await page.keyboard.type('又一句');
	await fromPageMenu(page, '复制页面内容');
	await expect(page.getByText('这页还没能保存，没有复制', { exact: true })).toBeVisible();
	expect(await taken()).toHaveLength(1);
});

test('⋯ › 移到… asks where as the tree does, and moves the page there', async ({ page }) => {
	writeArticle('nav-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	try {
		await openRetainNote(page);
		await fromPageMenu(page, '移到…');
		// Given up: where it was.
		await expect(page.locator('#quick-find-input')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.locator('#quick-find-dialog')).toBeHidden();
		expect(savedMarkdown()).not.toMatch(/^parent:/mu);
		await fromPageMenu(page, '移到…');
		await page.locator('#quick-find-input').fill('另一页');
		await expect(page.locator('#quick-find-dialog .quick-find-item').first()).toContainText('另一页');
		await page.keyboard.press('Enter');
		await expect.poll(savedMarkdown).toMatch(/^parent: "?nav-other"?$/mu);
		await expect(page.locator(`#article-list .page-item[data-slug="${slug}"]`)).toHaveCSS('--depth', '1');
		await expect(page.locator('.page-breadcrumb .page-path-link')).toContainText('另一页');
	} finally {
		removeArticle('nav-other');
	}
});

test('the trash lists deleted files and articles, puts them back, or deletes them for good', async ({ page }, info) => {
	rmSync(join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-trash'), { recursive: true, force: true });
	writeFixtureFile('img/plot.png', PLOT);
	await openRetainNote(page);
	page.on('dialog', (dialog) => void dialog.accept(dialog.defaultValue()));

	await page.locator('.file-row', { hasText: 'plot.png' }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	await expect.poll(() => fixtureHas('img/plot.png')).toBe(false);
	await row(page, TITLE).locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '复制一份' }).click();
	await expect(page).toHaveURL(new RegExp(`article=${COPY}`, 'u'));
	await row(page, `${TITLE}（副本）`).locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '移到回收站' }).click();
	await page.locator('#delete-page-all').click();
	await expect.poll(() => blogHasArticle(COPY)).toBe(false);

	await workspaceMenu(page, 'open-trash');
	const items = page.locator('#trash-list .trash-item');
	await expect(items.locator('.trash-name')).toHaveText([`${TITLE}（副本）`, 'img/plot.png']);
	await items.filter({ hasText: 'img/plot.png' }).getByRole('button', { name: '恢复' }).click();
	await expect(page.locator('#trash-status')).toHaveText(`已恢复 ${slug}/img/plot.png`);
	expect(fixtureHas('img/plot.png')).toBe(true);
	// Found by its name; nothing of that name says so.
	const search = page.locator('#trash-search');
	await expect(search).toBeFocused();
	await search.fill('没有这样的字');
	await expect(page.locator('#trash-list .trash-empty')).toContainText('没有找到');
	await search.fill('副本');
	await expect(items).toHaveCount(1);
	// Asked in a box over the list: the keys on 取消, Esc closes the box alone.
	const forGood = items.getByRole('button', { name: '彻底删除' });
	await forGood.click();
	const box = page.locator('#trash-purge');
	await expect(box).toContainText('删除后不能再恢复');
	await expect(box.getByRole('button', { name: '取消' })).toBeFocused();
	await page.screenshot({ path: info.outputPath('trash.png') });
	await page.keyboard.press('Escape');
	await expect(box).toHaveCount(0);
	await expect(items).toHaveCount(1);
	expect(readdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-trash', 'articles'))).toHaveLength(1);
	await forGood.click();
	await box.getByRole('button', { name: '彻底删除' }).click();
	await expect(page.locator('#trash-status')).toContainText('已彻底删除');
	await search.fill('');
	await expect(page.locator('#trash-list .trash-empty')).toBeVisible();
	expect(blogHasArticle(COPY)).toBe(false);
});

test('‹ and › in the bar go back to the page open before, and forward again', async ({ page }) => {
	writeArticle('nav-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
	try {
		await openRetainNote(page);
		const title = page.locator('#breadcrumb-title');
		await expect(page.locator('#go-back')).toBeDisabled();
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(title).toHaveText('另一页');
		await page.locator('#go-back').click();
		await expect(title).toHaveText('RetainNote 测试夹具');
		await expect(page.locator('#go-back')).toBeDisabled();
		await page.locator('#go-forward').click();
		await expect(title).toHaveText('另一页');
		await expect(page.locator('#go-forward')).toBeDisabled();
	} finally {
		removeArticle('nav-other');
	}
});

test('an article gone back to is where it was read, not at its top (kept after a reload too); ⌘[ and ⌘] go back and forward', async ({ page }) => {
	const paragraphs = Array.from({ length: 80 }, (_, index) => `第 ${index + 1} 段。`).join('\n\n');
	writeArticle('nav-long', `---\ntitle: 长文\npubDate: 2026-10-01\ndraft: true\n---\n\n${paragraphs}\n`);
	writeArticle('nav-other', '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n');
	try {
		await openRetainNote(page);
		const title = page.locator('#breadcrumb-title');
		const scroller = page.locator('.editor-scroll');
		const fifty = page.locator('.ProseMirror p', { hasText: /^第 50 段。$/u });
		/** How far the 50th paragraph is from the top of the editor. */
		const fromTop = async () => (await fifty.boundingBox())!.y - (await scroller.boundingBox())!.y;
		await page.locator('#article-list .page-row', { hasText: '长文' }).click();
		await expect(title).toHaveText('长文');
		await fifty.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		const left = await fromTop();
		// Kept a moment after the scrolling stops.
		await page.waitForTimeout(600);

		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(title).toHaveText('另一页');
		await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeLessThan(8);
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
		await page.keyboard.press('ControlOrMeta+]');
		await expect(title).toHaveText('另一页');
		// From inside a table too (the table's keys took them, as other ways to go from cell to cell).
		await page.locator('.ProseMirror td', { hasText: '二' }).click();
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
		await page.keyboard.press('ControlOrMeta+]');
		await expect(title).toHaveText('另一页');
		// Gone through quickly (back and on again before it is shown where it was): still kept where it was read, not
		// taken as read at its top (the keys that went are not the author moving in it).
		await page.locator('.ProseMirror p', { hasText: '另一页的正文' }).click();
		for (let time = 0; time < 3; time += 1) {
			await page.keyboard.press('ControlOrMeta+[');
			await page.keyboard.press('ControlOrMeta+]');
		}
		await expect(title).toHaveText('另一页');
		await page.waitForTimeout(600);
		await page.keyboard.press('ControlOrMeta+[');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);

		await page.goto('/retainnote?article=nav-long');
		await expect(title).toHaveText('长文');
		await expect.poll(async () => Math.abs((await fromTop()) - left)).toBeLessThan(4);
	} finally {
		removeArticle('nav-long');
		removeArticle('nav-other');
	}
});
