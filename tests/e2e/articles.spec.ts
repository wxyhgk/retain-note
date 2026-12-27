import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

import { blogHasArticle, openRetainNote, removeArticle, resetFixture, slug } from './retainnote.ts';

// Whole articles, from the list: another folder name, a copy, the trash and back, a commit.

const TITLE = 'RetainNote 测试夹具';
const COPY = `${slug}-copy`;
const row = (page: Page, title: string) => page.locator('.page-row', { hasText: title });

async function fromMenu(page: Page, title: string, item: string): Promise<void> {
	await row(page, title).click({ button: 'right' });
	await page.getByRole('menuitem', { name: item }).click();
}

/** Answers the next prompt or confirm: with `value`, or as it suggests. */
function answer(page: Page, value?: string): void {
	page.once('dialog', (dialog) => void dialog.accept(value ?? dialog.defaultValue()));
}

test.beforeEach(() => {
	for (const folder of [COPY]) removeArticle(folder);
	resetFixture();
});
test.afterAll(() => {
	for (const folder of [COPY]) removeArticle(folder);
	resetFixture();
});

test('a copy is a draft titled 副本, opened at once', async ({ page }) => {
	await openRetainNote(page);
	answer(page);
	await fromMenu(page, TITLE, '复制一份');
	await expect(page).toHaveURL(new RegExp(`article=${COPY}`, 'u'));
	await expect(page.locator('#article-title-input')).toHaveValue(`${TITLE}（副本）`);
	await expect(page.locator('#article-list .page-item', { hasText: `${TITLE}（副本）` })).toHaveAttribute('data-draft', '');
	expect(blogHasArticle(slug)).toBe(true);
});

test('a deleted article opens the next one, and 撤销 brings it back', async ({ page }) => {
	await openRetainNote(page);
	answer(page);
	await fromMenu(page, TITLE, '复制一份');
	await expect(page).toHaveURL(new RegExp(`article=${COPY}`, 'u'));

	await fromMenu(page, `${TITLE}（副本）`, '移到回收站');
	await page.locator('#delete-page-all').click();
	await expect.poll(() => blogHasArticle(COPY)).toBe(false);
	await expect(page).toHaveURL(new RegExp(`article=${slug}(?:&|$)`, 'u'));
	await expect(row(page, `${TITLE}（副本）`)).toHaveCount(0);

	await page.locator('.retainnote-toast-action', { hasText: '撤销' }).click();
	await expect(page).toHaveURL(new RegExp(`article=${COPY}`, 'u'));
	expect(blogHasArticle(COPY)).toBe(true);
});

test('deleting the last article leaves the workspace empty, still able to undo', async ({ page }) => {
	await openRetainNote(page);
	await fromMenu(page, TITLE, '移到回收站');
	await page.locator('#delete-page-all').click();
	await expect(page.locator('.article-list-empty')).toBeVisible();
	expect(blogHasArticle(slug)).toBe(false);
	await page.locator('.retainnote-toast-action', { hasText: '撤销' }).click();
	await expect(row(page, TITLE)).toBeVisible();
	await expect(page.locator('#save-status')).toHaveText('已载入');
	expect(blogHasArticle(slug)).toBe(true);
});

test('an empty workspace shows its ＋, and a click on the blank page makes the first page', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 300 });
	await fromMenu(page, TITLE, '移到回收站');
	await page.locator('#delete-page-all').click();
	await expect(page.locator('.article-list-empty')).toBeVisible();
	await page.goto('/retainnote');
	await expect(page.locator('.article-list-empty')).toBeVisible();
	await page.mouse.move(700, 600);
	await expect(page.locator('.workspace-section-tools', { has: page.locator('#new-article') })).toHaveCSS('opacity', '1');

	// On the title (disabled: there is no page), twice as a double click is: one page, its title ready to type.
	const title = (await page.locator('#article-title-input').boundingBox())!;
	await page.mouse.dblclick(title.x + 40, title.y + title.height / 2);
	await expect(page).toHaveURL(/article=note-/u);
	await expect(page.locator('#article-title-input')).toBeFocused();
	await page.keyboard.type('第一篇');
	await expect(page.locator('#article-list .page-item')).toHaveCount(1);
	await expect(row(page, '第一篇')).toBeVisible();
	await expect(page.locator('.editor-scroll')).not.toHaveClass(/is-empty-workspace/u);
	// A click on a real page makes no other.
	await page.locator('.editor-scroll').click({ position: { x: 300, y: 500 } });
	await page.keyboard.type('正文');
	await expect(page.locator('#crepe-editor .ProseMirror')).toContainText('正文');
	await expect(page.locator('#article-list .page-item')).toHaveCount(1);
	await expect(page.locator('#save-status')).toHaveText(/已保存/u);
	removeArticle(new URL(page.url()).searchParams.get('article')!);
	rmSync(join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-trash'), { recursive: true, force: true });
});

test.describe('with blog/ in a git repository', () => {
	const blog = () => process.env.RETAINNOTE_BLOG_DIR!;
	const git = (...args: string[]) => execFileSync('git', args, { cwd: blog(), encoding: 'utf8' });

	test.beforeAll(() => {
		// Only ever the tests' own copy of blog/, never the project's repository.
		expect(relative(fileURLToPath(new URL('../..', import.meta.url)), blog()).startsWith('..')).toBe(true);
		git('init', '--quiet', '--initial-branch=main');
		git('config', 'user.email', 'retainnote@example.com');
		git('config', 'user.name', 'RetainNote Test');
		git('config', 'commit.gpgsign', 'false');
		// The RetainNote's settings (written beside the tests' blog/, the AI panel's among them) are not the author's work, as
		// the project's .gitignore has it.
		writeFileSync(join(blog(), '.git', 'info', 'exclude'), '.retainnote-settings.json\n.retainnote-skills.json\n');
	});
	test.afterAll(() => rmSync(join(blog(), '.git'), { recursive: true, force: true }));

	test('an article never committed is marked, and committed from its menu', async ({ page }) => {
		await openRetainNote(page);
		// Shown on hover, as the page's other marks.
		await row(page, TITLE).hover();
		await expect(row(page, TITLE).locator('.page-git.is-new')).toBeVisible();
		page.once('dialog', (dialog) => {
			expect(dialog.defaultValue()).toBe(`content: ${TITLE}`);
			void dialog.accept(dialog.defaultValue());
		});
		await fromMenu(page, TITLE, '提交到 git…');
		await expect(page.locator('.retainnote-toast')).toContainText('已提交');
		await expect(row(page, TITLE).locator('.page-git')).toHaveCount(0);
		expect(git('log', '--format=%s').trim()).toBe(`content: ${TITLE}`);
		expect(git('status', '--porcelain').trim()).toBe('');
	});
});
