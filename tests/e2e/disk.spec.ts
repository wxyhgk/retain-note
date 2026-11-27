import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { editFixture, editor, openRetainNote, resetFixture, saveStatus, savedMarkdown, slug, writeFixtureFile } from './retainnote.ts';

const articleFile = (): string => join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md');
const toast = (page: Page): Locator => page.locator('.retainnote-toast');

/** Change the article on disk the way an AI in the terminal would. */
function editOnDisk(from: string, to: string): void {
	writeFileSync(articleFile(), readFileSync(articleFile(), 'utf8').replace(from, to));
}

test.beforeEach(() => resetFixture());

test('files added on disk appear in the panel by themselves', async ({ page }) => {
	await openRetainNote(page);
	writeFixtureFile('assets/from-terminal.xyz', '3\nwater\n');
	await expect(page.locator('#file-tree .file-row[data-path="assets/from-terminal.xyz"]')).toBeVisible();
});

const reviewBar = (page: Page): Locator => page.locator('#review-bar');
const mergeReview = (page: Page): Locator => page.locator('#merge-review');

/** 查看 in the message that a change on disk was merged in: what came in, reviewed. */
async function lookAtIncoming(page: Page, count = 1): Promise<void> {
	await expect(toast(page)).toContainText(`已合并磁盘上的改动（${count} 处）`);
	await toast(page).getByRole('button', { name: '查看' }).click();
	await expect(reviewBar(page)).toBeVisible();
}

test('an article changed on disk comes in where it is, by itself; 查看 reviews it, accepting keeps the change', async ({ page }) => {
	await openRetainNote(page);
	// Nothing in common with what it replaces: one change.
	editOnDisk('结尾段落。', 'The end.');
	await expect(editor(page)).toContainText('The end.');
	await expect(reviewBar(page)).toBeHidden();
	await expect(saveStatus(page)).toHaveText('已保存');
	await lookAtIncoming(page);
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 1 处改动');
	await expect(saveStatus(page)).toHaveText('改动待审阅');
	await expect(editor(page).locator('.milkdown-diff-added')).toContainText('The end.');
	await expect(editor(page).locator('.milkdown-diff-removed')).toContainText('结尾段落。');

	const changed = readFileSync(articleFile(), 'utf8');
	await reviewBar(page).getByRole('button', { name: '全部接受' }).click();
	await expect(reviewBar(page)).toBeHidden();
	await expect(editor(page)).toContainText('The end.');
	await expect(editor(page)).not.toContainText('结尾段落。');
	await expect(saveStatus(page)).toHaveText('已保存');
	await page.waitForTimeout(500);
	expect(readFileSync(articleFile(), 'utf8')).toBe(changed);
});

test('rejecting what came in from disk writes the article back as it was', async ({ page }) => {
	await openRetainNote(page);
	const before = readFileSync(articleFile(), 'utf8');
	editOnDisk('结尾段落。', '终端改过的结尾。');
	await lookAtIncoming(page);
	await reviewBar(page).getByRole('button', { name: '全部拒绝' }).click();
	await expect(reviewBar(page)).toBeHidden();
	// The rejection is an edit like any other: saved as soon as asked.
	await expect(saveStatus(page)).toHaveText('未保存');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(readFileSync(articleFile(), 'utf8')).toBe(before);
});

test('a changed chemistry block is one change, shown as its old structure and its new source', async ({ page }) => {
	await openRetainNote(page);
	editOnDisk('CC(=O)Oc1ccccc1C(=O)O', 'c1ccccc1O');
	await lookAtIncoming(page);
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 1 处改动');
	await expect(editor(page).locator('.milkdown-diff-added')).toContainText('c1ccccc1O');
	await reviewBar(page).getByRole('button', { name: '全部接受' }).click();
	await expect(reviewBar(page)).toBeHidden();
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(readFileSync(articleFile(), 'utf8')).toContain('```smiles\nc1ccccc1O\n```');
});

test('each change that came in is accepted or rejected on its own, and nothing is typed meanwhile', async ({ page }) => {
	await openRetainNote(page);
	writeFileSync(
		articleFile(),
		readFileSync(articleFile(), 'utf8').replace('开头段落', '开头段落（终端补的）').replace('结尾段落。', '结尾段落。终端补的结尾。'),
	);
	await lookAtIncoming(page, 2);
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 2 处改动');

	// Typing waits for the review.
	await editor(page).locator('p').first().click();
	await page.keyboard.type('不该出现');
	await expect(editor(page)).not.toContainText('不该出现');

	await editor(page).locator('.milkdown-diff-reject').first().click();
	await expect(page.locator('#review-count')).toHaveText('已决定 1 处，还剩 1 处');
	await editor(page).locator('.milkdown-diff-accept').first().click();
	await expect(reviewBar(page)).toBeHidden();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const saved = readFileSync(articleFile(), 'utf8');
	expect(saved).not.toContain('（终端补的）');
	expect(saved).toContain('结尾段落。终端补的结尾。');
});

