import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { editor, openRetainNote, removeArticle, resetFixture } from './retainnote.ts';

// 从模板新建 (shell/dialogs/TemplatePicker.tsx): opened from the left column, ⌘K and /模板; the author's templates and
// the RetainNote's own in two groups, the one chosen drawn beside them, found by name; a page made from one, one put in
// a page, one of the RetainNote's own copied into templates/ to be changed.

const blog = () => process.env.RETAINNOTE_BLOG_DIR!;
const templates = () => join(blog(), '.retainnote-templates');
const picker = (page: Page) => page.locator('#template-picker');
const row = (page: Page, id: string) => picker(page).locator(`[data-template="${id}"]`);
const title = (page: Page) => page.locator('#breadcrumb-title');
const two = (number: number) => String(number).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const weekday = `星期${'日一二三四五六'[now.getDay()]}`;
let before: string[] = [];
const made = () => readdirSync(blog()).filter((folder) => !folder.startsWith('.') && !before.includes(folder));
const source = (folder: string) => readFileSync(join(blog(), folder, 'index.md'), 'utf8');

test.beforeEach(() => {
	resetFixture();
	rmSync(templates(), { recursive: true, force: true });
	mkdirSync(templates(), { recursive: true });
	writeFileSync(join(templates(), 'journal.md'), "---\nname: 日志\ndescription: 今天做了什么\ntitle: '{{date}} 日志'\n---\n\n## 今天做了什么\n\n- 写于 {{date}}\n");
	writeFileSync(join(templates(), 'calculation.md'), '---\nname: 计算记录\n---\n\n放进来的一段，在《{{title}}》里。\n');
	before = readdirSync(blog());
});
test.afterEach(() => {
	for (const folder of made()) removeArticle(folder);
	rmSync(templates(), { recursive: true, force: true });
});

test('the left column’s button: both groups, a preview filled in, found by name, ↵ makes the page with its title and tags', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#new-from-template').click();
	await expect(picker(page)).toBeVisible();
	await expect(picker(page).getByRole('heading', { name: '从模板新建' })).toBeVisible();
	await expect(picker(page).locator('.template-picker-group')).toHaveText(['我的模板', '内置模板']);
	// The author's by name, then the RetainNote's six in their order.
	await expect(picker(page).locator('[data-template]')).toHaveCount(8);
	await expect(picker(page).locator('.template-picker-name')).toHaveText(['计算记录', '日志', '实验/计算记录', '文献笔记', '组会记录', '周报', '读书笔记', '项目计划']);
	await expect(row(page, 'builtin:literature').locator('.template-picker-about')).toHaveText('引用、一句话总结、方法、关键结果、疑问、和我的工作');

	// The one pointed at, drawn: its title and text filled in for now, its task list and callout as a page shows them.
	await row(page, 'builtin:group-meeting').hover();
	const preview = picker(page).locator('.template-picker-page');
	await expect(preview.locator('.template-preview-title')).toHaveText(`${today} 组会`);
	await expect(preview.locator('.template-preview h2').first()).toHaveText('进展');
	await expect(preview.locator('.template-preview')).toContainText(`${today} ${weekday}`);
	await expect(preview.locator('.template-preview li.task-list-item input[type="checkbox"]')).toHaveCount(1);
	await row(page, 'builtin:weekly').hover();
	await expect(preview.locator('.template-preview .callout.callout-warning')).toContainText('卡住的地方');
	await row(page, 'builtin:experiment').hover();
	await expect(preview.locator('.template-preview .katex').first()).toBeVisible();
	await expect(picker(page).locator('.template-picker-head')).toContainText('内置模板 · 只读');

	// Found by name (or its pinyin): only those.
	await page.locator('#template-picker-input').fill('组会');
	await expect(picker(page).locator('[data-template]')).toHaveCount(1);
	await page.locator('#template-picker-input').fill('zzzz');
	await expect(picker(page)).toContainText('没有找到');
	await page.locator('#template-picker-input').fill('zb');
	await expect(row(page, 'builtin:weekly')).toBeVisible();
	await page.locator('#template-picker-input').fill('组会');
	await page.keyboard.press('Enter');

	await expect(picker(page)).toBeHidden();
	await expect(title(page)).toHaveText(`${today} 组会`);
	await expect(editor(page).locator('h2').first()).toHaveText('进展');
	await expect(editor(page)).toContainText(`${today} ${weekday}`);
	await expect.poll(() => made().length).toBe(1);
	expect(source(made()[0]!)).toMatch(/^tags: \["组会"\]$/mu);
	// The RetainNote's own is not written into the notes.
	expect(readdirSync(templates()).sort()).toEqual(['calculation.md', 'journal.md']);
});

