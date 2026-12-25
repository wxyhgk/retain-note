import { expect, test } from '@playwright/test';

import { editor, openRetainNote, resetFixture, saveStatus, savedMarkdown, slug, writeArticle } from './retainnote.ts';

// The AI in the editor, as Notion's: ⌘J (or the toolbar's 「AI 改写」) on what is selected opens a box for what to
// do; Space on an empty line, for what to write there. What the AI writes (a stand-in here: fake-acp.mjs) comes in
// place, to accept or reject on the review bar, or to ask again.

const box = (page: import('@playwright/test').Page) => page.locator('.inline-ai');
const reviewBar = (page: import('@playwright/test').Page) => page.locator('#review-bar');

test.beforeEach(() => resetFixture());

test('⌘J on a paragraph: the AI rewrites it in place, to accept; 重试 asks again; rejected, it is as it was', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await page.keyboard.press('ControlOrMeta+j');
	await expect(box(page)).toBeVisible();
	await expect(box(page).locator('.inline-ai-input')).toBeFocused();
	await expect(box(page).getByRole('option')).toContainText(['改得更通顺', '改得更简洁']);
	// Typed: what the author says comes first, the presets that hold it after.
	await page.keyboard.type('简洁');
	await expect(box(page).getByRole('option')).toHaveText(['让 AI：简洁', '改得更简洁']);
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(box(page)).toBeHidden();
	await expect(reviewBar(page)).toBeVisible();
	await expect(page.locator('#review-count')).toHaveText(/^AI 写的有 \d+ 处改动$/u);
	await expect(editor(page)).toContainText('这是 AI 改写后的');

	// Asked again: what was written let go first, then the new one shown.
	await page.locator('#review-retry').click();
	await expect(reviewBar(page)).toBeVisible();
	await expect(page.locator('#review-count')).toHaveText(/^AI 写的有 \d+ 处改动$/u);
	await page.locator('#review-reject-all').click();
	await expect(reviewBar(page)).toBeHidden();
	await expect(editor(page)).toContainText('结尾段落。');
	await expect(editor(page)).not.toContainText('AI 改写后');
	expect(savedMarkdown()).toContain('结尾段落。');

	// Accepted: saved as any edit.
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await page.keyboard.press('ControlOrMeta+j');
	await box(page).getByRole('option', { name: '修正错别字和语法' }).click();
	await expect(reviewBar(page)).toBeVisible();
	await page.locator('#review-accept-all').click();
	await expect(reviewBar(page)).toBeHidden();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('这是 AI 改写后的段落（第 1 次）。');
	expect(savedMarkdown()).not.toContain('结尾段落。');
});

test('Space on an empty line: the AI writes there; a space anywhere else is a space', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type(' 有空格');
	await expect(box(page)).toBeHidden();
	await page.keyboard.press('Enter');
	await page.keyboard.press(' ');
	await expect(box(page)).toBeVisible();
	await expect(box(page).locator('.inline-ai-input')).toHaveAttribute('placeholder', '让 AI 在这里写什么…');
	await expect(box(page).getByText('举一个相关的例子', { exact: true })).toBeVisible();
	await page.keyboard.type('写一句');
	await page.keyboard.press('Enter');
	await expect(reviewBar(page)).toBeVisible();
	await page.locator('#review-accept-all').click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const saved = savedMarkdown();
	expect(saved).toContain('结尾段落。 有空格');
	expect(saved.indexOf('AI 写的新段落。')).toBeGreaterThan(saved.indexOf('结尾段落。 有空格'));
	// Esc closes the box, nothing asked.
	await editor(page).locator('p', { hasText: 'AI 写的新段落' }).click();
	await page.keyboard.press('ControlOrMeta+j');
	await expect(box(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(box(page)).toBeHidden();
});

test('/ai on a blank page drafts in place, accepting once can be undone', async ({ page }) => {
	writeArticle(slug, '---\ntitle: 空白页\n---\n\n');
	await page.goto('/retainnote?article=' + slug);
	await editor(page).locator('p').first().click();
	await page.keyboard.type('/ai');
	await page.locator('.milkdown-slash-menu .menu-item-label').filter({ hasText: 'AI 写作' }).click();
	const dialog = box(page);
	await expect(dialog.locator('.inline-ai-input')).toBeFocused();
	await dialog.locator('.inline-ai-input').fill('写一个开头');
	await dialog.getByRole('button', { name: '生成草稿' }).click();
	await expect(reviewBar(page)).toBeVisible();
	expect(savedMarkdown()).not.toContain('AI 写的新段落。');
	await page.locator('#review-accept-all').click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('AI 写的新段落。');
	expect(savedMarkdown()).not.toContain('/ai');
	await editor(page).focus();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor(page)).not.toContainText('AI 写的新段落。');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).not.toMatch(/AI 写的新段落|\/ai/u);
});