test('typing in one paragraph while the disk changes another: merged by itself, the caret where it was, both versions in the history', async ({ page }) => {
	let dialogs = 0;
	page.on('dialog', (dialog) => { dialogs += 1; void dialog.dismiss(); });
	await openRetainNote(page);
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('我的改动');
	await expect(saveStatus(page)).toHaveText('未保存');

	editOnDisk('开头段落', '终端改过的开头');
	await expect(toast(page)).toContainText('已合并磁盘上的改动（1 处）');
	await expect(editor(page)).toContainText('终端改过的开头');
	await expect(editor(page)).toContainText('结尾段落。我的改动');
	await expect(reviewBar(page)).toBeHidden();
	await expect(mergeReview(page)).toBeHidden();
	// The caret stayed where the author was typing.
	await page.keyboard.type('，接着写');
	await expect(editor(page)).toContainText('结尾段落。我的改动，接着写');
	// What was saved before, and the edits not yet saved, are in the article's history.
	const kept = readdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'ai', 'history')).sort();
	expect(kept.map((name) => name.replace(/^.*\d-/u, ''))).toEqual(['before-change.md', 'unsaved.md']);

	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('终端改过的开头');
	expect(savedMarkdown()).toContain('结尾段落。我的改动，接着写');
	expect(dialogs).toBe(0);
});

test('what came in from disk is one step to undo, the author’s typing round it kept', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('我的改动');
	editOnDisk('开头段落', '终端改过的开头');
	await expect(editor(page)).toContainText('终端改过的开头');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor(page)).not.toContainText('终端改过的开头');
	await expect(editor(page)).toContainText('开头段落');
	await expect(editor(page)).toContainText('结尾段落。我的改动');
});

test('the same paragraph changed on both sides: 你的 / 磁盘上的 to choose, marked where they differ; the disk’s taken, 历史版本 brings the author’s back', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('我的改动');
	await expect(saveStatus(page)).toHaveText('未保存');

	writeFileSync(articleFile(), readFileSync(articleFile(), 'utf8').replace('结尾段落。', '结尾段落，终端改的👍。').replace('开头段落', '终端改过的开头'));
	await expect(mergeReview(page)).toBeVisible();
	await expect(page.locator('#merge-count')).toHaveText('你的改动和磁盘上的改动碰在 1 处');
	const conflict = mergeReview(page).locator('.merge-conflict');
	await expect(conflict).toHaveCount(1);
	await expect(conflict.locator('.merge-mine .merge-text')).toHaveText('结尾段落。我的改动');
	await expect(conflict.locator('.merge-theirs .merge-text')).toHaveText('结尾段落，终端改的👍。');
	// What differs, marked character by character (the emoji whole; 改, in both by chance, marked with the rest).
	await expect(conflict.locator('.merge-mine mark')).toHaveText(['。我的改动']);
	await expect(conflict.locator('.merge-theirs mark')).toHaveText(['，终端改的👍。']);
	// Meanwhile what only the disk changed is in already, and the author's paragraph is theirs.
	await expect(editor(page)).toContainText('终端改过的开头');
	await expect(editor(page)).toContainText('结尾段落。我的改动');
	await expect(saveStatus(page)).toHaveText('改动待审阅');

	await conflict.getByRole('button', { name: '用磁盘上的' }).click();
	await expect(mergeReview(page)).toBeHidden();
	await expect(editor(page)).toContainText('结尾段落，终端改的👍。');
	await expect(editor(page)).not.toContainText('我的改动');
	await expect(toast(page)).toContainText('你没保存的版本已存进「历史版本」');

	await page.locator('#page-menu').click();
	await page.getByText('历史版本…').click();
	const history = page.locator('#history-dialog');
	await expect(history.locator('.trash-name')).toHaveText(['你没保存的改动', '磁盘上改动之前']);
	await history.locator('.trash-item').first().getByRole('button', { name: '对比并恢复' }).click();
	await expect(history).toBeHidden();
	await expect(page.locator('#review-count')).toHaveText(/^这个历史版本和现在有 \d+ 处不同$/u);
	await reviewBar(page).getByRole('button', { name: '全部接受' }).click();
	await expect(reviewBar(page)).toBeHidden();
	await expect(editor(page)).toContainText('我的改动');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。我的改动');
});

