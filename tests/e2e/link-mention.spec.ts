import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, paste, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// A web page named in a sentence (the bookmark plugin's link-mention.ts): its site's icon and its title, one piece;
// in the file a plain link titled `mention`. 提及 among what an address pasted alone on its line may become.

/** A PNG of one pixel: the site's icon, as the dev server gives it (a data: address). */
const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** What the dev server answers of each page (server.mjs' /bookmark/meta), here; an address not listed is not read (offline). */
async function answerMetas(page: Page, metas: Record<string, { title: string; icon?: string }>) {
	const asked: string[] = [];
	await page.route('**/api/retainnote/plugins/bookmark/meta?*', async (route) => {
		const url = new URL(route.request().url()).searchParams.get('url') ?? '';
		asked.push(url);
		const meta = metas[url];
		if (!meta) return route.fulfill({ status: 502, json: { error: '连不上' } });
		return route.fulfill({ json: { meta: { url, title: meta.title, site: 'Example', icon: meta.icon ?? '' } } });
	});
	return asked;
}

test.beforeEach(() => resetFixture());

const offered = (page: Page) => page.locator('.link-paste-menu');

async function save(page: Page): Promise<string> {
	await page.waitForTimeout(300);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

async function newLine(page: Page): Promise<void> {
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

test('an address pasted alone offers 提及: the page’s icon and title, one piece in the line, written as a plain link', async ({ page }) => {
	await answerMetas(page, { 'https://example.com/paper': { title: '一篇论文', icon: ICON } });
	await openRetainNote(page);
	await newLine(page);
	await paste(page, { text: 'https://example.com/paper' });
	await expect(offered(page).getByRole('menuitem')).toHaveText(['网页书签', '提及', '保持链接']);
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	const mention = editor(page).locator('.link-mention');
	await expect(mention.locator('.link-mention-title')).toHaveText('一篇论文');
	await expect(mention.locator('.link-mention-icon img')).toHaveAttribute('src', ICON);
	await expect(mention).toHaveAttribute('href', 'https://example.com/paper');
	// The caret after it: the sentence goes on.
	await page.keyboard.type(' 的第二节。');
	await expect(editor(page).locator('p', { has: page.locator('.link-mention') })).toHaveText('一篇论文 的第二节。');
	expect(await save(page)).toContain('结尾段落。\n\n[一篇论文](https://example.com/paper "mention") 的第二节。\n');
});

test('offline, the mention is the site’s name and a plain mark; a mention in a sentence is read back and written as it was', async ({ page }) => {
	appendToFixture('\n见 [已有的标题](https://example.org/doc "mention") 和[普通链接](https://example.org/x)。\n');
	await answerMetas(page, {});
	await openRetainNote(page);
	const kept = editor(page).locator('.link-mention[href="https://example.org/doc"]');
	await expect(kept.locator('.link-mention-title')).toHaveText('已有的标题');
	await expect(kept.locator('.link-mention-icon svg')).toBeVisible();
	await expect(editor(page).locator('a:not(.link-mention)', { hasText: '普通链接' })).toBeVisible();

	await newLine(page);
	await paste(page, { text: 'https://offline.example/page' });
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(editor(page).locator('.link-mention[href="https://offline.example/page"] .link-mention-title')).toHaveText('offline.example');
	const saved = await save(page);
	expect(saved).toContain('见 [已有的标题](https://example.org/doc "mention") 和[普通链接](https://example.org/x)。\n');
	expect(saved).toContain('[offline.example](https://offline.example/page "mention")');
});

test('a line that is only a link turns into a mention from the block menu (转换成)', async ({ page }) => {
	appendToFixture('\n[https://example.com/paper](https://example.com/paper)\n');
	await answerMetas(page, { 'https://example.com/paper': { title: '一篇论文' } });
	await openRetainNote(page);
	await editor(page).locator('a[href="https://example.com/paper"]').hover();
	const handle = page.locator('.milkdown-block-handle .operation-item').last();
	await expect(handle).toBeVisible();
	await handle.click();
	const menu = page.locator('.milkdown-block-menu');
	await menu.locator('[data-key="link-link_mention"]').click();
	await expect(editor(page).locator('.link-mention .link-mention-title')).toHaveText('一篇论文');
	expect(await save(page)).toContain('\n[一篇论文](https://example.com/paper "mention")\n');
});
