import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * The AI panel's second batch after opencode and DeepSeek Harness (both MIT; THIRD_PARTY_NOTICES.md): changes in hunks
 * with line numbers, what it asks waiting above the input, its plan in a line there, reads in a row as one, a retry
 * counted down.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const dock = (page: Page) => pane(page).locator('.ai-dock');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('a change in hunks: each file its own, a line around each change, the lines between counted; a new file said so', async ({ page }) => {
	await openAi(page);
	await tell(page, '改长文件');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('改好了两个文件。');
	// Done, folded to its capsule; opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	const edit =pane(page).locator('.activity-item[data-kind="edit"]').last();
	// Its row: 编辑了 2 个文件, +N in green and −M in red (codeg's).
	await expect(edit.locator('.activity-label')).toHaveText('编辑了 2 个文件');
	await expect(edit.locator('.activity-diff-figure')).toHaveText('+4−2');
	const tone = (part: string) => edit.locator(part).evaluate((element) => getComputedStyle(element).color);
	expect(await tone('.activity-diff-figure .activity-tone-success')).not.toBe(await tone('.activity-diff-figure .activity-tone-danger'));
	await edit.locator('> .activity-head').click();
	const [long, made] = [edit.locator('.ai-diff').nth(0), edit.locator('.ai-diff').nth(1)];
	await expect(long.locator('.ai-diff-folder')).toHaveText('notes/');
	await expect(long.locator('.ai-diff-file')).toHaveText('long.md');
	await expect(long.locator('.ai-diff-counts')).toHaveText('+2 −2');
	// Kept as the change and three lines around it: the first lines counted still, numbered as in the file.
	await expect(long.locator('.ai-diff-skip')).toHaveText(['⋯ 没改的 3 行', '⋯ 没改的 7 行']);
	await expect(long.locator('.ai-diff-line.is-removed .ai-diff-text')).toHaveText(['第 5 行', '第 15 行']);
	await expect(long.locator('.ai-diff-line.is-added .ai-diff-text')).toHaveText(['第 5 行（改过）', '第 15 行（改过）']);
	// Its line numbers: the old file's and the new one's.
	await expect(long.locator('.ai-diff-line').nth(0).locator('.ai-diff-number')).toHaveText(['4', '4']);
	await expect(long.locator('.ai-diff-line.is-removed').first().locator('.ai-diff-number')).toHaveText(['5', '']);
	await expect(made.locator('.ai-diff-counts')).toHaveText('新建');
	await expect(made.locator('.ai-diff-line.is-added .ai-diff-text')).toHaveText(['新的', '文件']);
	// Each file folds on its own.
	await long.locator('.ai-diff-head').click();
	await expect(long.locator('.ai-diff-body')).toBeHidden();
	await expect(long.locator('.ai-diff-line')).toHaveCount(0);
	await expect(made.locator('.ai-diff-body')).toBeVisible();
});

test('leave asked waits above the input (said on its step), answered there by keys; the plan in a line, opened to all of it', async ({ page }) => {
	await openAi(page);
	await tell(page, '跑一下');
	// Above the input, its card; in the conversation, said on the step it is about.
	const asked = dock(page).locator('.ai-permission');
	await expect(asked).toBeVisible();
	await expect(asked.locator('.ai-permission-what')).toHaveText('echo hi');
	await expect(asked.locator('.ai-permission-notes')).toHaveText('总是允许：Always');
	const step = pane(page).locator('.ai-transcript .activity-item[data-kind="execute"]');
	await expect(step.locator('.activity-figure')).toHaveText('等你处理');
	await expect(pane(page).locator('.ai-transcript .ai-asking-note')).toHaveCount(0);
	// The plan, its step going on.
	const pill = dock(page).locator('.ai-plan-pill');
	await expect(pill.locator('.ai-plan-pill-count')).toHaveText('0/2');
	await expect(pill.locator('.ai-plan-pill-step')).toHaveText('运行 echo');
	await pill.locator('.ai-plan-pill-row').click();
	await expect(pill.locator('.ai-plan li')).toHaveText([/运行 echo/u, /说结果/u]);
	await pill.locator('.ai-plan-pill-row').click();
	// The card focused; Enter allows.
	await asked.locator('.ai-permission-what').click();
	await expect(asked).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText(/运行完了/u);
	await expect(dock(page).locator('.ai-permission')).toHaveCount(0);
	// Done (folded to its capsule; opened from it): what it asked, answered, said on its step's row (codeg's approval chip).
	await pane(page).locator('.activity-capsule-label').click();
	await expect(pane(page).locator('.activity-item[data-kind="execute"] .activity-approval')).toHaveText('已批准一次');
	// The plan done in this turn: said so till another is said; then gone.
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
	await expect(dock(page).locator('.ai-plan-pill')).toHaveCount(0);
});

test('a question waits above the input and is answered there', async ({ page }) => {
	await openAi(page);
	await tell(page, '问我');
	const asked = dock(page).locator('.ai-question');
	await expect(asked).toBeVisible();
	await expect(pane(page).locator('.ai-transcript .ai-asking-note')).toHaveCount(1);
	await asked.locator('.ai-question-choices button').first().click();
	await asked.getByRole('button', { name: '回答' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText(/^就用 /u);
	await expect(dock(page)).toHaveCount(0);
	await expect(pane(page).locator('.ai-transcript .ai-question.is-answered')).toHaveCount(1);
});

test('reads and searches one after another as one row (codeg’s 查看): what they were, counted; opened, each by its path', async ({ page }) => {
	await openAi(page);
	await tell(page, '读很多');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('读完了。');
	// Done, folded to its capsule; opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	const reads =pane(page).locator('.activity-item[data-kind="explore"]');
	await expect(reads).toHaveCount(1);
	// a.ts read twice: counted once; four files and a search.
	await expect(reads.locator('> .activity-head .activity-label')).toHaveText('查看4 个文件，1 次搜索');
	await expect(reads.locator('> .activity-head > .activity-marker .rail-glyph')).toHaveClass(/lucide-layers/u);
	await reads.locator('> .activity-head').click();
	const members = reads.locator('.activity-child[data-tool]');
	await expect(members).toHaveCount(6);
	await expect(members.locator('.activity-target')).toHaveText(['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/a.ts', 'grep 能量']);
	await expect(members.first().locator('.activity-verb')).toHaveText('读取');
	await expect(members.last().locator('.activity-verb')).toHaveText('搜索');
});

test('the model tried again: counted down, opened to how long and why; gone once it answers', async ({ page }) => {
	await openAi(page);
	await tell(page, '重试倒计时');
	const retry = pane(page).locator('.ai-retry');
	await expect(retry.locator('.ai-retry-row')).toHaveText(/^等待重试（1\/3）· [23] 秒$/u);
	await expect(retry.locator('.ai-retry-row')).toHaveText(/^等待重试（1\/3）· [12] 秒$/u);
	await retry.locator('.ai-retry-row').click();
	await expect(retry.locator('.ai-retry-detail dd')).toHaveText(['3 秒', 'server_error: overloaded']);
	await expect(pane(page).locator('.ai-message').last()).toHaveText('这次回应了。');
	await expect(retry).toHaveCount(0);
});