test('a conflict kept both ways: the author’s first, the disk’s after; nothing saved until chosen', async ({ page }) => {
	await openRetainNote(page, { autosaveDelay: 300 });
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('我的');
	await expect(saveStatus(page)).toHaveText('已保存');
	await page.keyboard.type('改动');
	writeFileSync(articleFile(), readFileSync(articleFile(), 'utf8').replace('结尾段落。我的', '结尾段落。终端的'));
	await expect(mergeReview(page)).toBeVisible();
	await page.waitForTimeout(800);
	// Not saved over the disk while the author chooses.
	expect(savedMarkdown()).toContain('结尾段落。终端的');
	await mergeReview(page).getByRole('button', { name: '两个都留' }).click();
	await expect(mergeReview(page)).toBeHidden();
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toMatch(/结尾段落。我的改动\n\n结尾段落。终端的/u);
});

test('the RetainNote’s own saves are not taken for changes from outside', async ({ page }) => {
	let dialogs = 0;
	page.on('dialog', (dialog) => { dialogs += 1; void dialog.dismiss(); });
	await openRetainNote(page);
	for (const word of ['一', '二']) {
		await editor(page).getByText(/^结尾段落。/).click();
		await page.keyboard.press('End');
		await page.keyboard.type(word);
		await page.waitForTimeout(400);
		await page.keyboard.press('ControlOrMeta+s');
		await expect(saveStatus(page)).toHaveText('已保存');
	}
	await page.waitForTimeout(1000);
	expect(dialogs).toBe(0);
	await expect(toast(page)).toHaveCount(0);
	await expect(saveStatus(page)).toHaveText('已保存');
});

test('an article made on disk joins the list', async ({ page }) => {
	await openRetainNote(page);
	const fixture = join(process.env.RETAINNOTE_BLOG_DIR!, slug);
	const copy = join(process.env.RETAINNOTE_BLOG_DIR!, 'from-terminal');
	cpSync(fixture, copy, { recursive: true });
	writeFileSync(join(copy, 'index.md'), readFileSync(join(copy, 'index.md'), 'utf8').replace("title: 'RetainNote 测试夹具'", "title: '终端写的文章'"));
	try {
		await expect(page.locator('.page-row', { hasText: '终端写的文章' })).toBeVisible();
	} finally {
		rmSync(copy, { recursive: true, force: true });
	}
});

test('changes on disk made one after another (an AI writing on) are each merged; 查看 shows them all', async ({ page }) => {
	await openRetainNote(page);
	editFixture((markdown) => markdown.replace('结尾段落。', '结尾段落，第一处。'));
	await expect(editor(page)).toContainText('第一处');
	editFixture((markdown) => markdown.replace('开头段落', '开头段落（第二处）'));
	await expect(editor(page)).toContainText('第二处');
	editFixture((markdown) => markdown.replace('结尾段落，第一处。', '结尾段落，第三处。'));
	await expect(editor(page)).toContainText('第三处');
	await toast(page).getByRole('button', { name: '查看' }).click();
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 2 处改动');
	await page.locator('#review-accept-all').click();
	await expect(page.locator('#review-bar')).toBeHidden();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(page.locator('#save-status')).toHaveText('已保存');
	expect(savedMarkdown()).toContain('开头段落（第二处）');
	expect(savedMarkdown()).toContain('结尾段落，第三处。');
});

test('some changes that came in kept one by one, the rest rejected at once: what was kept stays', async ({ page }) => {
	await openRetainNote(page);
	editFixture((markdown) => markdown.replace('开头段落', '开头段落（留下）').replace('结尾段落。', '结尾段落，不要。'));
	await lookAtIncoming(page, 2);
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 2 处改动');
	await editor(page).locator('.milkdown-diff-accept').first().click();
	await expect(page.locator('#review-count')).toHaveText('已决定 1 处，还剩 1 处');
	await expect(page.locator('#review-reject-all')).toHaveText('其余拒绝');
	await page.locator('#review-reject-all').click();
	await expect(page.locator('#review-bar')).toBeHidden();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(page.locator('#save-status')).toHaveText('已保存');
	expect(savedMarkdown()).toContain('开头段落（留下）');
	expect(savedMarkdown()).not.toContain('不要');
});
