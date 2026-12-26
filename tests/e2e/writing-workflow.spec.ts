import { expect, test, type Page } from '@playwright/test';
import { editor, openRetainNote, removeArticle, resetFixture, saveStatus, savedMarkdown, writeArticle } from './retainnote.ts';

test.beforeEach(() => resetFixture());
test.afterEach(() => removeArticle('writing-reference'));
const box = (page: Page) => page.locator('.inline-ai');
const request = '**/api/retainnote/inline';
function reference() {
	writeArticle('writing-reference', '---\ntitle: 写作参考\n---\n\n参考原文。\n');
}
test('pinned references travel with chat questions and can be removed without modifying the question', async ({ page }) => {
	reference();
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	const input = pane.locator('.ai-input .ProseMirror');
	await pane.getByRole('button', { name: '固定参考页' }).click();
	const picker = page.locator('.ai-reference-list');
	await picker.getByRole('searchbox').fill('写作参考');
	await picker.getByRole('checkbox', { name: /写作参考/u }).check();
	await page.keyboard.press('Escape');
	await expect(picker).toBeHidden();
	const ask = async (text: string) => { await input.fill(text); await input.press('Enter'); };
	await ask('/goal 比较两篇笔记');
	await expect(pane.locator('.ai-goal')).toContainText('比较两篇笔记');
	await ask('上下文');
	await expect(pane.locator('.ai-message').last()).toContainText(/写作参考》，文件 writing-reference[/\\]index\.md/u);
	await expect(pane.locator('.ai-user .ai-bubble')).toHaveText('上下文');
	await pane.getByRole('button', { name: '取消固定「写作参考」' }).click();
	await ask('上下文 第二次');
	await expect(pane.locator('.ai-message').last()).toContainText('上下文 第二次');
	await expect(pane.locator('.ai-message').last()).not.toContainText('writing-reference');
});

test('a changed reference cancels the preview and leaves the original intact', async ({ page }) => {
	reference();
	await openRetainNote(page);
	const before = savedMarkdown();
	await start(page);
	await box(page).getByRole('button', { name: '参考页' }).click();
	await box(page).locator('.writing-page input[value="writing-reference"]').check();
	await page.route(request, async route => {
		writeArticle('writing-reference', '---\ntitle: 写作参考\n---\n\n已变化。\n');
		await route.fulfill({ json: { markdown: '此小结已经失效' } });
	});
	await box(page).getByRole('option').first().click();
	await expect(box(page).getByRole('status')).toContainText('参考页已变化');
	await expect(page.locator('#review-bar')).toBeHidden();
	expect(savedMarkdown()).toBe(before);
});
async function start(page: Page) {
	await editor(page).locator('p', { hasText: '结尾段落' }).first().click();
	await page.keyboard.press('ControlOrMeta+j');
	await expect(box(page)).toBeVisible();
}
async function accept(page: Page) {
	await page.locator('#review-accept-all').click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
}

test('only the selected words change, including on disk', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	for (const key of [process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home', 'ArrowRight', 'ArrowRight', 'Shift+ArrowRight', 'Shift+ArrowRight', 'ControlOrMeta+j']) await page.keyboard.press(key);
	await expect(box(page).locator('[data-scope=words]')).toHaveAttribute('aria-pressed', 'true');
	await page.route(request, route => route.fulfill({ json: { markdown: '内容' } }));
	const sent = page.waitForRequest(request);
	await box(page).getByRole('option').first().click();
	expect((await sent).postDataJSON().selected).toBe('段落');
	await accept(page);
	expect(savedMarkdown()).toContain('结尾内容。');
	expect(savedMarkdown()).not.toContain('结尾段落。');
});

test('reference pages and custom instructions persist, summaries refresh without duplicating or overwriting the page', async ({ page }, testInfo) => {
	reference();
	await openRetainNote(page);
	let round = 0;
	await page.route(request, route => route.fulfill({ json: { markdown: '本次小结' + ++round } }));
	await start(page);
	const dialog = box(page);
	await dialog.locator('[data-scope=summary]').click();
	await dialog.getByRole('button', { name: '参考页' }).click();
	const first = dialog.locator('.writing-page input[value="writing-reference"]');
	const slug = await first.inputValue();
	await first.check();
	await dialog.locator('.writing-pin input').check();
	await dialog.screenshot({ path: testInfo.outputPath('references.png') });
	const instruction = '总结三个要点';
	await dialog.locator('.inline-ai-input').fill(instruction);
	await dialog.getByRole('button', { name: '常用指令' }).click();
	await dialog.getByRole('button', { name: '收藏当前指令' }).click();
	await dialog.getByRole('button', { name: instruction }).click();
	const sent = page.waitForRequest(request);
	await page.keyboard.press('Enter');
	const data = (await sent).postDataJSON();
	expect(data.instruction).toContain(JSON.stringify(slug));
	expect(data.instruction).toContain('参考原文。');
	expect(data.instruction).toContain(instruction);
	await accept(page);
	expect(savedMarkdown()).toContain('本次小结1');
	await page.reload();
	await start(page);
	await expect(dialog.getByText('固定参考页 · 1')).toBeVisible();
	await dialog.locator('[data-scope=summary]').click();
	await expect(dialog.getByRole('option').first()).toHaveText(instruction);
	await dialog.getByRole('button', { name: '常用指令' }).click();
	await dialog.getByRole('button', { name: instruction }).click();
	await page.keyboard.press('Enter');
	await accept(page);
	const saved = savedMarkdown();
	expect(saved).toContain('结尾段落。');
	expect(saved.match(/## AI 小结/gu)).toHaveLength(1);
	expect(saved).toContain('本次小结2');
	expect(saved).not.toContain('本次小结1');
});

test('whole-page rewrite is reviewable and a late response after Escape cannot start a review', async ({ page }) => {
	await openRetainNote(page);
	await start(page);
	const original = savedMarkdown();
	const dialog = box(page);
	await dialog.locator('[data-scope=page]').click();
	await page.route(request, route => route.fulfill({ json: { markdown: '待接受的整篇正文' } }));
	const sent = page.waitForRequest(request);
	await dialog.getByRole('option').first().click();
	expect((await sent).postDataJSON().selected).toContain('结尾段落。');
	await page.locator('#review-reject-all').click();
	await expect(editor(page)).toContainText('结尾段落。');
	await page.unroute(request);
	await start(page);
	const pending = new Promise<import('@playwright/test').Route>(resolve => { void page.route(request, resolve); });
	await dialog.getByRole('option').first().click();
	const route = await pending;
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	const done = page.waitForResponse(request);
	await route.fulfill({ json: { markdown: '不应写入' } });
	await done;
	await expect(page.locator('#review-bar')).toBeHidden();
	expect(savedMarkdown()).toBe(original);
});
