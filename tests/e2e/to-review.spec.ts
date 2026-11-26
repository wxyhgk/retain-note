// 待看 (server/articles/to-review.mjs, shell/ToReview.tsx): a page an AI of the panel changed is listed in the left
// column and barred over until the author says 看过了; the author's own edits are not.

import { expect, test, type Page } from '@playwright/test';

import { editFixture, editor, openFunction, openRetainNote, removeArticle, resetFixture, slug as fixtureSlug, writeArticle } from './retainnote.ts';

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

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

test('an article changed during an AI turn is still offered for review after switching pages', async ({ page }) => {
	const other = 'review-switch-destination';
	writeArticle(other, '---\ntitle: 审阅切页测试\n---\n\n另一页的正文。\n');
	try {
		await openAi(page);
		await tell(page, '慢慢来');
		await expect(pane(page).locator('.ai-work.is-going')).toBeVisible();
		editFixture((markdown) => markdown.replace('结尾段落。', '结尾段落，AI 改的。'));
		await expect(page.locator('.retainnote-toast')).toContainText('AI 在改这一页，做完后一起给你过目');

		await page.locator(`.page-item[data-slug="${other}"] .page-row`).click();
		await expect(editor(page)).toContainText('另一页的正文');
		await expect(pane(page).locator('.ai-work.is-going')).toBeVisible();
		await pane(page).locator('.ai-send').click();
		await expect(page.locator('#review-bar')).toBeHidden();
		await expect(editor(page)).toContainText('另一页的正文');

		await openFunction(page, '#open-to-review');
		await page.locator(`#to-review [data-review="${fixtureSlug}"] button`).first().click();
		await expect(editor(page)).toContainText('结尾段落，AI 改的。');
		await expect(page.locator('#to-review-bar')).toContainText('AI 改过这一页，你还没看过');
		await page.locator('#to-review-seen').click();
		await expect(page.locator('#to-review-bar')).toHaveCount(0);
	} finally {
		removeArticle(other);
	}
});

test('a page an AI changed: in 待看 with its file and its conversation, barred over when opened; 看过了 lets it go, after a reload too', async ({ page }) => {
	const slug = `review-${test.info().workerIndex}-${Date.now()}`;
	writeArticle(slug, '---\ntitle: 待看测试页\n---\n\n作者写的。\n');
	try {
		await openAi(page);
		// Not one yet: the author's own page, opened and edited, is never listed.
		await expect(page.locator(`#to-review [data-review="${slug}"]`)).toHaveCount(0);
		await tell(page, `写文件 ${slug}/fig.html：<p>AI 画的图</p>`);
		await expect(pane(page).locator('.ai-changes')).toHaveCount(1);

		// In the left column, with how many; opened, the page with what changed and who.
		// (a dot on ⊞ at the foot; the line in its menu, with the count).
		await expect(page.locator('#open-apps-menu')).toBeVisible();
		await openFunction(page, '#open-to-review');
		const row = page.locator(`#to-review [data-review="${slug}"]`);
		await expect(row).toContainText('待看测试页');
		await expect(row).toContainText('fig.html');
		await expect(row).toContainText('在对话《');

		// Gone to: the page opened, the bar over it.
		await row.locator('button').first().click();
		await expect(page.locator('#to-review')).toHaveCount(0);
		const bar = page.locator('#to-review-bar');
		await expect(bar).toContainText('AI 改过这一页，你还没看过');
		await expect(bar).toContainText('fig.html');

		// 看改了什么: the conversation, its 改动 card; then back to the page from 待看.
		await bar.locator('#to-review-look').click();
		await expect(page.locator('.ai-changes').first()).toBeVisible();
		await openFunction(page, '#open-to-review');
		await row.locator('button').first().click();
		await expect(bar).toBeVisible();

		// 看过了: no bar, not listed, after a reload too.
		await bar.locator('#to-review-seen').click();
		await expect(bar).toHaveCount(0);
		await expect.poll(async () => (await (await page.request.get('/api/retainnote/to-review')).json()).pages.some((each: { slug: string }) => each.slug === slug)).toBe(false);
		await page.reload();
		await expect(page.locator('#crepe-editor .milkdown .ProseMirror')).toBeVisible();
		await expect(page.locator('#to-review-bar')).toHaveCount(0);
	} finally {
		removeArticle(slug);
	}
});