test('the right click of 新建页面, and ⌘K’s 从模板新建…: a page from one of the author’s', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#new-article').click({ button: 'right' });
	await expect(picker(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(picker(page)).toBeHidden();
	await page.locator('#new-article-secondary').click({ button: 'right' });
	await expect(picker(page)).toBeVisible();
	await page.keyboard.press('Escape');

	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>从模板新建');
	await page.locator('#quick-find-dialog .quick-find-item', { hasText: '从模板新建…' }).click();
	await expect(picker(page)).toBeVisible();
	await row(page, 'journal').hover();
	await expect(picker(page).locator('.template-picker-head')).toContainText('我的模板 · templates/journal.md');
	await expect(picker(page).locator('.template-preview')).toContainText(`写于 ${today}`);
	await row(page, 'journal').click();
	await expect(picker(page)).toBeHidden();
	await expect(title(page)).toHaveText(`${today} 日志`);
	await expect(editor(page).locator('li', { hasText: `写于 ${today}` })).toBeVisible();
});

test('/模板: 插入模板, the one chosen put at the caret with the page’s title filled in', async ({ page }) => {
	await openRetainNote(page);
	const pageTitle = (await title(page).textContent())!.trim();
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/模板');
	await expect(page.locator('.milkdown-slash-menu .menu-groups [data-index] .menu-item-label').first()).toHaveText('模板');
	await page.waitForTimeout(100);
	await page.keyboard.press('Enter');
	await expect(picker(page)).toBeVisible();
	await expect(picker(page).getByRole('heading', { name: '插入模板' })).toBeVisible();
	await expect(page.locator('#template-picker-take')).toHaveText('插入');
	// Its preview: {{title}} is the page's.
	await row(page, 'calculation').hover();
	await expect(picker(page).locator('.template-preview')).toContainText(`在《${pageTitle}》里`);
	await expect(picker(page).locator('.template-preview-title')).toHaveCount(0);
	await page.locator('#template-picker-input').fill('计算记录');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Enter');
	await expect(picker(page)).toBeHidden();
	const put = editor(page).locator('p', { hasText: '放进来的一段' });
	await expect(put).toHaveText(`放进来的一段，在《${pageTitle}》里。`);
	// Where the caret was: right after 结尾段落.
	await expect(editor(page).locator('p', { hasText: '结尾段落' }).locator('xpath=following-sibling::*[1]')).toHaveText(`放进来的一段，在《${pageTitle}》里。`);
	// Typing goes on in the editor.
	await page.keyboard.type('接着打');
	await expect(editor(page)).toContainText('接着打');
});

test('复制为我的模板: a built-in one copied into templates/ as it is, then listed among the author’s', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#new-from-template').click();
	await row(page, 'builtin:weekly').hover();
	await expect(page.locator('#template-picker-copy')).toBeVisible();
	await page.locator('#template-picker-copy').click();
	await expect(page.locator('.retainnote-toast')).toContainText('已复制为我的模板「周报」');
	expect(existsSync(join(templates(), 'weekly.md'))).toBe(true);
	const copied = readFileSync(join(templates(), 'weekly.md'), 'utf8');
	expect(copied).toContain('name: 周报');
	expect(copied).toContain("title: '{{date}} 周报'");
	// Now one of the author's, chosen: no 复制 for it.
	await expect(picker(page).locator('.template-picker-name')).toHaveText(['计算记录', '日志', '周报', '实验/计算记录', '文献笔记', '组会记录', '周报', '读书笔记', '项目计划']);
	await expect(row(page, 'weekly')).toHaveAttribute('aria-selected', 'true');
	await expect(picker(page).locator('.template-picker-head')).toContainText('我的模板 · templates/weekly.md');
	await expect(page.locator('#template-picker-copy')).toHaveCount(0);
	await page.locator('#template-picker-take').click();
	await expect(title(page)).toHaveText(`${today} 周报`);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test('one column within the screen, a finger’s size; a first tap shows a template, a second makes the page', async ({ page }) => {
		await openRetainNote(page);
		await page.keyboard.press('ControlOrMeta+k');
		await page.locator('#quick-find-input').fill('>从模板新建');
		await page.locator('#quick-find-dialog .quick-find-item', { hasText: '从模板新建…' }).click();
		await expect(picker(page)).toBeVisible();
		// Measured once the dialog has finished zooming in: while it does, everything in it is drawn a little smaller.
		await picker(page).evaluate((dialog) => Promise.all(dialog.getAnimations({ subtree: true }).map((each) => each.finished)));
		const box = (await picker(page).boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(390);
		expect(box.y + box.height).toBeLessThanOrEqual(844);
		// The preview under the list.
		const list = (await picker(page).locator('.template-picker-side').boundingBox())!;
		const preview = (await picker(page).locator('.template-picker-preview').boundingBox())!;
		expect(preview.y).toBeGreaterThanOrEqual(list.y + list.height - 1);
		for (const height of await picker(page).locator('[data-template], #template-picker-take, #template-picker-copy, #template-picker-input').evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height))) expect(height).toBeGreaterThanOrEqual(40);

		await row(page, 'builtin:weekly').tap();
		await expect(row(page, 'builtin:weekly')).toHaveAttribute('aria-selected', 'true');
		await expect(picker(page).locator('.template-preview-title')).toHaveText(`${today} 周报`);
		await expect(picker(page)).toBeVisible();
		await row(page, 'builtin:weekly').tap();
		await expect(picker(page)).toBeHidden();
		await expect(title(page)).toHaveText(`${today} 周报`);
	});
});
