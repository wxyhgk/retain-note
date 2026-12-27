import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

const parent = 'inline-tree-parent';
const middle = 'inline-tree-middle';
const leaf = 'inline-tree-leaf';
const row = (page: Page, key: string) => page.locator(`#article-list .page-item[data-slug="${key}"]`);
const draft = (page: Page) => page.locator('.page-child-draft');
const source = (key: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, key, 'index.md'), 'utf8');
const children: string[] = [];

test.beforeEach(() => {
	resetFixture();
	writeArticle(parent, '---\ntitle: 外出研究\ndraft: true\n---\n\n研究手记。\n');
	writeArticle(middle, `---\ntitle: 地点\nparent: ${parent}\ndraft: true\n---\n\n公园。\n`);
	writeArticle(leaf, `---\ntitle: 路线\nparent: ${middle}\ndraft: true\n---\n\n一路向南。\n`);
});

test.afterEach(() => {
	for (const key of [parent, middle, leaf, ...children.splice(0)]) removeArticle(key);
});

test('a row has ＋ and ⋯ while pointed at or from the keys, not after a click; ⋯ › 重命名 leaves the page open', async ({ page }) => {
	await openRetainNote(page);
	const start = page.url();
	const before = source(parent);
	const target = row(page, parent);
	const [more, add] = [target.locator('.page-more'), target.locator('.page-add')];
	await page.mouse.move(700, 300);
	await expect(more).toBeHidden();
	// ＋ before ⋯, as Notion's: ⋯ at the end of the row, and Tab goes to them in that order.
	await target.locator('.page-row').focus();
	for (const button of [more, add]) await expect(button).toHaveCSS('opacity', '1');
	expect((await add.boundingBox())!.x).toBeLessThan((await more.boundingBox())!.x);
	await page.keyboard.press('Tab');
	await expect(add).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(more).toBeFocused();
	await target.hover();
	await more.click();
	await page.getByRole('menuitem', { name: '重命名' }).click();
	const field = target.locator('.page-rename');
	await expect(field).toBeFocused();
	await field.fill('新计划');
	await field.press('Enter');
	await expect(target.locator('.page-title')).toHaveText('新计划');
	await expect.poll(() => source(parent)).toBe(before.replace('外出研究', '"新计划"'));
	await expect(page).toHaveURL(start);
	await expect(row(page, slug).locator('.page-row')).toHaveAttribute('aria-current', 'page');

	// Clicked, then the pointer gone: the page open has its own icon and its whole title, no buttons.
	await page.locator('#crepe-editor .milkdown .ProseMirror p').first().click();
	await target.locator('.page-row').click();
	await expect(target.locator('.page-row')).toHaveAttribute('aria-current', 'page');
	await expect(target.locator('.page-icon')).toHaveCSS('visibility', 'hidden');
	await page.mouse.move(700, 300);
	await expect(target.locator('.page-icon')).toHaveCSS('visibility', 'visible');
	for (const button of [more, add]) await expect(button).toHaveCSS('opacity', '0');
});

test('a page with no pages under it unfolds too, to say so: its chevron on hover, → and ← from the keys', async ({ page }) => {
	await openRetainNote(page);
	const target = row(page, leaf);
	const toggle = target.locator('.page-toggle');
	const none = page.locator('#article-list .page-none');
	await target.hover();
	await expect(toggle).toHaveCSS('opacity', '1');
	await expect(target.locator('.page-icon')).toHaveCSS('visibility', 'hidden');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	await expect(none).toHaveText('里面没有页面');
	await toggle.click();
	await expect(none).toHaveCount(0);
	await target.locator('.page-row').focus();
	await page.keyboard.press('ArrowRight');
	await expect(none).toBeVisible();
	await page.keyboard.press('ArrowLeft');
	await expect(none).toHaveCount(0);
	await expect(target.locator('.page-row')).toBeFocused();
});

test('Shift plus drafts a child under a folded parent, Enter confirms exactly once without navigation', async ({ page }) => {
	await openRetainNote(page);
	const start = page.url();
	const target = row(page, parent);
	await target.hover();
	await target.locator('.page-toggle').click();
	await expect(row(page, leaf)).toHaveCount(0);
	let writes = 0;
	page.on('request', (req) => {
		if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/retainnote/articles') writes++;
	});
	await target.locator('.page-add').click({ modifiers: ['Shift'] });
	const field = draft(page).locator('input');
	await expect(field).toBeFocused();
	await field.fill('取消');
	await field.press('Escape');
	await expect(target.locator('.page-row')).toBeFocused();
	await expect(row(page, leaf)).toHaveCount(0);
	await page.keyboard.press('Insert');
	await field.fill('  新增路线  ');
	await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
	await expect(field).toBeFocused();
	expect(writes).toBe(0);
	await field.press('Enter');
	await expect(draft(page)).toHaveCount(0);
	const made = page.locator('.page-item').filter({ hasText: '新增路线' });
	await expect(made).toHaveCSS('--depth', '1');
	const key = (await made.getAttribute('data-slug'))!;
	children.push(key);
	await expect(made.locator('.page-row')).toBeFocused();
	expect(writes).toBe(1);
	expect(source(key)).toContain('parent: ' + parent);
	expect(source(parent)).toContain(key);
	await expect(page).toHaveURL(start);
	await page.reload();
	await expect(made).toBeVisible();
	await expect(page).toHaveURL(start);
});