test('a streaming continuation can be stopped without changing the page, then run again', async ({ page }, testInfo) => {
	await openRetainNote(page);
	const original = savedMarkdown();
	const request = '**/api/retainnote/inline';
	const dialog = box(page);
	const open = async () => {
		await editor(page).locator('p', { hasText: '结尾段落' }).click();
		await page.keyboard.press('ControlOrMeta+j');
		await dialog.getByRole('button', { name: '段后续写' }).click();
	};
	await open();
	const sent = page.waitForRequest(request);
	await dialog.locator('.inline-ai-input').fill('分步展示草稿');
	await expect(dialog.getByRole('listbox')).toBeHidden();
	await dialog.getByRole('button', { name: '生成草稿' }).click();
	const call = await sent;
	expect(call.headers().accept).toBe('application/x-ndjson');
	expect(call.postDataJSON()).toMatchObject({ mode: 'write', selected: '', before: expect.stringMatching(/结尾段落。$/u) });
	await expect(dialog.getByRole('region', { name: '生成中的草稿' })).toHaveText('第一句草稿。');
	await expect(reviewBar(page)).toBeHidden();
	await dialog.screenshot({ path: testInfo.outputPath('stream.png') });
	expect(savedMarkdown()).toBe(original);
	const cancel = page.waitForRequest('**/api/retainnote/inline/*/cancel');
	await dialog.getByRole('button', { name: '停止生成' }).click();
	expect((await cancel).url()).toContain('/inline/' + call.postDataJSON().id + '/cancel');
	await expect(dialog).toBeHidden();
	await expect(editor(page)).toBeFocused();
	await open();
	await dialog.getByRole('option').first().click();
	await expect(reviewBar(page)).toBeVisible();
	await page.locator('#review-accept-all').click();
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toMatch(/结尾段落。\s+AI 写的新段落。/u);
	expect(savedMarkdown()).not.toContain('草稿。');
});

test('a dropped draft is never proposed and the same instruction can be retried', async ({ page }) => {
	await openRetainNote(page);
	const before = savedMarkdown();
	const sent: string[] = [];
	await page.route('**/api/retainnote/inline', route => {
		sent.push(route.request().postDataJSON().instruction);
		return route.fulfill({
			contentType: 'application/x-ndjson',
			body: sent.length === 1 ? '{"delta":"半句话"}\n' : '{"delta":"正在写"}\n{"markdown":"完整句子。"}\n',
		});
	});
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('ControlOrMeta+j');
	const dialog = box(page);
	await dialog.getByRole('option').first().click();
	await expect(dialog.getByRole('status')).toContainText('写作中断');
	await expect(reviewBar(page)).toBeHidden();
	expect(savedMarkdown()).toBe(before);
	await dialog.getByRole('option', { name: '重试' }).click();
	await expect(reviewBar(page)).toBeVisible();
	expect(sent).toHaveLength(2);
	expect(sent[0]).toBe(sent[1]);
	// The shared final punctuation is outside the coloured diff and its controls.
	await expect(editor(page)).toContainText('完整句子');
	await expect(editor(page)).not.toContainText('半句话');
	await page.locator('#review-reject-all').click();
	expect(savedMarkdown()).toBe(before);
});

test('an existing JSON-only client gets a single complete answer and standard request errors', async ({ page }) => {
	await openRetainNote(page);
	const path = '/api/retainnote/inline';
	const data = { slug, id: 'older-client', mode: 'write', agent: 'claude', instruction: '写几句话' };
	const answer = await page.request.post(path, { data });
	expect(answer.status()).toBe(200);
	expect(answer.headers()['content-type']).toContain('application/json');
	expect(await answer.json()).toEqual({ markdown: 'AI 写的新段落。' });
	const invalid = await page.request.post(path, { data: { ...data, mode: 'other' } });
	expect(invalid.status()).toBe(400);
});

test('during a draft, another edit to the same page blocks a stale replacement', async ({ page }) => {
	await openRetainNote(page);
	const tail = editor(page).locator('p', { hasText: '结尾段落' });
	await tail.click();
	await page.keyboard.press('ControlOrMeta+j');
	const pending = new Promise<import('@playwright/test').Route>(resolve => { void page.route('**/api/retainnote/inline', resolve); });
	await box(page).getByRole('option').first().click();
	const route = await pending;
	await tail.click();
	await page.keyboard.press('End');
	await page.keyboard.insertText('作者补充');
	await route.fulfill({ json: { markdown: '过期内容' } });
	await expect(box(page).getByRole('status')).toContainText('页面改过了');
	await expect(reviewBar(page)).toBeHidden();
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。作者补充');
	expect(savedMarkdown()).not.toContain('过期内容');
});