test('a failed inline create keeps the title, retry links the new child to the open page without switching', async ({ page }) => {
	await openRetainNote(page);
	const start = page.url();
	const target = row(page, slug);
	await target.locator('.page-row').press('Insert');
	const field = draft(page).locator('input');
	await field.fill('现场记录');
	await page.route('**/api/retainnote/articles', async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		await route.fulfill({ status: 409, json: { error: '测试冲突' } });
	});
	await field.press('Enter');
	await expect(page.getByText('测试冲突', { exact: true })).toBeVisible();
	await expect(field).toHaveValue('现场记录');
	await page.unroute('**/api/retainnote/articles');
	await draft(page).getByRole('button', { name: '创建子页面' }).click();
	const child = page.locator('.page-item').filter({ hasText: '现场记录' });
	await expect(child).toHaveCSS('--depth', '1');
	const key = (await child.getAttribute('data-slug'))!;
	children.push(key);
	await expect.poll(() => source(slug)).toContain(key);
	await expect(page).toHaveURL(start);
});

test('edits typed into the parent during child creation survive along with the page link', async ({ page }) => {
	await openRetainNote(page);
	const start = page.url();
	const editor = page.locator('#crepe-editor .milkdown .ProseMirror');
	const make = '**/api/retainnote/articles';
	// Pause the create after the initial flush so a second edit must merge with the incoming link.
	const pending = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	await page.route(make, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		pending.resolve();
		await release.promise;
		await route.continue();
	});
	await row(page, slug).locator('.page-row').press('Insert');
	const field = draft(page).locator('input');
	await field.fill('补充证据');
	await field.press('Enter');
	await pending.promise;
	try {
		await editor.press('ControlOrMeta+Home');
		await page.keyboard.insertText('家中记录');
		await expect(editor).toContainText('家中记录');
	} finally {
		release.resolve();
	}
	const child = page.locator('.page-item').filter({ hasText: '补充证据' });
	await expect(child).toHaveCSS('--depth', '1');
	const key = (await child.getAttribute('data-slug'))!;
	children.push(key);
	await expect(editor.locator('p.pm-page-link').last()).toHaveText('补充证据');
	await expect(editor).toContainText('家中记录');
	await expect(editor).toBeFocused();
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => source(slug)).toContain('家中记录');
	expect(source(slug)).toContain(key);
	await expect(page).toHaveURL(start);
});

test('Alt toggle and branch menu persist descendant folds, leaving siblings unchanged', async ({ page }) => {
	await openRetainNote(page);
	const target = row(page, parent);
	await target.hover();
	await target.locator('.page-toggle').click({ modifiers: ['Alt'] });
	await expect(row(page, middle)).toHaveCount(0);
	await target.locator('.page-toggle').click();
	await expect(row(page, middle)).toBeVisible();
	await expect(row(page, leaf)).toHaveCount(0);
	await target.locator('.page-row').press('Shift+F10');
	await page.getByRole('menuitem', { name: '展开所有下级' }).click();
	await expect(row(page, leaf)).toBeVisible();
	await page.reload();
	await expect(row(page, leaf)).toBeVisible();
	await expect(row(page, slug)).toBeVisible();
});

test.describe('touch sidebar', () => {
	test.use({ viewport: { width: 1024, height: 820 }, isMobile: true, hasTouch: true });
	test('touch menu lets a child be named or cancelled while reading another page', async ({ page }) => {
		await openRetainNote(page);
		const start = page.url();
		const target = row(page, parent);
		await target.locator('.page-more').tap();
		await page.getByRole('menuitem', { name: '在下面新建', exact: true }).tap();
		await page.getByRole('menuitem', { name: '在侧栏新建子页面' }).tap();
		const name = draft(page).locator('input');
		await expect(name).toBeFocused();
		await name.fill('临时');
		await draft(page).getByRole('button', { name: '取消' }).tap();
		await expect(draft(page)).toHaveCount(0);
		await target.locator('.page-more').tap();
		await page.getByRole('menuitem', { name: '在下面新建', exact: true }).tap();
		await page.getByRole('menuitem', { name: '在侧栏新建子页面' }).tap();
		await name.fill('手指创建');
		await draft(page).getByRole('button', { name: '创建子页面' }).tap();
		const child = page.locator('.page-item').filter({ hasText: '手指创建' });
		await expect(child).toHaveCSS('--depth', '1');
		children.push((await child.getAttribute('data-slug'))!);
		await expect(page).toHaveURL(start);
	});
});
